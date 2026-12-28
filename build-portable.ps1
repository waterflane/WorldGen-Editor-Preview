param(
    [string]$NeoForgeRoot,
    [string]$ForgeRoot,
    [string]$Java21Home = $env:JAVA_HOME,
    [string]$Java17Home = $env:WGE_JAVA17,
    [string]$OutputDir = (Join-Path $PSScriptRoot 'dist'),
    [switch]$SkipSmokeTest
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Read-GradleProperty([string]$Root, [string]$Key) {
    $propFile = Join-Path $Root 'gradle.properties'
    if (!(Test-Path -LiteralPath $propFile -PathType Leaf)) { return $null }
    foreach ($line in (Get-Content -LiteralPath $propFile)) {
        if ($line -match "^$([regex]::Escape($Key))=(.+)$") {
            return $Matches[1].Trim()
        }
    }
    return $null
}

function Write-Utf8NoBom([string]$Path, [string]$Text) {
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Text, $enc)
}

function New-MultiSizeIco([string]$PngPath, [string]$IcoPath) {
    $src = [System.Drawing.Image]::FromFile($PngPath)
    try {
        $sizes = @(16, 32, 48, 64, 256)
        $frames = @()
        foreach ($sz in $sizes) {
            $bmp = New-Object System.Drawing.Bitmap($sz, $sz, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
            $g = [System.Drawing.Graphics]::FromImage($bmp)
            try {
                $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
                $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
                $g.Clear([System.Drawing.Color]::Transparent)
                $g.DrawImage($src, 0, 0, $sz, $sz)
            } finally {
                $g.Dispose()
            }
            $ms = New-Object System.IO.MemoryStream
            try {
                $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                $frames += [pscustomobject]@{ Size = $sz; Bytes = $ms.ToArray() }
            } finally {
                $ms.Dispose()
                $bmp.Dispose()
            }
        }
        $fs = [System.IO.File]::Create($IcoPath)
        $bw = New-Object System.IO.BinaryWriter($fs)
        try {
            $bw.Write([uint16]0)
            $bw.Write([uint16]1)
            $bw.Write([uint16]$frames.Count)
            $offset = 6 + (16 * $frames.Count)
            foreach ($f in $frames) {
                $b = if ($f.Size -ge 256) { [byte]0 } else { [byte]$f.Size }
                $bw.Write($b)
                $bw.Write($b)
                $bw.Write([byte]0)
                $bw.Write([byte]0)
                $bw.Write([uint16]1)
                $bw.Write([uint16]32)
                $bw.Write([uint32]$f.Bytes.Length)
                $bw.Write([uint32]$offset)
                $offset += $f.Bytes.Length
            }
            foreach ($f in $frames) {
                $bw.Write($f.Bytes)
            }
        } finally {
            $bw.Dispose()
            $fs.Dispose()
        }
    } finally {
        $src.Dispose()
    }
}

function Find-GradleJdk([string]$MajorPrefix) {
    $jdks = Join-Path $env:USERPROFILE '.gradle/jdks'
    if (!(Test-Path -LiteralPath $jdks)) { return $null }
    $match = Get-ChildItem -LiteralPath $jdks -Directory -Recurse -Depth 2 -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match "jdk-$MajorPrefix(\.|$|-)" -and (Test-Path -LiteralPath (Join-Path $_.FullName 'bin/java.exe')) } |
        Select-Object -First 1
    if ($match) { return $match.FullName }
    return $null
}

# 1. Locate NeoForge (1.21.1) and Forge (1.20.1) checkouts
$parent = Split-Path -Parent $PSScriptRoot
if (!$NeoForgeRoot -or !$ForgeRoot) {
    $candidates = @()
    foreach ($name in @('WorldGen Editor', 'WorldGen Editor NeoForge')) {
        $p = Join-Path $parent $name
        if (Test-Path -LiteralPath $p) { $candidates += $p }
    }
    $seedRepo = $candidates | Select-Object -First 1
    if ($seedRepo) {
        $wtLines = & git -C $seedRepo worktree list --porcelain 2>$null
        foreach ($line in $wtLines) {
            if (!$line.StartsWith('worktree ')) { continue }
            $wt = $line.Substring(9)
            $ver = Read-GradleProperty $wt 'minecraft_version'
            if ($ver -eq '1.21.1' -and !$NeoForgeRoot) { $NeoForgeRoot = $wt }
            if ($ver -eq '1.20.1' -and !$ForgeRoot) { $ForgeRoot = $wt }
        }
    }
    foreach ($p in $candidates) {
        $ver = Read-GradleProperty $p 'minecraft_version'
        if ($ver -eq '1.21.1' -and !$NeoForgeRoot) { $NeoForgeRoot = $p }
        if ($ver -eq '1.20.1' -and !$ForgeRoot) { $ForgeRoot = $p }
    }
}
if (!$NeoForgeRoot -or !(Test-Path -LiteralPath $NeoForgeRoot)) {
    throw 'Could not locate Minecraft 1.21.1 NeoForge checkout. Pass -NeoForgeRoot <path>.'
}
if (!$ForgeRoot -or !(Test-Path -LiteralPath $ForgeRoot)) {
    throw 'Could not locate Minecraft 1.20.1 Forge checkout. Pass -ForgeRoot <path>.'
}
$NeoForgeRoot = (Resolve-Path -LiteralPath $NeoForgeRoot).Path
$ForgeRoot = (Resolve-Path -LiteralPath $ForgeRoot).Path

$appVersion = Read-GradleProperty $NeoForgeRoot 'mod_version'
if (!$appVersion) { $appVersion = '0.4.0' }

# 2. Locate JDK 21 and JDK 17
if (!$Java21Home) {
    $saved21 = Join-Path $NeoForgeRoot 'preview-engine/build/runtime/java.path'
    if (Test-Path -LiteralPath $saved21) { $Java21Home = (Get-Content -LiteralPath $saved21 -Raw).Trim() }
}
if (!$Java21Home -or !(Test-Path -LiteralPath (Join-Path $Java21Home 'bin/jpackage.exe'))) {
    $found21 = Find-GradleJdk '21'
    if ($found21) { $Java21Home = $found21 }
}
if (!$Java21Home -or !(Test-Path -LiteralPath (Join-Path $Java21Home 'bin/jpackage.exe'))) {
    throw 'JDK 21 (with jlink and jpackage) is required. Pass -Java21Home <path>.'
}

if (!$Java17Home) {
    $saved17 = Join-Path $ForgeRoot 'preview-engine/build/runtime/java.path'
    if (Test-Path -LiteralPath $saved17) { $Java17Home = (Get-Content -LiteralPath $saved17 -Raw).Trim() }
}
if (!$Java17Home -or !(Test-Path -LiteralPath (Join-Path $Java17Home 'bin/java.exe'))) {
    $found17 = Find-GradleJdk '17'
    if ($found17) { $Java17Home = $found17 }
}
if (!$Java17Home -or !(Test-Path -LiteralPath (Join-Path $Java17Home 'bin/java.exe'))) {
    throw 'JDK 17 is required for building the Minecraft 1.20.1 engine bundle. Pass -Java17Home <path>.'
}

Write-Output "Building WorldGen Editor Preview $appVersion portable Windows x64 package"
Write-Output "  NeoForge (1.21.1): $NeoForgeRoot"
Write-Output "  Forge    (1.20.1): $ForgeRoot"
Write-Output "  JDK 21           : $Java21Home"
Write-Output "  JDK 17           : $Java17Home"

$env:JAVA_HOME = $Java21Home
$env:WGE_JAVA17 = $Java17Home

# 3. Build portable launcher jars and engine bundles
Write-Output '[1/6] Building NeoForge 1.21.1 launcher & portable engine bundle...'
Push-Location -LiteralPath $NeoForgeRoot
try {
    & '.\gradlew.bat' ':preview-launcher:portableLauncherDist' ':preview-engine:portablePreviewBundle' '--no-daemon'
    if ($LASTEXITCODE -ne 0) { throw 'NeoForge portable bundle build failed.' }
} finally {
    Pop-Location
}

Write-Output '[2/6] Building Forge 1.20.1 portable engine bundle...'
Push-Location -LiteralPath $ForgeRoot
try {
    & '.\gradlew.bat' ':preview-engine:portablePreviewBundle' '--no-daemon'
    if ($LASTEXITCODE -ne 0) { throw 'Forge portable bundle build failed.' }
} finally {
    Pop-Location
}

# 4. Prepare temp dir, icon, and stripped Java 21 runtime via jlink
$tempRoot = Join-Path $OutputDir '_build-temp'
$appName = 'WorldGen Editor Preview'
$appImageDir = Join-Path $OutputDir $appName
$zipPath = Join-Path $OutputDir "WorldGen-Editor-Preview-$appVersion-windows-x64-portable.zip"

if (Test-Path -LiteralPath $tempRoot) { Remove-Item -LiteralPath $tempRoot -Recurse -Force }
if (Test-Path -LiteralPath $appImageDir) { Remove-Item -LiteralPath $appImageDir -Recurse -Force }
if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
New-Item -ItemType Directory -Force -Path $tempRoot | Out-Null

Write-Output '[3/6] Generating multi-size icon and stripped Java 21 runtime (jlink)...'
$icoPath = Join-Path $tempRoot 'wge.ico'
New-MultiSizeIco (Join-Path $PSScriptRoot 'worldgen_editor_icon.png') $icoPath

$runtimeDir = Join-Path $tempRoot 'runtime'
$modules = 'java.base,java.desktop,java.logging,java.management,java.naming,java.net.http,java.prefs,java.scripting,java.security.jgss,java.sql,java.xml,jdk.httpserver,jdk.unsupported,jdk.crypto.ec,jdk.zipfs'
& (Join-Path $Java21Home 'bin/jlink.exe') `
    '--add-modules' $modules `
    '--output' $runtimeDir `
    '--no-header-files' `
    '--no-man-pages' `
    '--strip-debug' `
    '--compress=zip-6'
if ($LASTEXITCODE -ne 0) { throw 'jlink failed.' }

# 5. Package native Windows app-image via jpackage
Write-Output '[4/6] Creating native Windows executable (jpackage)...'
$launcherLibs = Join-Path $NeoForgeRoot 'preview-launcher/build/portable-libs'
& (Join-Path $Java21Home 'bin/jpackage.exe') `
    '--type' 'app-image' `
    '--name' $appName `
    '--app-version' $appVersion `
    '--vendor' 'waterflane' `
    '--icon' $icoPath `
    '--runtime-image' $runtimeDir `
    '--input' $launcherLibs `
    '--main-jar' 'preview-launcher.jar' `
    '--main-class' 'org.wodichka.worldgen_editor.launcher.PortablePreviewApp' `
    '--java-options' '-Xmx192m' `
    '--java-options' '-Dfile.encoding=UTF-8' `
    '--dest' $OutputDir
if ($LASTEXITCODE -ne 0) { throw 'jpackage failed.' }

# 6. Stage frontend site, WGE engine bundles, and manifest into app/
Write-Output '[5/6] Staging web assets, WGE engine bundles, and running EULA/leak check...'
$appDir = Join-Path $appImageDir 'app'
$siteDir = Join-Path $appDir 'site'
New-Item -ItemType Directory -Force -Path $siteDir | Out-Null

foreach ($fileName in @('index.html', 'styles.css', 'biome-palette.json', 'worldgen_editor_icon.png')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $fileName) -Destination (Join-Path $siteDir $fileName) -Force
}
Get-ChildItem -LiteralPath $PSScriptRoot -File -Filter '*.js' | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $siteDir $_.Name) -Force
}

$nfOut = Join-Path $appDir 'engines/neoforge-1.21.1'
$fgOut = Join-Path $appDir 'engines/forge-1.20.1'
New-Item -ItemType Directory -Force -Path $nfOut, $fgOut | Out-Null

Copy-Item -LiteralPath (Join-Path $NeoForgeRoot 'preview-engine/build/portable/wge-preview-neoforge-1.21.1.jar') -Destination (Join-Path $nfOut 'wge-preview-neoforge-1.21.1.jar') -Force
Copy-Item -LiteralPath (Join-Path $NeoForgeRoot 'preview-engine/build/portable/metadata.json') -Destination (Join-Path $nfOut 'metadata.json') -Force
Copy-Item -LiteralPath (Join-Path $ForgeRoot 'preview-engine/build/portable/wge-preview-forge-1.20.1.jar') -Destination (Join-Path $fgOut 'wge-preview-forge-1.20.1.jar') -Force
Copy-Item -LiteralPath (Join-Path $ForgeRoot 'preview-engine/build/portable/metadata.json') -Destination (Join-Path $fgOut 'metadata.json') -Force

$targets = @(
    [ordered]@{
        id         = 'neoforge-1.21.1'
        minecraft  = '1.21.1'
        loader     = 'neoforge'
        portable   = $true
        engine_jar = 'engines/neoforge-1.21.1/wge-preview-neoforge-1.21.1.jar'
        metadata   = 'engines/neoforge-1.21.1/metadata.json'
    },
    [ordered]@{
        id         = 'forge-1.20.1'
        minecraft  = '1.20.1'
        loader     = 'forge'
        portable   = $true
        engine_jar = 'engines/forge-1.20.1/wge-preview-forge-1.20.1.jar'
        metadata   = 'engines/forge-1.20.1/metadata.json'
    }
)
Write-Utf8NoBom (Join-Path $appDir 'portable-targets.json') (ConvertTo-Json -InputObject $targets -Depth 6)
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'LICENSE.txt') -Destination (Join-Path $appImageDir 'LICENSE.txt') -Force

# EULA & personal-path check inside staged app image
$jarFiles = Get-ChildItem -LiteralPath $appImageDir -Recurse -File -Filter '*.jar'
foreach ($jf in $jarFiles) {
    $zip = [System.IO.Compression.ZipFile]::OpenRead($jf.FullName)
    try {
        foreach ($entry in $zip.Entries) {
            if ($entry.FullName -match '^(net/minecraft|com/mojang)/.*\.class$') {
                throw "EULA CHECK FAILED: Found Mojang class $($entry.FullName) inside $($jf.Name)"
            }
        }
    } finally {
        $zip.Dispose()
    }
}
$textFiles = Get-ChildItem -LiteralPath $appDir -Recurse -File -Include '*.json', '*.cfg', '*.properties', '*.js', '*.html', '*.css'
$leakPattern = 'Users[\\/]|IdeaProjects|ModrinthApp|AppData|WorldGen Editor test'
foreach ($tf in $textFiles) {
    $content = Get-Content -LiteralPath $tf.FullName -Raw
    if ($content -match $leakPattern) {
        throw "LEAK CHECK FAILED: Found local path pattern '$($Matches[0])' in $($tf.FullName)"
    }
}
Write-Output '  EULA & local-path checks PASSED (0 Mojang classes, 0 local paths).'

# Optional live smoke test (downloads official Mojang jars into a temp cache and removes it afterwards)
if (!$SkipSmokeTest) {
    Write-Output '[6/6] Running portable smoke test (1.21.1 + 1.20.1)...'
    $smokeCache = Join-Path $tempRoot 'smoke-cache'
    New-Item -ItemType Directory -Force -Path $smokeCache | Out-Null
    $javaExe = Join-Path $appImageDir 'runtime/bin/java.exe'
    $cp = (Get-ChildItem -LiteralPath $appDir -File -Filter '*.jar' | ForEach-Object { $_.FullName }) -join ';'
    & $javaExe "-Dwge.portable.appDir=$appDir" "-Dwge.preview.cacheDir=$smokeCache" '-cp' $cp 'org.wodichka.worldgen_editor.launcher.PortablePreviewApp' '--smoke-test'
    if ($LASTEXITCODE -ne 0) { throw 'Portable smoke test failed.' }
} else {
    Write-Output '[6/6] Skipping smoke test (-SkipSmokeTest).'
}

# Remove temp dir and pack final release ZIP
if (Test-Path -LiteralPath $tempRoot) { Remove-Item -LiteralPath $tempRoot -Recurse -Force }
Compress-Archive -Path $appImageDir -DestinationPath $zipPath -CompressionLevel Optimal -Force

$zipItem = Get-Item -LiteralPath $zipPath
$zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash
Write-Output ''
Write-Output '=== PORTABLE BUILD COMPLETE ==='
Write-Output ("App EXE : {0}" -f (Join-Path $appImageDir "$appName.exe"))
Write-Output ("ZIP     : {0}" -f $zipPath)
Write-Output ("Size    : {0:N2} MB" -f ($zipItem.Length / 1MB))
Write-Output ("SHA-256 : {0}" -f $zipHash)
