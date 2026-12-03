<#
.SYNOPSIS
  Installs Charu HCM ZKTeco Dual-Relay Bridge as a persistent Windows background task
  on Factory PC (192.168.3.53).
  - Opens Windows Firewall TCP port 8580 for LAN ZKTeco terminals (.203, .205, .207)
  - Registers a Scheduled Task ("CharuZktecoBridge") that runs at system startup
    under SYSTEM/Highest privileges, auto-restarts on failure, and logs to bridge.log.
#>

$ErrorActionPreference = "Stop"

$BridgeDir = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $BridgeDir "zkteco-charu-bridge.mjs"))) {
  $BridgeDir = $PSScriptRoot
}
$BridgeScript = Join-Path $BridgeDir "zkteco-charu-bridge.mjs"
if (-not (Test-Path $BridgeScript)) {
  Write-Error "zkteco-charu-bridge.mjs not found in $BridgeDir"
  exit 1
}

$NodePath = (Get-Command node -ErrorAction Stop).Source
$LogFile = Join-Path $BridgeDir "bridge.log"
$TaskName = "CharuZktecoBridge"

Write-Host "1. Ensuring Windows Firewall allows TCP 8580..." -ForegroundColor Cyan
$fwName = "Charu ZKTeco ADMS Bridge (TCP 8580)"
if (-not (Get-NetFirewallRule -DisplayName $fwName -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $fwName -Direction Inbound -Protocol TCP -LocalPort 8580 -Action Allow | Out-Null
}

Write-Host "2. Registering persistent Scheduled Task '$TaskName'..." -ForegroundColor Cyan
$Action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$NodePath`" `"$BridgeScript`" >> `"$LogFile`" 2>&1" -WorkingDirectory $BridgeDir
$Trigger = New-ScheduledTaskTrigger -AtStartup
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Days 0)
$Principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Principal $Principal -Force | Out-Null

Write-Host "3. Starting '$TaskName' now..." -ForegroundColor Cyan
Start-ScheduledTask -TaskName $TaskName

Start-Sleep -Seconds 2
Get-ScheduledTask -TaskName $TaskName | Select-Object TaskName, State
Write-Host "Done! Logs are written to: $LogFile" -ForegroundColor Green
