param([string]$NodePath)
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
if (-not $NodePath) { $NodePath = (Get-Command node -ErrorAction Stop).Source }
$taskNode = [IO.Path]::GetFullPath($NodePath)
if (-not (Test-Path -LiteralPath $taskNode -PathType Leaf)) { throw 'Node runtime missing' }
$taskHash = [Security.Cryptography.SHA256]::Create()
$taskKey = ([BitConverter]::ToString($taskHash.ComputeHash([Text.Encoding]::UTF8.GetBytes($taskRoot.ToLowerInvariant())))).Replace('-', '').Substring(0, 12)
$taskName = 'AshareMonitor-Collectors-' + $taskKey
$taskDescription = 'Ashare read-only collectors for ' + $taskRoot
$taskUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$taskShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$taskScript = Join-Path $PSScriptRoot 'run-collector-service.ps1'
$taskArgs = '-NoProfile -NonInteractive -WindowStyle Hidden -File "' + $taskScript + '" -NodePath "' + $taskNode + '"'
$taskExisting = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($taskExisting -and $taskExisting.Description -ne $taskDescription) { throw 'Existing task is not owned by this project' }
$taskAction = New-ScheduledTaskAction -Execute $taskShell -Argument $taskArgs -WorkingDirectory $taskRoot
$taskLogon = New-ScheduledTaskTrigger -AtLogOn -User $taskUser
$taskRetry = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
$taskSettings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$taskPrincipal = New-ScheduledTaskPrincipal -UserId $taskUser -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $taskAction -Trigger @($taskLogon, $taskRetry) -Settings $taskSettings -Principal $taskPrincipal -Description $taskDescription -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
@{ taskName = $taskName; user = $taskUser; root = $taskRoot; nodePath = $taskNode; state = [string](Get-ScheduledTask -TaskName $taskName).State } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $taskRoot '.sites-runtime/collector-service-install.json')
Write-Output ('Installed and started ' + $taskName)
