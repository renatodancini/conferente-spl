param([switch]$ValidateOnly)
$ErrorActionPreference='Stop'
$files=@('agent.mjs','print.ps1','massey-logo.png')
foreach($file in $files){
  if(!(Test-Path -LiteralPath (Join-Path $PSScriptRoot $file))){throw 'Use Extrair tudo no ZIP e execute Instalar.cmd na pasta extraida.'}
}
$nodeCommand=Get-Command node.exe -ErrorAction SilentlyContinue
if(-not $nodeCommand -or [int](& node.exe -p 'process.versions.node.split(String.fromCharCode(46))[0]') -lt 24){throw 'Instale o Node.js 24 pelo site https://nodejs.org e execute este instalador novamente.'}
& $nodeCommand.Source --check (Join-Path $PSScriptRoot 'agent.mjs')
if($LASTEXITCODE -ne 0){throw 'Falha ao validar o conector.'}
if($ValidateOnly){Write-Host 'Pacote validado.';exit 0}
$connectorFolder=Join-Path $env:LOCALAPPDATA 'ConferenciaPrint'
New-Item -ItemType Directory -Path $connectorFolder -Force | Out-Null
$installedAgent=Join-Path $connectorFolder 'agent.mjs'
$running=Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -and $_.CommandLine.Contains($installedAgent) }
if($running){
  throw 'Conector em uso. Aguarde o fim das impressoes e feche a versao anterior do conector antes de atualizar.'
}
foreach($file in $files){
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $connectorFolder -Force
}
$launcher=Join-Path $connectorFolder 'iniciar.ps1'
$nodeExe=$nodeCommand.Source.Replace("'","''")
$agentFile=(Join-Path $connectorFolder 'agent.mjs').Replace("'","''")
Set-Content -LiteralPath $launcher -Encoding UTF8 -Value "Start-Process -FilePath '$nodeExe' -ArgumentList @('`"$agentFile`"') -WindowStyle Hidden"
$shell=New-Object -ComObject WScript.Shell
$shortcut=$shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'Conferencia Impressao.lnk'))
$shortcut.TargetPath='powershell.exe';$shortcut.Arguments="-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$launcher`"";$shortcut.WindowStyle=7;$shortcut.Save()
& $launcher
for($i=0;$i -lt 12;$i++){
  Start-Sleep -Milliseconds 500
  try{
    $result=Invoke-RestMethod -Uri 'http://127.0.0.1:18191/health' -Headers @{Origin='https://conferencia-jade.vercel.app'} -TimeoutSec 2
    if($result.version -eq 5){Write-Host 'Conector ativo. Volte ao Conferente e clique em Buscar impressoras neste PC.';exit 0}
  }catch{}
}
throw 'Conector sem resposta. Solicite a TI a verificacao da porta local 18191.'

