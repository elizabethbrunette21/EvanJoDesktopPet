#requires -Version 7.0
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or
    $env:EVAN_RUNNER_ENVIRONMENT -ne 'github-hosted' -or -not $env:RUNNER_TEMP) {
    throw 'This installer test requires a disposable GitHub-hosted Windows runner.'
}

$root = Split-Path -Parent $PSScriptRoot
$package = Get-Content -Raw -LiteralPath "$root\package.json" | ConvertFrom-Json
$version = $package.version
$dist = "$root\dist"
$setup = "$dist\Evan Setup $version.exe"
$previous = "$root\tmp\evan-previous\dist\Evan Setup 0.1.0.exe"
$work = Join-Path $env:RUNNER_TEMP "Evan install test $([guid]::NewGuid())"
$installDir = "$work\Evan"
$uninstaller = "$installDir\Uninstall Evan.exe"
$preferences = Join-Path $env:APPDATA "$($package.name)\preferences.json"

# Fixed since 0.1.0. Changing appId would break discovery of the previous install.
$appGuid = '2f153651-7e9d-5609-bf0c-3d4e4ddc7f2c'
$installKey = "HKCU:\Software\$appGuid"
$uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$appGuid"
$links = @(
    Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Evan.lnk'
    Join-Path ([Environment]::GetFolderPath('Programs')) 'Evan.lnk'
)

function Assert-NoInstallation {
    foreach ($item in @($installDir, $installKey, $uninstallKey) + $links) {
        if (Test-Path -LiteralPath $item) { throw "Unexpected Evan installation entry: $item" }
    }
}

function Invoke-EvanSetup([string]$file, [string]$options) {
    $process = Start-Process -FilePath $file -ArgumentList $options -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw "$file failed with exit code $($process.ExitCode)" }
}

function Assert-Installation([string]$expected) {
    $location = Get-ItemPropertyValue -LiteralPath $installKey -Name InstallLocation
    $entry = Get-ItemProperty -LiteralPath $uninstallKey
    if ($location -ne $installDir -or $entry.DisplayVersion -ne $expected -or
        $entry.UninstallString -ne ('"{0}" /currentuser' -f $uninstaller) -or
        -not (Test-Path -LiteralPath $uninstaller -PathType Leaf)) {
        throw "Unexpected NSIS registration for $expected at $location"
    }
    $exe = "$installDir\Evan.exe"
    $metadata = (Get-Item -LiteralPath $exe).VersionInfo
    if ($metadata.ProductVersion -notmatch ('^' + [regex]::Escape($expected) + '(?:$|[.+-])')) {
        throw "Expected $expected, found executable version $($metadata.ProductVersion)"
    }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($link in $links) {
        if (-not (Test-Path -LiteralPath $link) -or $shell.CreateShortcut($link).TargetPath -ne $exe) {
            throw "Missing or misdirected shortcut: $link"
        }
    }
    Write-Host "Verified Evan $expected, current-user registration and both shortcuts at $location"
}

function Assert-Payload([string]$folder) {
    foreach ($part in 'Evan.exe', 'resources\app.asar') {
        $expected = (Get-FileHash -LiteralPath "$dist\win-unpacked\$part").Hash
        if ((Get-FileHash -LiteralPath "$folder\$part").Hash -ne $expected) {
            throw "$folder\$part differs from the tested unpacked build"
        }
    }
    Write-Host "Verified executable and app.asar in $folder"
}

function Invoke-EvanSmoke([string]$folder, [string]$scale) {
    Write-Host "Starting $folder\Evan.exe with forced device scale $scale"
    node "$PSScriptRoot\smoke-packaged.cjs" --binary "$folder\Evan.exe" "--force-device-scale-factor=$scale"
    if ($LASTEXITCODE -ne 0) { throw "Packaged smoke test failed in $folder" }
}

Assert-NoInstallation
if (Test-Path -LiteralPath $preferences) { throw 'Unexpected existing Evan preferences' }
New-Item -ItemType Directory -Path $work | Out-Null

# NSIS requires /D to be last and unquoted, including when the path contains spaces.
Invoke-EvanSetup $previous "/S /currentuser /D=$installDir"
Assert-Installation '0.1.0'
New-Item -ItemType Directory -Path (Split-Path -Parent $preferences) -Force | Out-Null
New-Item -ItemType File -Path $preferences -Value '{"version":2,"roaming":true,"paused":true}' | Out-Null
$before = (Get-FileHash -LiteralPath $preferences).Hash

# No /D here. The upgrade must find and reuse the previous custom directory.
Invoke-EvanSetup $setup '/S /currentuser'
Assert-Installation $version
Assert-Payload $installDir
Invoke-EvanSmoke $installDir '1.25'
if ((Get-FileHash -LiteralPath $preferences).Hash -ne $before) { throw 'Upgrade changed preferences' }
Write-Host "Upgrade from 0.1.0 to $version preserved the install location and preference file"
Invoke-EvanSetup $uninstaller '/S /currentuser'
Assert-NoInstallation

Invoke-EvanSetup $setup "/S /currentuser /D=$installDir"
Assert-Installation $version
Assert-Payload $installDir
Invoke-EvanSmoke $installDir '1'
Invoke-EvanSetup $uninstaller '/S /currentuser'
Assert-NoInstallation
Write-Host 'Fresh installation, isolated launch and removal of files, registry entries and shortcuts passed'

$portable = "$work\portable"
Expand-Archive -LiteralPath "$dist\Evan-$version-win.zip" -DestinationPath $portable
Assert-Payload $portable
Invoke-EvanSmoke $portable '1.5'
Assert-NoInstallation
Write-Host 'Portable ZIP ran without installing Evan'
