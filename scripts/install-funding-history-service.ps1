param([string]$NodePath)
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
if(-not $NodePath){$NodePath=(Get-Command node -ErrorAction Stop).Source}
$taskNode=[IO.Path]::GetFullPath($NodePath)
$taskHash=[Security.Cryptography.SHA256]::Create()
$taskKey=([BitConverter]::ToString($taskHash.ComputeHash([Text.Encoding]::UTF8.GetBytes($taskRoot.ToLowerInvariant())))).Replace('-','').Substring(0,12)
$taskName='AshareMonitor-FundingHistory-'+$taskKey
$taskDescription='Read-only historical funding cache for '+$taskRoot
$taskExisting=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if($taskExisting -and $taskExisting.Description -ne $taskDescription){throw 'Task ownership mismatch'}
$taskUser=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$taskShell=Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
$taskScript=Join-Path $PSScriptRoot 'run-funding-history-service.ps1'
$taskArgs='-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$taskScript+'" -NodePath "'+$taskNode+'"'
$taskAction=New-ScheduledTaskAction -Execute $taskShell -Argument $taskArgs -WorkingDirectory $taskRoot
$taskLogon=New-ScheduledTaskTrigger -AtLogOn -User $taskUser
$taskRetry=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
$taskSettings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$taskPrincipal=New-ScheduledTaskPrincipal -UserId $taskUser -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $taskAction -Trigger @($taskLogon,$taskRetry) -Settings $taskSettings -Principal $taskPrincipal -Description $taskDescription -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Output ('Installed '+$taskName)
