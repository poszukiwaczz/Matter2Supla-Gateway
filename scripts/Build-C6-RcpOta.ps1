param(
    [ValidateSet('c6-4mb', 'c6-8mb', 'xiao-c6', 'xiao-c6-usb', 'xiao-c5', 'xiao-c5-usb')]
    [string]$Board = '',
    [ValidateSet('esp32c6', 'esp32c5')]
    [string]$Target = 'esp32c6',
    [string]$EspRoot = 'C:\esp'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'firmware\c6-rcp-ota'

if (!$Board) {
    $Board = if ($Target -eq 'esp32c5') { 'xiao-c5' } else { 'c6-4mb' }
}

$profiles = @{
    'c6-4mb'      = @{ target = 'esp32c6'; defaults = 'sdkconfig.defaults.esp32c6';     work = 'lab-work\c6-rcp-2xota-scratch';          out = 'build-artifacts\c6-rcp-2xota';          prefix = 'Matter2Supla-RCP-C6-4MB';      chip = 13 }
    'c6-8mb'  = @{ target = 'esp32c6'; defaults = 'sdkconfig.defaults.esp32c6_8mb'; work = 'lab-work\c6-8mb-rcp-2xota-scratch';  out = 'build-artifacts\c6-8mb-rcp-2xota';  prefix = 'Matter2Supla-RCP-C6-8MB';   chip = 13 }
    'xiao-c6'     = @{ target = 'esp32c6'; defaults = 'sdkconfig.defaults.xiao_c6';     work = 'lab-work\xiao-c6-rcp-2xota-scratch';     out = 'build-artifacts\xiao-c6-rcp-2xota';     prefix = 'Matter2Supla-RCP-C6-XIAO';     chip = 13 }
    'xiao-c6-usb' = @{ target = 'esp32c6'; defaults = 'sdkconfig.defaults.xiao_c6_usb'; work = 'lab-work\xiao-c6-usb-rcp-2xota-scratch'; out = 'build-artifacts\xiao-c6-usb-rcp-2xota'; prefix = 'Matter2Supla-RCP-C6-XIAO-USB'; chip = 13 }
    'xiao-c5'     = @{ target = 'esp32c5'; defaults = 'sdkconfig.defaults.esp32c5';     work = 'lab-work\c5-xiao-rcp-2xota-scratch';     out = 'build-artifacts\c5-xiao-rcp-2xota';     prefix = 'Matter2Supla-RCP-C5-XIAO';     chip = 23 }
    'xiao-c5-usb' = @{ target = 'esp32c5'; defaults = 'sdkconfig.defaults.xiao_c5_usb'; work = 'lab-work\xiao-c5-usb-rcp-2xota-scratch'; out = 'build-artifacts\xiao-c5-usb-rcp-2xota'; prefix = 'Matter2Supla-RCP-C5-XIAO-USB'; chip = 23 }
}
$p = $profiles[$Board]
$idfTarget = $p.target
$defaultsTarget = $p.defaults
$work = Join-Path $EspRoot $p.work
$outDir = Join-Path $root $p.out

$vh = Get-Content -LiteralPath (Join-Path $src 'main/rcp_ota_version.h') -Raw
$verPattern = if ($idfTarget -eq 'esp32c5') { 'RCP_OTA_VERSION\s+"([^"]*c5[^"]*)"' } else { 'RCP_OTA_VERSION\s+"([^"]*c6[^"]*)"' }
$rcpVersion = [regex]::Match($vh, $verPattern).Groups[1].Value
if (!$rcpVersion) { throw "rcp_ota_version.h: missing RCP_OTA_VERSION for $idfTarget" }
New-Item -ItemType Directory -Path $work, $outDir -Force | Out-Null

# Copy project into clean scratch tree
Copy-Item "$src\CMakeLists.txt", "$src\partitions.csv", "$src\sdkconfig.defaults", "$src\$defaultsTarget" $work -Force
New-Item -ItemType Directory -Path "$work\main" -Force | Out-Null
Copy-Item "$src\main\*" "$work\main\" -Recurse -Force
$protoDst = Join-Path (Split-Path $work -Parent) 'rcp-ota-common'
New-Item -ItemType Directory -Path $protoDst -Force | Out-Null
Copy-Item (Join-Path $root 'firmware\rcp-ota-common\rcp_uart_ota_proto.h') $protoDst -Force

$env:CCACHE_DISABLE = '1'
. (Join-Path $EspRoot 'esp-idf\export.ps1')

Push-Location $work
try {
    Remove-Item "$work\sdkconfig" -Force -ErrorAction SilentlyContinue
    & idf.py -D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;$defaultsTarget" set-target $idfTarget
    if ($LASTEXITCODE -ne 0) { throw "idf.py set-target $idfTarget failed ($LASTEXITCODE)" }
    & idf.py build
    if ($LASTEXITCODE -ne 0) { throw "idf.py build failed ($LASTEXITCODE)" }

    $flashArgs = Get-Content "$work\build\flasher_args.json" -Raw | ConvertFrom-Json
    $bootOffset = $flashArgs.bootloader.offset
    $flashSize = $flashArgs.flash_settings.flash_size
    $flashMode = $flashArgs.flash_settings.flash_mode
    $flashFreq = $flashArgs.flash_settings.flash_freq

    $prefix = $p.prefix
    $appBin = Join-Path $outDir "$prefix-$rcpVersion-APP.bin"
    $factoryBin = Join-Path $outDir "$prefix-$rcpVersion-FULL-FLASH-0x0.bin"
    Copy-Item "$work\build\esp_ot_rcp.bin" $appBin -Force

    & python -m esptool --chip $idfTarget merge-bin -o $factoryBin `
        --flash-mode $flashMode --flash-freq $flashFreq --flash-size $flashSize `
        $bootOffset "$work\build\bootloader\bootloader.bin" `
        0x8000 "$work\build\partition_table\partition-table.bin" `
        0x10000 "$work\build\ota_data_initial.bin" `
        0x20000 "$work\build\esp_ot_rcp.bin"
    if ($LASTEXITCODE -ne 0) { throw "esptool merge-bin failed ($LASTEXITCODE)" }
    Write-Host "$Board ($idfTarget) 2xOTA RCP build complete (boot=$bootOffset, flash=$flashSize): $appBin & $factoryBin"

    $files = Get-ChildItem $outDir -File | Where-Object { $_.Name -like "*$rcpVersion*" } | Sort-Object Name
    $sums = @()
    $fwList = @()
    foreach ($f in $files) {
        $h = (Get-FileHash $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        $sums += "$h  $($f.Name)"
        $fwList += [ordered]@{ file = $f.Name; bytes = $f.Length; sha256 = $h }
    }
    [System.IO.File]::WriteAllText((Join-Path $outDir 'SHA256SUMS.txt'), ($sums -join "`n") + "`n", (New-Object System.Text.UTF8Encoding($false)))
    $gitCommit = (& git -C $root rev-parse --short HEAD).Trim()
    $manifest = [ordered]@{
        version = $rcpVersion
        board = $Board
        build = [int]([regex]::Match($vh, 'RCP_OTA_BUILD\s+(\d+)').Groups[1].Value)
        target = $idfTarget
        chip_id = $p.chip
        flash_size = $flashSize
        git_commit = $gitCommit
        hardware_tests = 'NOT RUN'
        firmware = $fwList
    }
    $mJson = ($manifest | ConvertTo-Json -Depth 4) -replace "`r`n", "`n"
    [System.IO.File]::WriteAllText((Join-Path $outDir 'manifest.json'), $mJson + "`n", (New-Object System.Text.UTF8Encoding($false)))
} finally {
    Pop-Location
}
