# Tries the installer on a Windows of GitHub: install, open, update while the app
# is open, remove. It removes WebAppDesk: do not run it where the app is in use.
$ErrorActionPreference = 'Stop'
$setup = (Get-Item release/*-setup.exe).FullName
$folder = "$env:LOCALAPPDATA\Programs\WebAppDesk"
$program = "$folder\WebAppDesk.exe"
$shortcut = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\WebAppDesk.lnk"
$entry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\WebAppDesk'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version

function Assert($condition, $what) { if (-not $condition) { throw "Failed: $what" }; Write-Host "ok: $what" }
function Install { $run = Start-Process $setup /S -Wait -PassThru; Assert ($run.ExitCode -eq 0) 'the installer ends well' }

Install
Assert (Test-Path $program) 'the program is there'
Assert (Test-Path $shortcut) 'the shortcut is there'
Assert ((Get-ItemProperty $entry).DisplayVersion -eq $version) 'the version is written'

node scripts/smoke.mjs $program
Assert ($LASTEXITCODE -eq 0) 'the installed app opens and quits'

# An update finds the app open, with the usual data folder.
$app = Start-Process $program -PassThru
Start-Sleep 8
Assert (-not $app.HasExited) 'the app is open'
# The app has written its identity, which notifications need.
$bytes = [Text.Encoding]::Unicode.GetString([IO.File]::ReadAllBytes($shortcut))
$shifted = [Text.Encoding]::Unicode.GetString(([IO.File]::ReadAllBytes($shortcut) | Select-Object -Skip 1))
Assert (($bytes + $shifted).Contains('it.shuyi.webappdesk')) 'the shortcut has the identity of the app'
Install
Assert $app.HasExited 'the update closed the app'
Assert (Test-Path $program) 'the program is there after the update'
Assert (-not (Test-Path "$folder.old")) 'nothing of the old version is left'

Start-Process "$folder\Uninstall.exe" /S -Wait
# The uninstaller goes on from a copy of itself.
for ($i = 0; $i -lt 60 -and (Test-Path $entry); $i++) { Start-Sleep 1 }
Assert (-not (Test-Path $entry)) 'the entry is removed'
Assert (-not (Test-Path $folder)) 'the folder is removed'
Assert (-not (Test-Path $shortcut)) 'the shortcut is removed'
Assert (Test-Path "$env:APPDATA\WebAppDesk") 'the data of the user stays'
