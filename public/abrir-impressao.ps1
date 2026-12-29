param([switch]$Configurar)
# Execute no computador conectado à impressora de etiquetas.
# Na primeira execução, use -Configurar, selecione a impressora, mídia 100 x 25 mm,
# escala 100%, sem margens/cabeçalhos. Feche essa janela e execute sem -Configurar.
$printerChrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $printerChrome) { throw 'Instale o Google Chrome neste computador.' }
$printerProfile = Join-Path $env:LOCALAPPDATA 'ConferenciaImpressao'
$printerArguments = @("--user-data-dir=`"$printerProfile`"", '--new-window')
$printerPreferences = Join-Path $printerProfile 'Default\Preferences'
$printerReady = $false
if (Test-Path -LiteralPath $printerPreferences) {
  try {
    $printerSettings = Get-Content -LiteralPath $printerPreferences -Raw | ConvertFrom-Json
    $printerSticky = $printerSettings.printing.print_preview_sticky_settings.appState | ConvertFrom-Json
    $printerDestination = $printerSticky.recentDestinations | Select-Object -First 1
    $printerReady = $printerDestination -and $printerDestination.id -and $printerDestination.id -notin @('Save as PDF','Microsoft Print to PDF')
  } catch { $printerReady = $false }
}
if (-not $Configurar -and $printerReady) { $printerArguments += '--kiosk-printing' }
else { Write-Host 'Escolha a impressora e imprima a primeira etiqueta. Depois feche esta janela e execute este iniciador novamente para impressão silenciosa.' }
$printerArguments += 'https://conferencia-jade.vercel.app'
Start-Process -FilePath $printerChrome -ArgumentList $printerArguments -WindowStyle Normal
