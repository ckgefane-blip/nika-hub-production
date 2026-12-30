param([string]$Version,[int]$Initial)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$f=[Windows.Forms.Form]::new()
$f.Text="NIKA Hub Setup"
$f.StartPosition='CenterScreen'
$f.FormBorderStyle='FixedDialog'
$f.MaximizeBox=$false
$f.MinimizeBox=$false
$f.BackColor='White'
$f.Font=[Drawing.Font]::new('Segoe UI',11)
$f.ClientSize=[Drawing.Size]::new(620,364)
$f.Icon=[Drawing.Icon]::new((Join-Path $PSScriptRoot 'hub.ico'))
function Add-Widget($kind,$text,$x,$y,$w,$h,$bg,$fg,$size=11){
 $c=New-Object "System.Windows.Forms.$kind"
 $c.SetBounds($x,$y,$w,$h)
 $c.Text=$text
 $c.BackColor=[Drawing.ColorTranslator]::FromHtml($bg)
 $c.ForeColor=[Drawing.ColorTranslator]::FromHtml($fg)
 $c.Font=[Drawing.Font]::new('Segoe UI',$size)
 $f.Controls.Add($c)
 return $c
}
$navy='#0B1F33'
$muted='#465D72'
$bar=Add-Widget Label '' 0 0 620 70 $navy White
$logo=Add-Widget PictureBox '' 26 13 44 44 $navy White
$logo.Image=$f.Icon.ToBitmap()
$logo.SizeMode='Zoom'
$logo.BringToFront()
$title=Add-Widget Label 'NIKA Hub Setup' 82 18 300 38 $navy White 16
$title.BringToFront()
$v=Add-Widget Label $Version 425 23 165 30 $navy White
$v.TextAlign='TopRight'
$v.BringToFront()
$heading=Add-Widget Label 'Choose your language' 30 91 555 46 White $navy 20
$hint=Add-Widget Label 'Select the language to use during installation.' 32 142 558 32 White $muted
$label=Add-Widget Label 'Installer language' 32 186 555 28 White $navy
$list=Add-Widget ComboBox '' 34 218 550 38 White $navy 13
$list.DropDownStyle='DropDownList'
$list.AccessibleName=$label.Text
$list.Items.AddRange([object[]]@('English','Русский','Español','Français','Deutsch','Português (Brasil)','العربية','简体中文','हिन्दी','Yorùbá'))
$ids=@(1033,1049,3082,1036,1031,1046,1025,2052,1081,1130)
$list.SelectedIndex=[Math]::Max(0,[array]::IndexOf($ids,$Initial))
$footer=Add-Widget Label '' 0 282 620 82 '#F2F6F9' $navy
$cancel=Add-Widget Button 'Cancel' 304 300 118 44 White $navy
$next=Add-Widget Button 'Continue  →' 436 300 148 44 '#17C3AE' $navy
foreach($b in @($cancel,$next)){
 $b.FlatStyle='Flat'
 $b.FlatAppearance.BorderSize=0
 $b.BringToFront()
}
$cancel.DialogResult='Cancel'
$next.DialogResult='OK'
$f.AcceptButton=$next
$f.CancelButton=$cancel
if($f.ShowDialog() -ne 'OK'){exit 99}
exit ($list.SelectedIndex+10)
