$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$distRoot = Join-Path $projectRoot "dist"
$bundleRoot = Join-Path $distRoot "CalendarDesktop"
$configPath = Join-Path $projectRoot "neutralino.config.json"
$version = (Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json).version
$stageRoot = Join-Path $distRoot "CalendarDesktop-windows-x64"
$zipPath = Join-Path $distRoot "CalendarDesktop-windows-x64-v$version.zip"

$resolvedDist = (Resolve-Path -LiteralPath $distRoot).Path
$resolvedBundle = (Resolve-Path -LiteralPath $bundleRoot).Path
if (-not $resolvedBundle.StartsWith($resolvedDist, [StringComparison]::OrdinalIgnoreCase)) {
  throw "Build bundle is outside the expected dist directory"
}

$executable = Join-Path $resolvedBundle "CalendarDesktop-win_x64.exe"
$resources = Join-Path $resolvedBundle "resources.neu"
if (-not (Test-Path -LiteralPath $executable) -or -not (Test-Path -LiteralPath $resources)) {
  throw "Windows build files are missing; run neu build first"
}

if (Test-Path -LiteralPath $stageRoot) { Remove-Item -LiteralPath $stageRoot -Recurse -Force }
if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
New-Item -ItemType Directory -Path $stageRoot | Out-Null

Copy-Item -LiteralPath $executable -Destination $stageRoot
Copy-Item -LiteralPath $resources -Destination $stageRoot
Copy-Item -LiteralPath (Join-Path $projectRoot "LICENSE") -Destination $stageRoot
Copy-Item -LiteralPath (Join-Path $projectRoot "THIRD_PARTY_NOTICES.md") -Destination $stageRoot
Copy-Item -LiteralPath (Join-Path $projectRoot "README.md") -Destination $stageRoot
Copy-Item -LiteralPath (Join-Path $projectRoot "CHANGELOG.md") -Destination $stageRoot
Copy-Item -LiteralPath (Join-Path $projectRoot "SECURITY.md") -Destination $stageRoot
Copy-Item -LiteralPath (Join-Path $projectRoot "docs") -Destination $stageRoot -Recurse
Copy-Item -LiteralPath (Join-Path $projectRoot "examples") -Destination $stageRoot -Recurse

Compress-Archive -Path (Join-Path $stageRoot "*") -DestinationPath $zipPath -CompressionLevel Optimal
Write-Output "Windows release package: $zipPath"
