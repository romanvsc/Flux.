$root = Split-Path $PSScriptRoot
$file = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Flux.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($file)
$shortcut.TargetPath = "$PSHOME\powershell.exe"
$shortcut.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'launch.ps1') + '"'
$shortcut.WorkingDirectory = $root
$shortcut.Description = 'Flux. - Descarga y conversion de video y audio'
$shortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,116"
$shortcut.Save()
