$ErrorActionPreference = 'Stop'
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) { throw 'Install Node.js 22 or newer, then run this script again.' }
& $nodeCommand.Source (Join-Path $PSScriptRoot 'server/server.mjs')
