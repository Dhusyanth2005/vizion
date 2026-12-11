$ErrorActionPreference = "Stop"
$nativeDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent $nativeDir
$prebuiltDir = Join-Path $nativeDir "prebuilt"
New-Item -ItemType Directory -Force -Path $prebuiltDir | Out-Null
$outNode = Join-Path $prebuiltDir "viziondeck_native.node"

# Try MinGW g++ first if MSVC cl.exe is unavailable
$hasCl = $null -ne (Get-Command cl.exe -ErrorAction SilentlyContinue)
if (-not $hasCl -and (Get-Command g++.exe -ErrorAction SilentlyContinue)) {
    Write-Host "[native:build] Building with MinGW g++ (host-agnostic N-API)..."
    $nodeInc = $null
    $cacheBase = Join-Path $env:LOCALAPPDATA "node-gyp\Cache"
    if (Test-Path $cacheBase) {
        $verDir = Get-ChildItem $cacheBase -Directory | Sort-Object Name -Descending | Select-Object -First 1
        if ($verDir) {
            $candidate = Join-Path $verDir.FullName "include\node"
            if (Test-Path (Join-Path $candidate "node_api.h")) { $nodeInc = $candidate }
        }
    }
    if (-not $nodeInc) {
        throw "Could not find node_api.h in $cacheBase. Run 'npx node-gyp install' first."
    }
    $napiInc = Join-Path $rootDir "node_modules\node-addon-api"
    $sources = @(
        "src/addon.cpp",
        "src/taskbar_manager.cpp",
        "src/window_hook.cpp",
        "src/system_controls.cpp",
        "src/media_session.cpp",
        "src/utils.cpp",
        "src/napi_win_host.cpp"
    ) | ForEach-Object { Join-Path $nativeDir $_ }

    & g++.exe -shared -O2 -std=c++17 `
        -DNAPI_DISABLE_CPP_EXCEPTIONS -DNAPI_VERSION=8 -DWIN32_LEAN_AND_MEAN -DUNICODE -D_UNICODE `
        -I"$nodeInc" -I"$napiInc" `
        @sources `
        -lgdiplus -lshlwapi -ldwmapi -lpsapi -lole32 -loleaut32 -luuid `
        -lwinmm -lwlanapi -lbthprops -ldxva2 -liphlpapi -lpowrprof -lruntimeobject -lwbemuuid `
        -static-libgcc -static-libstdc++ `
        -o "$outNode"
    if ($LASTEXITCODE -ne 0) { throw "g++ build failed with exit code $LASTEXITCODE" }
    Write-Host "[native:build] Built $outNode ($([Math]::Round((Get-Item $outNode).Length / 1KB, 1)) KB)"
    exit 0
}

# Fallback to node-gyp (MSVC)
Write-Host "[native:build] Building with node-gyp..."
Push-Location $nativeDir
try {
    & npx node-gyp rebuild
    if ($LASTEXITCODE -ne 0) { throw "node-gyp rebuild failed" }
    $relNode = Join-Path $nativeDir "build\Release\viziondeck_native.node"
    Copy-Item $relNode $outNode -Force
    Write-Host "[native:build] Copied $relNode -> $outNode"
} finally {
    Pop-Location
}
