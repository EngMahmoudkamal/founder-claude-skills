<#
.SYNOPSIS
  Create isolated Claude Code "seats" (one config directory per account) and a .cmd launcher for each.

.DESCRIPTION
  Each seat gets its own CLAUDE_CONFIG_DIR, so its login, settings, history, MCP servers and
  plugins never mix with another seat's. The launcher claude-<seat>.cmd sets the variable for
  that one process only and then runs `claude` with every argument you pass.

  The default ~/.claude directory is never read, moved or changed.
  Safe to run again: existing seats and launchers are kept unless you pass -Force.
  Works in Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Seats
  Seat names: lowercase letters, digits and dashes, e.g. work, personal, client-a.

.PARAMETER Root
  Folder that holds one sub-folder per seat. Default: $env:USERPROFILE\.claude-seats

.PARAMETER BinDir
  Folder for the claude-<seat>.cmd launchers. Default: <Root>\bin

.PARAMETER SharedSkills
  Optional folder of skills to share with every seat. Each seat's skills folder becomes a
  directory junction to it (no admin rights needed). A seat that already has a skills
  folder is left alone.

.PARAMETER AddToPath
  Add BinDir to the current user's PATH (takes effect in new terminals).

.PARAMETER Force
  Rewrite launchers that already exist.

.EXAMPLE
  .\setup-claude-seats.ps1 -Seats work,personal -AddToPath
  # then, in a new terminal:  claude-work   /   claude-personal

.EXAMPLE
  .\setup-claude-seats.ps1 -Seats work,personal -WhatIf
  # shows what would be created and changes nothing
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [Parameter(Mandatory = $true)]
  [string[]] $Seats,
  [string] $Root = (Join-Path $env:USERPROFILE '.claude-seats'),
  [string] $BinDir,
  [string] $SharedSkills,
  [switch] $AddToPath,
  [switch] $Force
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

if (-not $BinDir) { $BinDir = Join-Path $Root 'bin' }
$Root = [System.IO.Path]::GetFullPath($Root)
$BinDir = [System.IO.Path]::GetFullPath($BinDir)

# Write %USERPROFILE%-relative paths into launchers when possible, so a launcher never
# hard-codes the account name and still works if it is copied to another profile.
function ConvertTo-PortablePath([string] $p) {
  $userProfile = [System.IO.Path]::GetFullPath($env:USERPROFILE).TrimEnd('\')
  if ($p.StartsWith($userProfile + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
    return '%USERPROFILE%' + $p.Substring($userProfile.Length)
  }
  return $p
}

$names = @($Seats | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
foreach ($n in $names) {
  if ($n -cnotmatch '^[a-z0-9][a-z0-9-]{0,31}$') {
    throw "Seat name '$n' is not allowed. Use lowercase letters, digits and dashes (max 32)."
  }
}
if ($names.Count -ne @($names | Select-Object -Unique).Count) { throw 'Seat names must be unique.' }

$defaultDir = [System.IO.Path]::GetFullPath((Join-Path $env:USERPROFILE '.claude')).TrimEnd('\')
foreach ($dir in @($Root, $BinDir)) {
  if ($dir.TrimEnd('\') -ieq $defaultDir -or $dir.StartsWith($defaultDir + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to use '$dir': it is inside the default Claude config folder. Pick another -Root."
  }
}

if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  Write-Warning 'The `claude` command is not on PATH yet. The launchers will work once it is installed.'
}
if ($env:ANTHROPIC_API_KEY) {
  Write-Warning 'ANTHROPIC_API_KEY is set in this environment. Claude Code prefers it over a seat''s login, so every seat would bill that key. Remove it from your user environment if seats should use their own logins.'
}

$created = New-Object System.Collections.Generic.List[string]

foreach ($dir in @($Root, $BinDir)) {
  if (-not (Test-Path -LiteralPath $dir)) {
    if ($PSCmdlet.ShouldProcess($dir, 'Create folder')) {
      New-Item -ItemType Directory -Path $dir | Out-Null
      $created.Add("folder   $dir")
    }
  }
}

foreach ($seat in $names) {
  $seatDir = Join-Path $Root $seat
  if (-not (Test-Path -LiteralPath $seatDir)) {
    if ($PSCmdlet.ShouldProcess($seatDir, 'Create seat config folder')) {
      New-Item -ItemType Directory -Path $seatDir | Out-Null
      $created.Add("seat     $seatDir")
    }
  }

  if ($SharedSkills) {
    $target = [System.IO.Path]::GetFullPath($SharedSkills)
    $link = Join-Path $seatDir 'skills'
    if (-not (Test-Path -LiteralPath $target)) { throw "SharedSkills folder '$target' does not exist." }
    if (Test-Path -LiteralPath $link) {
      Write-Verbose "Seat '$seat' already has a skills folder; leaving it alone."
    } elseif ($PSCmdlet.ShouldProcess($link, "Create junction to $target")) {
      New-Item -ItemType Junction -Path $link -Target $target | Out-Null
      $created.Add("junction $link -> $target")
    }
  }

  $launcher = Join-Path $BinDir ("claude-$seat.cmd")
  $portableSeat = ConvertTo-PortablePath $seatDir
  $body = @(
    '@echo off',
    "rem Claude Code seat '$seat': isolated config, login and history.",
    'setlocal',
    "set ""CLAUDE_CONFIG_DIR=$portableSeat""",
    'claude %*'
  ) -join "`r`n"
  if ((Test-Path -LiteralPath $launcher) -and -not $Force) {
    Write-Verbose "Launcher '$launcher' exists; pass -Force to rewrite it."
  } elseif ($PSCmdlet.ShouldProcess($launcher, 'Write launcher')) {
    [System.IO.File]::WriteAllText($launcher, $body + "`r`n", (New-Object System.Text.ASCIIEncoding))
    $created.Add("launcher $launcher")
  }
}

if ($AddToPath) {
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $parts = @()
  if ($userPath) { $parts = $userPath -split ';' | Where-Object { $_ } }
  if ($parts -notcontains $BinDir) {
    if ($PSCmdlet.ShouldProcess('User PATH', "Add $BinDir")) {
      [Environment]::SetEnvironmentVariable('Path', (($parts + $BinDir) -join ';'), 'User')
      $created.Add("PATH     + $BinDir (open a new terminal)")
    }
  }
}

if ($WhatIfPreference) { Write-Host 'WhatIf: nothing was changed.' }
elseif ($created.Count) { $created | ForEach-Object { Write-Host "created  $_" } }
else { Write-Host 'Nothing to do: every seat and launcher already exists.' }
Write-Host ''
foreach ($seat in $names) {
  Write-Host ("claude-{0,-12} -> CLAUDE_CONFIG_DIR={1}" -f $seat, (ConvertTo-PortablePath (Join-Path $Root $seat)))
}
Write-Host ''
Write-Host 'First run of each seat: start it, run /login, and finish the browser sign-in in a private (InPrivate/Incognito) window so the browser does not reuse another account.'
