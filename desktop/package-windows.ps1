$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$Root = Split-Path -Parent $PSScriptRoot
$Dist = Join-Path $Root "dist"
$Output = Join-Path $Root "dist-desktop"
$Build = Join-Path $Output "native-build"
$SDKVersion = "1.0.4370.26"
$Package = "Microsoft.Web.WebView2.$SDKVersion"
$NuGetOutput = Join-Path $Build "nuget"
New-Item -ItemType Directory -Force -Path $Build | Out-Null

& nuget install Microsoft.Web.WebView2 -Version $SDKVersion -Source "https://api.nuget.org/v3/index.json" -OutputDirectory $NuGetOutput -NonInteractive
if ($LASTEXITCODE -ne 0) { throw "WebView2 SDK install failed." }
$Native = Join-Path $NuGetOutput "$Package/build/native"
$Sources = [ordered]@{
  ".html" = "text/html; charset=utf-8"
  ".js" = "text/javascript; charset=utf-8"
  ".css" = "text/css; charset=utf-8"
  ".webp" = "image/webp"
  ".png" = "image/png"
}

$Icon = (Join-Path $PSScriptRoot "nexus.ico").Replace("\", "/")
$Resources = @("1 ICON `"$Icon`"")
$Routes = @()
$ResourceId = 101
foreach ($Asset in Get-ChildItem $Dist -File -Recurse | Sort-Object FullName) {
  $Relative = $Asset.FullName.Substring($Dist.Length + 1).Replace("\", "/")
  $Extension = $Asset.Extension
  if (!$Sources.Contains($Extension) -or $Relative -notmatch '^[a-zA-Z0-9._/-]+$') {
    throw "Unexpected web asset: $Relative"
  }
  $NativePath = $Asset.FullName.Replace("\", "/")
  $Resources += "$ResourceId RCDATA `"$NativePath`""
  $Routes += "    {L`"/$Relative`", $ResourceId, L`"$($Sources[$Extension])`"},"
  $ResourceId++
}
if ($ResourceId -eq 101) { throw "Web build is empty." }
$Resources | Set-Content (Join-Path $Build "resources.rc") -Encoding ascii
(@("constexpr Resource appResources[] = {") + $Routes + @("};")) |
  Set-Content (Join-Path $Build "resources.h") -Encoding ascii

$VsWhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio/Installer/vswhere.exe"
$Install = & $VsWhere -latest -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$Install) { throw "Visual Studio C++ Build Tools are required." }
$VsDev = Join-Path $Install "VC/Auxiliary/Build/vcvars64.bat"
$Exe = Join-Path $Output "TFT-Nexus-Windows-x64.exe"
$Res = Join-Path $Build "resources.res"
$Obj = Join-Path $Build "main.obj"
$Source = Join-Path $PSScriptRoot "main.cpp"
$Loader = Join-Path $Native "x64/WebView2LoaderStatic.lib"
$Compile = Join-Path $Build "compile.cmd"
@"
@echo off
call "$VsDev" >nul || exit /b
rc /nologo /fo "$Res" "$Build\resources.rc" || exit /b
cl /nologo /std:c++20 /EHsc /O2 /MT /utf-8 /DUNICODE /D_UNICODE /DNOMINMAX /I "$Build" /I "$Native\include" /Fo"$Obj" "$Source" "$Res" "$Loader" user32.lib gdi32.lib ole32.lib shell32.lib shlwapi.lib version.lib advapi32.lib uuid.lib /link /SUBSYSTEM:WINDOWS /OUT:"$Exe"
"@ | Set-Content $Compile -Encoding ascii
& cmd /c $Compile
if ($LASTEXITCODE -ne 0 -or !(Test-Path $Exe)) { throw "Native Windows build failed." }
Get-Item $Exe | Select-Object Name, Length
