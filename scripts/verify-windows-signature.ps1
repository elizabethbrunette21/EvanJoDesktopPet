#Requires -Version 7.0
# Run after release:win. Only the unsigned CI build uses -Preview.
param(
    [string] $Dist,
    [switch] $Preview
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Authenticode verification requires Windows.' }

$root = Split-Path -Parent $PSScriptRoot
$package = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
if (-not $Dist) { $Dist = Join-Path $root $package.build.directories.output }
$Dist = (Resolve-Path -LiteralPath $Dist).ProviderPath
$name = $package.build.productName
$version = $package.version
$exe = Join-Path $Dist "win-unpacked\$name.exe"
$setup = Join-Path $Dist "$name Setup $version.exe"
$zip = Join-Path $Dist "$name-$version-win.zip"

$signer = $null
foreach ($file in @($exe, $setup)) {
    $signature = Get-AuthenticodeSignature -LiteralPath $file
    if ($Preview) {
        if ($signature.Status -ne 'NotSigned' -or $signature.SignerCertificate -or $signature.TimeStamperCertificate) {
            throw "Expected an unsigned preview at $file. Got $($signature.Status)."
        }
        Write-Host "Unsigned preview confirmed for $file"
        continue
    }
    if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode' -or
        -not $signature.SignerCertificate.Thumbprint -or -not $signature.TimeStamperCertificate) {
        throw "Trusted, timestamped Authenticode signature required for $file. Got $($signature.Status)."
    }
    $thumbprint = $signature.SignerCertificate.Thumbprint
    if ($signer -and $signer -ne $thumbprint) { throw 'Installer and application signing certificates differ.' }
    $signer = $thumbprint
    Write-Host "Verified signature and timestamp for $file"
}

# Require one unambiguous root executable and compare bytes without extracting any ZIP paths.
$archive = [System.IO.Compression.ZipFile]::OpenRead($zip)
try {
    $entries = @($archive.Entries | Where-Object { $_.FullName -ieq "$name.exe" })
    if ($entries.Count -ne 1 -or $entries[0].FullName -cne "$name.exe") {
        throw "Expected exactly one $name.exe at the root of $zip."
    }
    $stream = $entries[0].Open()
    try { $zipHash = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
    finally { $stream.Dispose() }
} finally { $archive.Dispose() }

if ($zipHash -ne (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash) {
    throw "Portable ZIP executable differs from $exe."
}
Write-Host "Portable ZIP matches the checked executable (SHA256 $zipHash)."
