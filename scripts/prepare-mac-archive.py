#!/usr/bin/env python3
"""Prepare a local Developer ID archive. Signing and upload are separate steps."""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import plistlib
import re
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
ARCHS = ["x86_64", "arm64"]


def signing_info(app, arch):
    details = subprocess.run(
        ["codesign", "-dvvv", "--arch", arch, app], capture_output=True, text=True, check=True
    ).stderr.splitlines()

    def field(key):
        return next((line.partition("=")[2] for line in details if line.startswith(key + "=")), "")

    authority, team = field("Authority"), field("TeamIdentifier")
    if not authority.startswith("Developer ID Application: ") or not re.fullmatch(r"[A-Z0-9]{10}", team):
        sys.exit(f"Missing Developer ID Application signature for {arch}.")
    if not field("Timestamp") or not any(
        line.startswith("CodeDirectory ") and re.search(r"\bflags=\S*\bruntime\b", line)
        for line in details
    ):
        sys.exit(f"A secure timestamp and hardened runtime are required for {arch}.")
    return authority, team


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", type=Path)
    parser.add_argument("output", type=Path, help="New directory for archive and export options")
    args = parser.parse_args()
    if sys.platform != "darwin":
        parser.error("macOS is required")
    app, output = args.app.resolve(), args.output.resolve()
    if app.suffix != ".app" or not app.is_dir():
        parser.error("expected an existing .app bundle")
    if output.exists() or args.output.is_symlink() or app in output.parents:
        parser.error("use a new output directory outside the application")
    if ROOT in output.parents and subprocess.run(
        ["git", "check-ignore", "-q", "--", output.relative_to(ROOT)], cwd=ROOT
    ).returncode:
        parser.error("keep signing metadata outside the repository or in an ignored directory")

    package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    name = package["build"]["productName"]
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    if (info["CFBundleIdentifier"] != package["build"]["appId"]
            or info["CFBundleShortVersionString"] != package["version"]
            or info["CFBundleExecutable"] != name or not info["CFBundleVersion"]):
        parser.error("bundle identity or version does not match this project")
    binary = app / "Contents/MacOS" / name
    if set(subprocess.check_output(["lipo", "-archs", binary], text=True).split()) != set(ARCHS):
        parser.error("expected an arm64 and x86_64 universal application")
    verify = ["codesign", "--verify", "--deep", "--strict"]
    subprocess.run([*verify, app], check=True)
    identities = {signing_info(app, arch) for arch in ARCHS}
    if len(identities) != 1:
        parser.error("architectures have different signing identities")
    authority, team = identities.pop()

    output.mkdir(mode=0o700, parents=True, exist_ok=False)
    archive = output / f"{name}.xcarchive"
    relative = f"Applications/{name}.app"
    copy = archive / "Products" / relative
    copy.parent.mkdir(parents=True)
    subprocess.run(["ditto", app, copy], check=True)
    subprocess.run([*verify, copy], check=True)
    props = {k: info[k] for k in ("CFBundleIdentifier", "CFBundleShortVersionString", "CFBundleVersion")}
    props.update(ApplicationPath=relative, Architectures=ARCHS, SigningIdentity=authority, Team=team)
    metadata = dict(ArchiveVersion=2, CreationDate=datetime.now(timezone.utc).replace(tzinfo=None),
                    Name=name, SchemeName=name, ApplicationProperties=props)
    (archive / "Info.plist").write_bytes(plistlib.dumps(metadata))
    for destination in ("export", "upload"):
        options = dict(method="developer-id", destination=destination, teamID=team,
                       signingStyle="manual", signingCertificate=authority, stripSwiftSymbols=False)
        (output / f"{destination}.plist").write_bytes(plistlib.dumps(options))
    print(f"Prepared local archive for {name} {package['version']}. Nothing uploaded.")


if __name__ == "__main__":
    main()
