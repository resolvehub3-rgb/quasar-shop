# Convert logo PNG to ESC/POS raster bitmap format
# Output: logo.bin — raw raster data the bridge can send to the printer
# Usage: powershell -ExecutionPolicy Bypass -File scripts\convert-logo.ps1 [input.png] [output.bin] [widthPx]

param(
    [string]$InputPath = "..\..\public\branding\qusar-ventures-logo.png",
    [string]$OutputPath = "logo.bin",
    [int]$TargetWidth = 384  # 48 chars * 8 dots = 384 dots (80mm at 203 DPI)
)

Add-Type -AssemblyName System.Drawing

if (-not (Test-Path $InputPath)) {
    Write-Error "Input file not found: $InputPath"
    exit 1
}

$img = [System.Drawing.Image]::FromFile((Resolve-Path $InputPath))

# Calculate target height maintaining aspect ratio
$aspect = $img.Height / $img.Width
$targetHeight = [int]($TargetWidth * $aspect)

# Ensure even height (some printers require it)
if ($targetHeight % 2 -ne 0) { $targetHeight++ }

Write-Host "Input: $($img.Width)x$($img.Height) -> Output: ${TargetWidth}x${targetHeight}"

# Create monochrome bitmap
$bmp = New-Object System.Drawing.Bitmap($TargetWidth, $targetHeight)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.DrawImage($img, 0, 0, $TargetWidth, $targetHeight)
$g.Dispose()

# Convert to 1-bit raster data (ESC/POS GS v 0 format)
# Each byte = 8 horizontal pixels, MSB first, 1 = black, 0 = white
$bytesPerLine = [Math]::Ceiling($TargetWidth / 8)
$rasterData = New-Object byte[] ($bytesPerLine * $targetHeight)

$lockRect = New-Object System.Drawing.Rectangle(0, 0, $TargetWidth, $targetHeight)
$bmpData = $bmp.LockBits($lockRect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$stride = $bmpData.Stride
$pixels = New-Object byte[] ($stride * $targetHeight)
[System.Runtime.InteropServices.Marshal]::Copy($bmpData.Scan0, $pixels, 0, $pixels.Length)
$bmp.UnlockBits($bmpData)

$threshold = 128  # brightness threshold for black/white

for ($y = 0; $y -lt $targetHeight; $y++) {
    for ($x = 0; $x -lt $TargetWidth; $x++) {
        $offset = $y * $stride + $x * 4
        $b = $pixels[$offset]
        $g2 = $pixels[$offset + 1]
        $r = $pixels[$offset + 2]
        $a = $pixels[$offset + 3]
        
        # Calculate brightness
        $brightness = ($r * 0.299 + $g2 * 0.587 + $b * 0.114)
        
        # Transparent or bright = white (0), dark = black (1)
        $isBlack = ($a -gt 128) -and ($brightness -lt $threshold)
        
        if ($isBlack) {
            $byteIndex = $y * $bytesPerLine + [Math]::Floor($x / 8)
            $bitIndex = 7 - ($x % 8)
            $rasterData[$byteIndex] = $rasterData[$byteIndex] -bor (1 -shl $bitIndex)
        }
    }
}

# Build ESC/POS command: GS v 0 m xL xH yL yH data
# m = 0 (normal), xL/xH = width in bytes, yL/yH = height in dots
$xL = $bytesPerLine -band 0xFF
$xH = [Math]::Floor($bytesPerLine / 256)
$yL = $targetHeight -band 0xFF
$yH = [Math]::Floor($targetHeight / 256)

$escposHeader = [byte[]](0x1d, 0x76, 0x30, 0x00, $xL, $xH, $yL, $yH)
$fullData = $escposHeader + $rasterData

# Also save metadata (width, height) as a JSON file for the bridge
$meta = @{
    width = $TargetWidth
    height = $targetHeight
    bytesPerLine = $bytesPerLine
} | ConvertTo-Json

[System.IO.File]::WriteAllBytes($OutputPath, $fullData)
[System.IO.File]::WriteAllText("$OutputPath.meta.json", $meta)

$img.Dispose()
$bmp.Dispose()

Write-Host "Done! Wrote $($fullData.Length) bytes to $OutputPath"
Write-Host "Metadata: $OutputPath.meta.json"
