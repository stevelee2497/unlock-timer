# Registers a per-user scheduled task that records the time of every workstation unlock.
# No admin rights needed. Usage: powershell -ExecutionPolicy Bypass -File install-unlock-task.ps1 [-Uninstall]
param([switch]$Uninstall)

$taskName = 'UnlockTimerRecorder'
$dir = Join-Path $env:LOCALAPPDATA 'unlock-timer'
$file = Join-Path $dir 'last-unlock.txt'

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed task '$taskName'."
  return
}

New-Item -ItemType Directory -Force -Path $dir | Out-Null
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

$cmd = "Set-Content -Path '$file' -Value ([DateTime]::UtcNow.ToString('o'))"
$action = New-ScheduledTaskAction -Execute 'conhost.exe' `
  -Argument "--headless powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command `"$cmd`""

# StateChange 8 = SessionUnlock, 1 = ConsoleConnect (also covers logon via fast user switching)
$class = Get-CimClass -ClassName MSFT_TaskSessionStateChangeTrigger -Namespace Root/Microsoft/Windows/TaskScheduler
$triggers = foreach ($state in 8, 1) {
  $t = New-CimInstance -CimClass $class -ClientOnly
  $t.StateChange = $state
  $t.UserId = $user
  $t.Enabled = $true
  $t
}
$triggers += New-ScheduledTaskTrigger -AtLogOn -User $user

$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $triggers `
  -Settings $settings -Principal $principal -Force | Out-Null

# Seed the file so the extension has a value right away
Set-Content -Path $file -Value ([DateTime]::UtcNow.ToString('o'))
Write-Host "Installed task '$taskName' for $user. Timestamp file: $file"
