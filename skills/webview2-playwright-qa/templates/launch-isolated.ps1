<#
.SYNOPSIS
  Start a WebView2 (wry/tao, WinUI, WPF) or Electron app against a throw-away profile with a local
  DevTools port, so Playwright can drive it without touching the real user's data.

.DESCRIPTION
  - Creates a fresh profile folder under %TEMP% (or -ProfileRoot) for this run.
  - Points WebView2's user data folder there (WEBVIEW2_USER_DATA_FOLDER) and opens a loopback
    DevTools port (WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=N).
  - Points the app's own data folder there through the env var your app reads (-DataEnvVar).
  - Refuses to run if the profile would land inside %APPDATA% or the app's real data folder.
  - Optionally copies a seed folder (a known test library) into the profile first.
  - Waits until http://127.0.0.1:<port>/json/version answers, then writes qa-session.json.
  Environment variables are set for this process and its child only; nothing is written to the
  user or machine environment.

.EXAMPLE
  .\launch-isolated.ps1 -Exe .\target\release\myapp.exe -DataEnvVar MYAPP_DATA_DIR -Seed .\qa\seed
.EXAMPLE
  # Electron: pass the port and data folder as arguments instead ({port} and {profile} are filled in)
  .\launch-isolated.ps1 -Exe .\dist\MyApp.exe -ExeArgs '--remote-debugging-port={port}','--user-data-dir={profile}\electron'
.EXAMPLE
  .\launch-isolated.ps1 -Stop          # stops the app started by the last run and removes its profile
#>
[CmdletBinding()]
param(
  [string] $Exe,
  [int] $Port = 9223,
  [string] $DataEnvVar,
  [string] $RealDataDir,
  [string] $Seed,
  [string[]] $ExeArgs = @(),
  [string] $ProfileRoot = $env:TEMP,
  [int] $TimeoutSec = 30,
  [string] $SessionFile = (Join-Path (Get-Location) 'qa-session.json'),
  [switch] $Stop,
  [switch] $KeepProfile
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

function Test-Inside([string] $child, [string] $parent) {
  if (-not $parent) { return $false }
  $c = [System.IO.Path]::GetFullPath($child).TrimEnd('\') + '\'
  $p = [System.IO.Path]::GetFullPath($parent).TrimEnd('\') + '\'
  return $c.StartsWith($p, [System.StringComparison]::OrdinalIgnoreCase)
}

if ($Stop) {
  if (-not (Test-Path -LiteralPath $SessionFile)) { Write-Host 'No qa-session.json here; nothing to stop.'; return }
  $s = Get-Content -LiteralPath $SessionFile -Raw | ConvertFrom-Json
  $p = Get-Process -Id $s.pid -ErrorAction SilentlyContinue
  if ($p -and $p.Path -and ([System.IO.Path]::GetFullPath($p.Path) -ieq $s.exe)) {
    Stop-Process -Id $s.pid
    Write-Host "Stopped PID $($s.pid)."
  } else {
    Write-Host "PID $($s.pid) is no longer the QA app; not stopping anything."
  }
  if (-not $KeepProfile -and (Test-Path -LiteralPath $s.profile) -and (Test-Inside $s.profile $s.profileRoot)) {
    Start-Sleep -Milliseconds 800   # let WebView2 release its files
    Remove-Item -LiteralPath $s.profile -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "Removed profile $($s.profile)."
  }
  Remove-Item -LiteralPath $SessionFile -Force
  return
}

if (-not $Exe) { throw 'Pass -Exe <path to the app executable> (or -Stop).' }
$exePath = [System.IO.Path]::GetFullPath($Exe)
if (-not (Test-Path -LiteralPath $exePath)) { throw "Executable not found: $exePath" }

# The DevTools port must be free, or Playwright would attach to some other process.
$inUse = $false
try {
  $client = New-Object System.Net.Sockets.TcpClient
  $client.Connect('127.0.0.1', $Port); $inUse = $true; $client.Close()
} catch { $inUse = $false }
if ($inUse) { throw "Port $Port is already in use. Close the other app or pass -Port." }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$name = [System.IO.Path]::GetFileNameWithoutExtension($exePath)
$profileRootFull = [System.IO.Path]::GetFullPath($ProfileRoot)
$profilePath = Join-Path $profileRootFull "qa-$name-$stamp"

# Hard guard: never let a QA profile resolve to real user data.
foreach ($real in @($env:APPDATA, $RealDataDir)) {
  if ($real -and ((Test-Inside $profilePath $real) -or (Test-Inside $real $profilePath))) {
    throw "Refusing: QA profile '$profilePath' overlaps real data folder '$real'."
  }
}

New-Item -ItemType Directory -Path $profilePath | Out-Null
$webviewDir = Join-Path $profilePath 'webview2'
$appDataDir = Join-Path $profilePath 'appdata'
New-Item -ItemType Directory -Path $webviewDir, $appDataDir | Out-Null
if ($Seed) {
  $seedFull = [System.IO.Path]::GetFullPath($Seed)
  if (-not (Test-Path -LiteralPath $seedFull)) { throw "Seed folder not found: $seedFull" }
  Copy-Item -Path (Join-Path $seedFull '*') -Destination $appDataDir -Recurse -Force
}

# Process-scoped environment for the child only.
$env:WEBVIEW2_USER_DATA_FOLDER = $webviewDir
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$Port"
if ($DataEnvVar) { Set-Item -Path "Env:$DataEnvVar" -Value $appDataDir }

$argList = @($ExeArgs | ForEach-Object { $_.Replace('{port}', "$Port").Replace('{profile}', $profilePath) })
$startArgs = @{ FilePath = $exePath; PassThru = $true }
if ($argList.Count) { $startArgs.ArgumentList = $argList }
$proc = Start-Process @startArgs

$deadline = (Get-Date).AddSeconds($TimeoutSec)
$version = $null
while ((Get-Date) -lt $deadline -and -not $version) {
  Start-Sleep -Milliseconds 300
  if ($proc.HasExited) { throw "The app exited early (code $($proc.ExitCode)). Profile kept at $profilePath." }
  try { $version = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/version" -TimeoutSec 2 } catch { $version = $null }
}
if (-not $version) { throw "DevTools did not answer on port $Port within $TimeoutSec s. Does the app create its WebView2 environment without overriding these variables?" }

$session = [ordered]@{
  pid         = $proc.Id
  exe         = $exePath
  port        = $Port
  cdp         = "http://127.0.0.1:$Port"
  browser     = $version.Browser
  profile     = $profilePath
  profileRoot = $profileRootFull
  appDataDir  = $appDataDir
  webviewDir  = $webviewDir
  started     = (Get-Date).ToString('o')
}
$session | ConvertTo-Json | Set-Content -LiteralPath $SessionFile -Encoding UTF8
Write-Host "QA app running: PID $($proc.Id), $($version.Browser)"
Write-Host "CDP endpoint:   http://127.0.0.1:$Port"
Write-Host "Profile:        $profilePath"
Write-Host "Next:           node qa-smoke.mjs --cdp http://127.0.0.1:$Port --out qa-out"
