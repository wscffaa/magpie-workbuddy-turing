#requires -Version 5.1
<#
.SYNOPSIS
  End-to-end Windows installer: build the local shim, mount the plugin into
  Magpie, and run the live Turing Shield self-test.
#>
$ErrorActionPreference = "Stop"

function Find-Magpie {
  foreach ($name in @("magpie.com", "magpie.exe", "magpie")) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { return $cmd.Source }
  }
  $local = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME "AppData\Local" }
  foreach ($name in @("magpie.com", "magpie.exe")) {
    $cand = Join-Path $local "Programs\magpie\$name"
    if (Test-Path -LiteralPath $cand) { return $cand }
  }
  return $null
}

$magpie = Find-Magpie
if (-not $magpie) {
  throw "Magpie CLI not found. Install it first or run scripts\setup-shim.ps1 for the shim only."
}

& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "scripts\setup-shim.ps1")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# Older Magpie versions reject --yes. Keep their interactive confirmation.
try {
  $pluginHelp = & $magpie plugin --help 2>&1 | Out-String
} catch {
  # Windows PowerShell can turn a diagnostic on stderr into a terminating error.
  $pluginHelp = ''
}
$addArgs = @("plugin", "add")
if ($LASTEXITCODE -eq 0 -and $pluginHelp -match '(?im)\badd\b[^\r\n]*--yes\b') {
  $addArgs += "--yes"
}
Write-Host "Mounting plugin into Magpie from $PSScriptRoot ..."
& $magpie @addArgs $PSScriptRoot
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Running live Turing Shield self-test ..."
node (Join-Path $PSScriptRoot "test\test-turing.mjs")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Next: disable the stock plugin with magpie plugin off @magpie-community/opencode-workbuddy-auth"
