param(
    [switch]$SkipUploads,
    [switch]$SkipEnv
)

$repoRoot = Split-Path $PSScriptRoot -Parent
$prodEnvFile = Join-Path $repoRoot '.env.prod'
$prodEnvVars = @{}
if (Test-Path $prodEnvFile) {
    Get-Content $prodEnvFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith('#') -and $line -match '^([^=]+)=(.*)$') {
            $prodEnvVars[$matches[1].Trim()] = $matches[2].Trim()
        }
    }
}

$dbPassword = if ($env:MEDELIFE_PROD_DB_PASSWORD) { $env:MEDELIFE_PROD_DB_PASSWORD } elseif ($prodEnvVars['MEDELIFE_DB_PASSWORD']) { $prodEnvVars['MEDELIFE_DB_PASSWORD'] } else { $null }
$aesKey = if ($env:MEDELIFE_PROD_AES_KEY) { $env:MEDELIFE_PROD_AES_KEY } elseif ($prodEnvVars['MEDELIFE_AES_KEY']) { $prodEnvVars['MEDELIFE_AES_KEY'] } else { $null }
$geminiKey = if ($env:MEDELIFE_PROD_GEMINI_API_KEY) { $env:MEDELIFE_PROD_GEMINI_API_KEY } elseif ($prodEnvVars['MEDELIFE_GEMINI_API_KEY']) { $prodEnvVars['MEDELIFE_GEMINI_API_KEY'] } else { '' }

if (-not $SkipEnv -and (-not $dbPassword -or -not $aesKey)) {
    throw "Missing production secrets. Set MEDELIFE_PROD_DB_PASSWORD and MEDELIFE_PROD_AES_KEY in the environment or in untracked .env.prod before building a deploy archive."
}

$deployDir = "$env:TEMP\medelife-deploy"
if (Test-Path $deployDir) { Remove-Item $deployDir -Recurse -Force }
New-Item -ItemType Directory -Path $deployDir -Force | Out-Null

Push-Location $repoRoot
try {
    Copy-Item -Path 'api' -Destination $deployDir -Recurse -Force
    Copy-Item -Path 'admin' -Destination $deployDir -Recurse -Force
    Copy-Item -Path 'css' -Destination $deployDir -Recurse -Force
    Copy-Item -Path 'js' -Destination $deployDir -Recurse -Force
    Copy-Item -Path 'migrations' -Destination $deployDir -Recurse -Force
    if (-not $SkipUploads -and (Test-Path 'uploads')) {
        Copy-Item -Path 'uploads' -Destination $deployDir -Recurse -Force
        Get-ChildItem -Path "$deployDir\uploads" -Recurse -File -Filter 'migration-fixture-*' -ErrorAction SilentlyContinue | Remove-Item -Force
    }
    if (Test-Path 'covers') { Copy-Item -Path 'covers' -Destination $deployDir -Recurse -Force }

    $excludedRootFiles = @('package.json','package-lock.json')
    Get-ChildItem -Path . -File | Where-Object { ($_.Extension -in '.html','.svg','.json','.js' -or $_.Name -eq '.htaccess') -and ($_.Name -notin $excludedRootFiles) } | ForEach-Object {
        Copy-Item -Path $_.FullName -Destination $deployDir -Force
    }

    if (-not $SkipEnv) {
        $prodEnv = @"
MEDELIFE_DB_HOST=127.0.0.1
MEDELIFE_DB_PORT=3306
MEDELIFE_DB_NAME=u629648508_medelife_db
MEDELIFE_DB_USER=u629648508_medelife_db
MEDELIFE_DB_PASSWORD=$dbPassword
MEDELIFE_PRIVATE_DIR=/home/u629648508/medelife-private
MEDELIFE_UPLOADS_DIR=/home/u629648508/medelife-uploads
MEDELIFE_HTTPS=1
MEDELIFE_AES_KEY=$aesKey
"@
        if ($geminiKey) {
            $prodEnv += "`nMEDELIFE_GEMINI_API_KEY=$geminiKey"
        }
        $prodEnv = ($prodEnv -replace "`r`n", "`n") + "`n"
        [System.IO.File]::WriteAllText("$deployDir\.env", $prodEnv)
    }

    $zipPath = if ($env:MEDELIFE_DEPLOY_ZIP) { $env:MEDELIFE_DEPLOY_ZIP } else { Join-Path $env:TEMP "medelife-deploy.zip" }
    if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $deployRootResolved = (Resolve-Path $deployDir).Path.TrimEnd('\') + '\'
    $zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        Get-ChildItem -Path $deployDir -Recurse -Force -File | Sort-Object FullName | ForEach-Object {
            $entryName = $_.FullName.Substring($deployRootResolved.Length).Replace('\', '/')
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entryName, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
        }
    } finally {
        $zip.Dispose()
    }
} finally {
    Pop-Location
    if (Test-Path $deployDir) { Remove-Item $deployDir -Recurse -Force }
}
Get-Item $zipPath | Select-Object Name, Length
