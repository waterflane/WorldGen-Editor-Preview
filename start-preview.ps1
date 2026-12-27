param([string]$JavaHome=$env:JAVA_HOME,[string]$Java17Home=$env:WGE_JAVA17,[string]$ForgeRoot,[switch]$Prepare,[switch]$PrepareOnly,[switch]$Offline,[int]$Port=8765)
$ErrorActionPreference='Stop'
$taskService=$null
try { $taskService=Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/info" -TimeoutSec 1 } catch {}
if($taskService){
    if($Prepare -or $PrepareOnly){throw 'Stop the running preview before preparing changed Java sources.'}
    if($taskService.protocol -ne 4){throw 'The running preview is outdated. Stop it and prepare the protocol 4 launcher.'}
    Write-Output "WGE preview is already running: http://127.0.0.1:$Port/";return
}
$taskRepositoryRoot=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../WorldGen Editor')).Path
function Read-CheckoutVersion([string]$Root){
    $propertyFile=Join-Path $Root 'gradle.properties'
    if(Test-Path -LiteralPath $propertyFile){
        foreach($line in (Get-Content -LiteralPath $propertyFile)){
            if($line -match '^minecraft_version=(.+)$'){return $Matches[1].Trim()}
        }
    }
}
function Test-PreviewRuntime([string]$Metadata,[string]$Minecraft){
    if(!(Test-Path -LiteralPath $Metadata)){return $false}
    try {return (Get-Content -LiteralPath $Metadata -Raw | ConvertFrom-Json).info.minecraft -eq $Minecraft}
    catch {return $false}
}
$taskNeoForgeRoot=$null
$taskForgeRoot=$null
foreach($taskLine in (& git -C $taskRepositoryRoot worktree list --porcelain)){
    if(!$taskLine.StartsWith('worktree ')){continue}
    $taskCheckout=$taskLine.Substring(9)
    switch(Read-CheckoutVersion $taskCheckout){
        '1.21.1' {if(!$taskNeoForgeRoot){$taskNeoForgeRoot=$taskCheckout}}
        '1.20.1' {if(!$taskForgeRoot){$taskForgeRoot=$taskCheckout}}
    }
}
if(!$taskNeoForgeRoot){throw 'No Minecraft 1.21.1 checkout found. Prepare a NeoForge checkout in a Git worktree.'}
$taskModRoot=(Resolve-Path -LiteralPath $taskNeoForgeRoot).Path
if(!$ForgeRoot){$ForgeRoot=$taskForgeRoot}
$taskSavedJava=Join-Path $taskModRoot 'preview-engine/build/runtime/java.path'
if(!$JavaHome -and (Test-Path -LiteralPath $taskSavedJava)){$JavaHome=(Get-Content -LiteralPath $taskSavedJava -Raw).Trim()}
if(!$JavaHome){throw 'Set JavaHome to a Java 21 or newer JDK for the NeoForge build and launcher.'}
$env:JAVA_HOME=$JavaHome
if(!$Java17Home -and $ForgeRoot){
    $taskSaved17=Join-Path $ForgeRoot 'preview-engine/build/runtime/java.path'
    $taskSavedMetadata17=Join-Path $ForgeRoot 'preview-engine/build/runtime/metadata.json'
    if((Test-Path -LiteralPath $taskSaved17) -and (Test-PreviewRuntime $taskSavedMetadata17 '1.20.1')){
        $Java17Home=(Get-Content -LiteralPath $taskSaved17 -Raw).Trim()
    }
}
if(!$Java17Home){
    $taskJdks=Join-Path $env:USERPROFILE '.gradle/jdks'
    if(Test-Path -LiteralPath $taskJdks){$taskJdk17=Get-ChildItem -LiteralPath $taskJdks -Directory -Recurse -Depth 1 | Where-Object { $_.Name -match '^jdk-17' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'bin/java.exe')) } | Select-Object -First 1;if($taskJdk17){$Java17Home=$taskJdk17.FullName}}
}
if($Java17Home){$env:WGE_JAVA17=$Java17Home}
function Invoke-PreviewPreparation([string]$Root,[string[]]$Tasks){
    Push-Location -LiteralPath $Root
    try { $taskOptions=@('--no-daemon');if($Offline){$taskOptions+='--offline'};& './gradlew.bat' @Tasks @taskOptions;if($LASTEXITCODE){throw 'Preview preparation failed.'} }
    finally { Pop-Location }
}
$taskLauncherArgs=Join-Path $taskModRoot 'preview-launcher/build/runtime/java.args'
$taskMetadata21=Join-Path $taskModRoot 'preview-engine/build/runtime/metadata.json'
if($Prepare -or !(Test-Path -LiteralPath $taskLauncherArgs) -or !(Test-PreviewRuntime $taskMetadata21 '1.21.1')){Invoke-PreviewPreparation $taskModRoot @(':preview-launcher:prepareLauncher',':preview-engine:preparePreview')}
$taskTargets=@([ordered]@{id='neoforge-1.21.1';minecraft='1.21.1';loader='neoforge';java=(Join-Path ((Get-Content -LiteralPath $taskSavedJava -Raw).Trim()) 'bin/java.exe');root=$taskModRoot;args=(Join-Path $taskModRoot 'preview-engine/build/runtime/java.args');metadata=$taskMetadata21})
if($ForgeRoot){
    $ForgeRoot=(Resolve-Path -LiteralPath $ForgeRoot).Path
    if((Get-Content -LiteralPath (Join-Path $ForgeRoot 'gradle.properties')) -notcontains 'minecraft_version=1.20.1'){throw 'ForgeRoot must be the ported Minecraft 1.20.1 checkout.'}
    $taskMetadata20=Join-Path $ForgeRoot 'preview-engine/build/runtime/metadata.json'
    if($Prepare -or !(Test-PreviewRuntime $taskMetadata20 '1.20.1')){
        if(!$Java17Home){throw 'Set Java17Home to prepare the Minecraft 1.20.1 runtime.'}
        Invoke-PreviewPreparation $ForgeRoot @(':preview-engine:preparePreview')
    }
    $taskRuntime17=(Get-Content -LiteralPath (Join-Path $ForgeRoot 'preview-engine/build/runtime/java.path') -Raw).Trim()
    $taskTargets+=[ordered]@{id='forge-1.20.1';minecraft='1.20.1';loader='forge';java=(Join-Path $taskRuntime17 'bin/java.exe');root=$ForgeRoot;args=(Join-Path $ForgeRoot 'preview-engine/build/runtime/java.args');metadata=$taskMetadata20}
}else{
    $taskMissing=Join-Path $taskModRoot 'build/unprepared-forge-runtime'
    $taskTargets+=[ordered]@{id='forge-1.20.1';minecraft='1.20.1';loader='forge';java=(Join-Path $taskMissing 'java.exe');root=$taskMissing;args=(Join-Path $taskMissing 'java.args');metadata=(Join-Path $taskMissing 'metadata.json')}
}
$taskManifest=Join-Path $taskModRoot 'preview-launcher/build/runtime/targets.json'
ConvertTo-Json -InputObject @($taskTargets) -Depth 8 | Set-Content -LiteralPath $taskManifest -Encoding utf8NoBOM
if($PrepareOnly){Write-Output "Prepared preview launcher: $taskManifest";return}
$taskLauncherJava=(Get-Content -LiteralPath (Join-Path $taskModRoot 'preview-launcher/build/runtime/java.path') -Raw).Trim()
& (Join-Path $taskLauncherJava 'bin/java.exe') "-Dwge.preview.port=$Port" "@$taskLauncherArgs" $PSScriptRoot $taskManifest
exit $LASTEXITCODE
