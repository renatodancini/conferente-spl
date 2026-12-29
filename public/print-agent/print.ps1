param([Parameter(Mandatory=$true)][string]$JobPath,[string]$PreviewPath)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$printJob=Get-Content -LiteralPath $JobPath -Raw -Encoding UTF8 | ConvertFrom-Json
$document=New-Object System.Drawing.Printing.PrintDocument
$document.PrinterSettings.PrinterName=$printJob.printer
if(-not $document.PrinterSettings.IsValid){throw 'Impressora indisponível.'}
$document.DocumentName='Conferencia - Etiquetas'
$document.PrintController=New-Object System.Drawing.Printing.StandardPrintController
$first=$printJob.labels[0].layout
$paperW=100;$paperH=25
if($first.massey){
  $paperW=[double]$first.widthMm;$paperH=[double]$first.heightMm
  if($first.mag){
    if($paperW -ne 50 -or $paperH -ne 30){throw 'Tamanho MAG invalido.'}
  }elseif($paperW -lt 80 -or $paperW -gt 120 -or $paperH -lt 25 -or $paperH -gt 70){throw 'Tamanho de etiqueta invalido.'}
}
$document.DefaultPageSettings.PaperSize=New-Object System.Drawing.Printing.PaperSize('Etiqueta',[int][math]::Round($paperW/0.254),[int][math]::Round($paperH/0.254))
$document.DefaultPageSettings.Margins=New-Object System.Drawing.Printing.Margins(0,0,0,0)
$document.DefaultPageSettings.Landscape=$false
$script:printPageIndex=0
function Draw-CenteredText($graphics,$text,$x,$y,$width,$height,$size,$bold) {
  $style=if($bold){[System.Drawing.FontStyle]::Bold}else{[System.Drawing.FontStyle]::Regular}
  $font=New-Object System.Drawing.Font('Arial',[single]$size,$style)
  while($font.Size -gt 5 -and $graphics.MeasureString($text,$font).Width -gt $width){$nextSize=$font.Size-0.5;$font.Dispose();$font=New-Object System.Drawing.Font('Arial',[single]$nextSize,$style)}
  $format=New-Object System.Drawing.StringFormat
  $format.Alignment=[System.Drawing.StringAlignment]::Center
  $format.LineAlignment=[System.Drawing.StringAlignment]::Center
  $format.FormatFlags=[System.Drawing.StringFormatFlags]::NoWrap
  $format.Trimming=[System.Drawing.StringTrimming]::EllipsisCharacter
  $rectangle=New-Object System.Drawing.RectangleF([single]$x,[single]$y,[single]$width,[single]$height)
  $graphics.DrawString([string]$text,$font,[System.Drawing.Brushes]::Black,$rectangle,$format)
  $font.Dispose();$format.Dispose()
}
function Draw-MasseyLabel($g,$m){
  $sx=$paperW/1600;$sy=$paperH/400
  $g.FillRectangle([Drawing.Brushes]::White,0.0,0.0,[single]$paperW,[single]$paperH)
  $barWidth=1106;$barCenter=954;$barTop=101;$barHeight=129
  if($m.mag){
    $sx=$paperW/800;$sy=$paperH/480
    $barWidth=640;$barCenter=400;$barTop=184;$barHeight=123
  }else{
  $pen=[Drawing.Pen]::new([Drawing.Color]::Black,[single]0.22)
  $g.DrawLine($pen,[single](23*$sx),[single](346*$sy),[single](1577*$sx),[single](346*$sy))
  $g.DrawLine($pen,[single](326*$sx),[single](16*$sy),[single](326*$sx),[single](346*$sy))
  $g.DrawLine($pen,[single](24*$sx),[single](269*$sy),[single](306*$sx),[single](269*$sy))
  $pen.Dispose()
  }
  if(-not $m.mag -or -not $m.preprinted){
  if(-not $script:mfMask){
  $logo=[Drawing.Bitmap]::FromFile((Join-Path $PSScriptRoot 'massey-logo.png'))
  try{
    $mask=[Drawing.Bitmap]::new($logo.Width,$logo.Height)
    for($x=0;$x -lt $logo.Width;$x++){for($y=0;$y -lt $logo.Height;$y++){
      $pixel=$logo.GetPixel($x,$y)
      if($pixel.A -gt 100 -and $pixel.GetBrightness() -lt 0.9){$mask.SetPixel($x,$y,[Drawing.Color]::Black)}
    }}
    $script:mfMask=$mask
  }finally{$logo.Dispose()}
  }
  if($m.mag){
    $g.DrawImage($script:mfMask,[single](28*$sx),[single](16*$sy),[single](183*$sx),[single](96*$sy))
  }else{
  $g.DrawImage($script:mfMask,[single](28*$sx),[single](12*$sy),[single](276*$sx),[single](145*$sy))
  }
  }
  foreach($t in $m.text){
    $fontSize=[math]::Max(3,[math]::Min(22,$t.size*$sy*72/25.4))
    Draw-CenteredText $g $t.value (($t.x-$t.limit/2)*$sx) (($t.y-$t.size*1.09)*$sy) ($t.limit*$sx) ($t.size*1.45*$sy) $fontSize $t.bold
  }
  $dot=25.4/$g.DpiX
  $module=[math]::Floor($barWidth*$sx/($dot*$m.modules))
  if($module -lt 1){throw 'Resolucao insuficiente.'}
  $start=[math]::Round($barCenter*$sx/$dot-$module*$m.modules/2)
  for($i=0;$i -lt $m.bars.Length;$i++){
    $dots=[int]::Parse($m.bars.Substring($i,1))*$module
    if($i%2 -eq 0){$g.FillRectangle([Drawing.Brushes]::Black,[single]($start*$dot),[single]($barTop*$sy),[single]($dots*$dot),[single]($barHeight*$sy))}
    $start+=$dots
  }
}
$document.add_PrintPage({
  param($sender,$event)
  $label=$printJob.labels[$script:printPageIndex]
  $g=$event.Graphics;$g.PageUnit=[System.Drawing.GraphicsUnit]::Millimeter
  if(-not $PreviewPath){$g.TranslateTransform(-$event.PageSettings.HardMarginX*0.254,-$event.PageSettings.HardMarginY*0.254)}
  if($label.layout.massey){Draw-MasseyLabel $g $label.layout}else{
  $g.FillRectangle([System.Drawing.Brushes]::White,[single]0,[single]0,[single]100,[single]25)
  $pen=New-Object System.Drawing.Pen([System.Drawing.Color]::Black,[single]0.25)
  $g.DrawRectangle($pen,[single]0.5,[single]0.5,[single]99,[single]24)
  $g.FillRectangle([System.Drawing.Brushes]::Black,[single]1.5,[single]1.5,[single]19,[single]22)
  $whitePen=New-Object System.Drawing.Pen([System.Drawing.Color]::White,[single]0.3)
  $g.DrawEllipse($whitePen,[single]5,[single]3,[single]12,[single]12)
  $star=[System.Drawing.PointF[]]@([System.Drawing.PointF]::new(11,3),[System.Drawing.PointF]::new(11.65,8.6),[System.Drawing.PointF]::new(16.2,12),[System.Drawing.PointF]::new(11,9.7),[System.Drawing.PointF]::new(5.8,12),[System.Drawing.PointF]::new(10.35,8.6))
  $g.FillPolygon([System.Drawing.Brushes]::White,$star)
  $brandFont=New-Object System.Drawing.Font('Times New Roman',7)
  $g.DrawString('Mercedes-Benz',$brandFont,[System.Drawing.Brushes]::White,[single]2.6,[single]17.5)
  $m=$label.layout
  if(-not $m -or $m.bars -notmatch '^[1-4]{13,200}$' -or $m.modules -lt 35 -or $m.modules -gt 350){throw 'Atualize o Conferente antes de imprimir.'}
  # Alinhar barras a pontos inteiros da impressora, sem suavização.
  $dot=25.4/$g.DpiX
  $module=[Math]::Floor(66.75/($dot*$m.modules))
  if($module -lt 1){throw 'Resolucao insuficiente para este codigo.'}
  $start=[Math]::Round(59.875/$dot-$module*$m.modules/2)
  $g.SmoothingMode=[System.Drawing.Drawing2D.SmoothingMode]::None
  for($i=0;$i -lt $m.bars.Length;$i++){
    $dots=[int]::Parse($m.bars.Substring($i,1))*$module
    if($i%2 -eq 0){
      $g.FillRectangle([System.Drawing.Brushes]::Black,[single]($start*$dot),[single](($m.barY-5)/16),[single]($dots*$dot),[single]8.5625)
    }
    $start+=$dots
  }
  $pt=72/25.4/16
  Draw-CenteredText $g $label.code 23.5 0.6 72.75 ($m.barY/16-1.1) ($m.codeSize*$pt) $true
  if($m.lines.Count -eq 2){
    Draw-CenteredText $g $m.lines[0] 23.5 15.55 72.75 2.55 ($m.size*$pt) $true
    Draw-CenteredText $g $m.lines[1] 23.5 17.85 72.75 2.55 ($m.size*$pt) $true
  }else{
    Draw-CenteredText $g $m.lines[0] 23.5 16.9 72.75 3.35 ($m.size*$pt) $true
  }
  Draw-CenteredText $g $label.location 23.5 20.1 72.75 3.95 ($m.locationSize*$pt) $true
  $pen.Dispose();$whitePen.Dispose();$brandFont.Dispose()
  }
  $script:printPageIndex++;$event.HasMorePages=$script:printPageIndex -lt $printJob.labels.Count
})
try{
  if($PreviewPath){
    $bitmap=New-Object System.Drawing.Bitmap([int]($paperW*300/25.4),[int]($paperH*300/25.4))
    $bitmap.SetResolution(300,300)
    $graphics=[System.Drawing.Graphics]::FromImage($bitmap)
    $bounds=New-Object System.Drawing.Rectangle(0,0,$document.DefaultPageSettings.PaperSize.Width,$document.DefaultPageSettings.PaperSize.Height)
    $eventArgs=New-Object System.Drawing.Printing.PrintPageEventArgs($graphics,$bounds,$bounds,$document.DefaultPageSettings)
    $method=$document.GetType().GetMethod('OnPrintPage',[System.Reflection.BindingFlags]'NonPublic,Instance')
    $arguments=New-Object 'object[]' 1
    $arguments[0]=$eventArgs.PSObject.BaseObject
    $method.Invoke($document.PSObject.BaseObject,$arguments) | Out-Null
    $bitmap.Save($PreviewPath,[System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose();$bitmap.Dispose()
  }else{$document.Print()}
}finally{if($script:mfMask){$script:mfMask.Dispose()};$document.Dispose()}



