param(
 [Parameter(Mandatory=$true)][ValidateSet('background','recents','reboot','doze')][string]$Scenario,
 [string]$Serial='emulator-5560',
 [string]$Apk='',
 [switch]$Install,
 [switch]$AutoTap,
 [ValidateRange(1,20)][int]$Count=10,
 [ValidateRange(60,3600)][int]$FirstSeconds=120,
 [ValidateRange(20,600)][int]$GapSeconds=60,
 [string]$EvidenceDirectory='docs/design/evidencias/2026-11-22/spike-notificacao-android'
)
# Spike REQ-HAB-008b (Q246/Q247): one scenario x Count "Marcar como feito" actions on dev.ritmo.notificationspike.
# Never force-stops the app (Q246 leaves "forçar parada" out: it cancels alarms by design). Restores Doze/battery state in finally.
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$package='dev.ritmo.notificationspike'
if(-not $env:ANDROID_HOME) {throw 'Configure ANDROID_HOME.'}
$adb=Join-Path $env:ANDROID_HOME 'platform-tools/adb.exe'
if(-not (Test-Path -LiteralPath $adb)) {$adb=Join-Path $env:ANDROID_HOME 'platform-tools/adb'}
if(-not $Apk) {$Apk=Join-Path $root 'app/android/app/build/outputs/apk/release/app-release.apk'}
$evidence=[IO.Path]::GetFullPath((Join-Path $root $EvidenceDirectory))
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
function Adb([string[]]$Arguments) {$output=& $adb -s $Serial @Arguments;if($LASTEXITCODE -ne 0) {throw ('adb falhou: '+($Arguments -join ' '))};return $output}
function SpikeLines() {Adb @('logcat','-d','-s','ReactNativeJS:I') | Where-Object {$_ -match 'RITMO_SPIKE:'} | ForEach-Object {($_ -split 'RITMO_SPIKE:',2)[1] | ConvertFrom-Json}}
function Unlock() {Adb @('shell','input','keyevent','KEYCODE_WAKEUP') | Out-Null;Adb @('shell','wm','dismiss-keyguard') | Out-Null}
function WaitBoot() {
 Adb @('wait-for-device') | Out-Null
 $deadline=(Get-Date).AddMinutes(5)
 do {Start-Sleep -Seconds 3;$boot=(& $adb -s $Serial shell getprop sys.boot_completed 2>$null)} while("$boot".Trim() -ne '1' -and (Get-Date) -lt $deadline)
 if("$boot".Trim() -ne '1') {throw 'Aparelho não terminou o boot no prazo.'}
 Start-Sleep -Seconds 10;Unlock
}
function Tap() {
 # Emulator only: open the shade and press one visible "Marcar como feito" action.
 Unlock;Adb @('shell','cmd','statusbar','expand-notifications') | Out-Null;Start-Sleep -Seconds 2
 Adb @('shell','uiautomator','dump','/sdcard/ritmo-spike.xml') | Out-Null
 [xml]$dump=(Adb @('exec-out','cat','/sdcard/ritmo-spike.xml')) -join ''
 $node=$dump.SelectNodes('//node') | Where-Object {$_.text -match '^Marcar como feito$' -or $_.'content-desc' -match '^Marcar como feito$'} | Select-Object -First 1
 if($node -and $node.bounds -match '^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$') {
  $x=[int](([int]$Matches[1]+[int]$Matches[3])/2);$y=[int](([int]$Matches[2]+[int]$Matches[4])/2)
  Adb @('shell','input','tap',"$x","$y") | Out-Null;Start-Sleep -Seconds 3
 }
 Adb @('shell','cmd','statusbar','collapse') | Out-Null
 return [bool]$node
}
$dozeTouched=$false
try {
 $devices=& $adb devices
 if(-not ($devices -match ('^'+[regex]::Escape($Serial)+'\s+device'))) {throw ('Aparelho '+$Serial+' não conectado.')}
 $emulator=("$(& $adb -s $Serial shell getprop ro.kernel.qemu)".Trim() -eq '1')
 if($AutoTap -and -not $emulator) {throw '-AutoTap só no emulador; no aparelho físico os toques são manuais.'}
 if($Install) {
  $aapt=Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') -Directory | Sort-Object Name -Descending | ForEach-Object {Join-Path $_.FullName 'aapt2.exe'} | Where-Object {Test-Path -LiteralPath $_} | Select-Object -First 1
  if($aapt) {$badging=& $aapt dump badging $Apk;if(-not ($badging -match "package: name='dev[.]ritmo[.]notificationspike'")) {throw 'APK não é a variante dev.ritmo.notificationspike.'}}
  Adb @('install','-r',$Apk) | Out-Null
  Adb @('shell','pm','grant',$package,'android.permission.POST_NOTIFICATIONS') | Out-Null
 }
 $model="$(Adb @('shell','getprop','ro.product.model'))".Trim();$release="$(Adb @('shell','getprop','ro.build.version.release'))".Trim()
 Unlock;Adb @('logcat','-c') | Out-Null
 Adb @('shell','am','start','-W','-a','android.intent.action.VIEW','-d',"ritmo://notification-spike/schedule?scenario=$Scenario&count=$Count&firstSeconds=$FirstSeconds&gapSeconds=$GapSeconds",$package) | Out-Null
 $deadline=(Get-Date).AddSeconds(60)
 do {Start-Sleep -Seconds 2;$scheduled=SpikeLines | Where-Object {$_.kind -in @('scheduled','failed')} | Select-Object -First 1} while(-not $scheduled -and (Get-Date) -lt $deadline)
 if(-not $scheduled -or $scheduled.kind -ne 'scheduled') {throw ('Agendamento falhou: '+($scheduled | ConvertTo-Json -Compress))}
 $run=$scheduled.run;Write-Host ('Agendado run '+$run+': '+$Count+' lembretes de '+$scheduled.first+' a '+$scheduled.last)
 Adb @('shell','input','keyevent','KEYCODE_HOME') | Out-Null;Start-Sleep -Seconds 2
 switch($Scenario) {
  'recents' {
   Adb @('shell','input','keyevent','KEYCODE_APP_SWITCH') | Out-Null;Start-Sleep -Seconds 2
   $size="$(Adb @('shell','wm','size'))" -replace '.*?(\d+)x(\d+).*','$1 $2';$w,$h=$size -split ' '
   Adb @('shell','input','swipe',"$([int]$w/2)","$([int]$h/2)","$([int]$w/2)",'50','300') | Out-Null;Start-Sleep -Seconds 2
   Adb @('shell','input','keyevent','KEYCODE_HOME') | Out-Null;Start-Sleep -Seconds 3
   $alive=& $adb -s $Serial shell pidof $package
   if($alive) {Write-Warning 'Processo ainda vivo após remover dos recentes; remova o cartão manualmente.'}
  }
  'reboot' {Adb @('reboot') | Out-Null;WaitBoot}
  'doze' {
   $dozeTouched=$true
   Adb @('shell','dumpsys','battery','unplug') | Out-Null
   Adb @('shell','settings','put','global','low_power','1') | Out-Null
   Adb @('shell','input','keyevent','KEYCODE_SLEEP') | Out-Null
   Adb @('shell','dumpsys','deviceidle','force-idle') | Out-Null
  }
 }
 # Wait for every response, until the last reminder plus a 15 min tolerance for inexact alarms (Q114/Q247).
 $end=(Get-Date).AddSeconds($FirstSeconds+($Count-1)*$GapSeconds+900)
 if(-not $AutoTap) {Write-Host ('Toque "Marcar como feito" em cada lembrete quando chegar, sem abrir o app. Prazo: '+$end)}
 do {
  Start-Sleep -Seconds 15
  if($AutoTap) {
   if((Tap) -and $Scenario -eq 'doze') {Adb @('shell','input','keyevent','KEYCODE_SLEEP') | Out-Null;Adb @('shell','dumpsys','deviceidle','force-idle') | Out-Null}
  }
  $answered=@(SpikeLines | Where-Object {$_.kind -eq 'response'}).Count
 } while($answered -lt $Count -and (Get-Date) -lt $end)
 if($dozeTouched) {Adb @('shell','dumpsys','deviceidle','unforce') | Out-Null;Adb @('shell','dumpsys','battery','reset') | Out-Null;Adb @('shell','settings','put','global','low_power','0') | Out-Null;$dozeTouched=$false}
 # The report opens the app (foreground) only after the scenario: it reads the account store and the spike measurements.
 Unlock
 Adb @('shell','am','start','-W','-a','android.intent.action.VIEW','-d',"ritmo://notification-spike/report?run=$run",$package) | Out-Null
 $deadline=(Get-Date).AddSeconds(60)
 do {Start-Sleep -Seconds 2;$report=SpikeLines | Where-Object {$_.kind -eq 'report' -and $_.run -eq $run} | Select-Object -First 1} while(-not $report -and (Get-Date) -lt $deadline)
 if(-not $report) {throw 'Relatório não recebido.'}
 $result=[ordered]@{scenario=$Scenario;serial=$Serial;model=$model;android=$release;emulator=$emulator;autoTap=[bool]$AutoTap;report=$report}
 $file=Join-Path $evidence ("$Scenario-$run.json")
 $result | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $file -Encoding utf8
 Adb @('logcat','-d','-s','ReactNativeJS:*','ExpoNotifications:*') | Set-Content -LiteralPath (Join-Path $evidence ("$Scenario-$run.logcat.txt")) -Encoding utf8
 Write-Host ('Resultado: '+$report.recorded+'/'+$report.scheduled+' registrados, '+$report.duplicates+' duplicatas, atraso mediana '+$report.delaySeconds.median+' s, p95 '+$report.delaySeconds.p95+' s. Arquivo: '+$file)
} finally {
 if($dozeTouched) {& $adb -s $Serial shell dumpsys deviceidle unforce | Out-Null;& $adb -s $Serial shell dumpsys battery reset | Out-Null;& $adb -s $Serial shell settings put global low_power 0 | Out-Null}
}
