param([string]$NodePath, [switch]$Once)
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$taskRuntime = Join-Path $taskRoot '.sites-runtime'
if (-not $NodePath) { $NodePath = (Get-Command node -ErrorAction Stop).Source }
if (-not (Test-Path -LiteralPath $NodePath -PathType Leaf)) { throw 'Node runtime missing' }
$taskNode = [IO.Path]::GetFullPath($NodePath)
$taskHash = [Security.Cryptography.SHA256]::Create()
$taskKey = ([BitConverter]::ToString($taskHash.ComputeHash([Text.Encoding]::UTF8.GetBytes($taskRoot.ToLowerInvariant())))).Replace('-', '').Substring(0, 12)
$taskMutex = New-Object Threading.Mutex($false, "Local\AshareCollectors-$taskKey")
$taskAcquired = $false
try { $taskAcquired = $taskMutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $taskAcquired = $true }
if (-not $taskAcquired) { $taskMutex.Dispose(); exit 0 }
$taskServiceLog = Join-Path $taskRuntime 'collector-service.log'
function Write-ServiceLog([string]$Message) {
 Add-Content -LiteralPath $taskServiceLog -Value ((Get-Date).ToUniversalTime().ToString('o') + ' ' + $Message)
}
function Test-OwnedScript($Process, [string]$ScriptPath, [string]$Argument = '') {
 if (-not $Process -or $Process.Name -ne 'node.exe' -or -not $Process.CommandLine) { return $false }
 $taskCommand = $Process.CommandLine.Replace('/', '\')
 if ($taskCommand.IndexOf($ScriptPath, [StringComparison]::OrdinalIgnoreCase) -lt 0) { return $false }
 return (-not $Argument -or $taskCommand -match ('\s' + [regex]::Escape($Argument) + '\s*$'))
}
function Repair-PidRecord([string]$RecordPath, [string]$ScriptPath, [string]$Argument = '') {
 if (-not (Test-Path -LiteralPath $RecordPath)) { return }
 $taskRecorded = 0
 if (-not [int]::TryParse((Get-Content -LiteralPath $RecordPath -Raw).Trim(), [ref]$taskRecorded)) {
  Remove-Item -LiteralPath $RecordPath; return
 }
 $taskRecordedProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$taskRecorded"
 if (-not (Test-OwnedScript $taskRecordedProcess $ScriptPath $Argument)) {
  # Remove only this project's stale PID record; never terminate a reused PID.
  Remove-Item -LiteralPath $RecordPath
  Write-ServiceLog ('removed stale PID record ' + [IO.Path]::GetFileName($RecordPath))
 }
}
try {
 New-Item -ItemType Directory -Path $taskRuntime -Force | Out-Null
 Write-ServiceLog ('service started ' + $PID)
 do {
  $taskProxy = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
  # Node fixes its transport at process startup. Record the effective route so
  # a login before the desktop proxy starts cannot strand a collector for days.
  if (-not $taskProxy) { throw 'Cannot read system proxy configuration' }
  $taskAddress = $null
  if ($taskProxy.ProxyEnable -eq 1 -and $taskProxy.ProxyServer) {
   $taskAddress = [string]$taskProxy.ProxyServer
   if ($taskAddress -match '=') {
    $taskRoutes = @{}
    foreach ($taskPart in $taskAddress.Split(';')) {
     $taskPair = $taskPart.Split('=',2)
     if ($taskPair.Count -eq 2) { $taskRoutes[$taskPair[0].Trim()] = $taskPair[1].Trim() }
    }
    $taskAddress = $taskRoutes['https']
   }
   if ($taskAddress -and $taskAddress -notmatch '^https?://') { $taskAddress = 'http://' + $taskAddress }
  }
  $env:HTTPS_PROXY = $taskAddress
  $env:NODE_USE_ENV_PROXY = '1'; $env:NO_PROXY = 'localhost,127.0.0.1,::1'
  $env:ASHARE_ROUTE_ID = [BitConverter]::ToString($taskHash.ComputeHash([Text.Encoding]::UTF8.GetBytes(('https=' + $taskAddress))))
  $taskResults = @()
  foreach ($taskName in @('binance', 'extra-venues', 'longbridge')) {
   try {
    $taskSupervisorScript = Join-Path $PSScriptRoot 'collector-supervisor.mjs'
    $taskCollectorScript = Join-Path $PSScriptRoot ($taskName + '-collector.mjs')
    $taskSupervisorRecord = Join-Path $taskRuntime ($taskName + '-supervisor.pid')
    $taskCollectorRecord = Join-Path $taskRuntime ($taskName + '-collector.pid')
    Repair-PidRecord $taskSupervisorRecord $taskSupervisorScript $taskName
    Repair-PidRecord $taskCollectorRecord $taskCollectorScript
    $taskProcess = $null
    if (Test-Path -LiteralPath $taskSupervisorRecord) {
     $taskProcessId = [int](Get-Content -LiteralPath $taskSupervisorRecord -Raw).Trim()
     $taskProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$taskProcessId"
    }
    if (-not $taskProcess) {
     $taskMatches = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { Test-OwnedScript $_ $taskSupervisorScript $taskName })
     if ($taskMatches.Count -gt 1) { throw 'Multiple owned supervisors found; refusing to launch another' }
     if ($taskMatches.Count -eq 1) {
      $taskProcess = $taskMatches[0]
      [string]$taskProcess.ProcessId | Set-Content -LiteralPath $taskSupervisorRecord
     }
    }
    $taskStateFile = Join-Path $taskRuntime ($taskName + '-supervisor.json')
    $taskState = $null
    if (Test-Path -LiteralPath $taskStateFile) { try { $taskState = Get-Content -LiteralPath $taskStateFile -Raw | ConvertFrom-Json } catch {} }
    $taskNow = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($taskProcess -and $taskState -and $taskState.supervisorPid -eq $taskProcess.ProcessId -and ($taskNow - [double]$taskState.updatedAt -gt 90000 -or $taskState.routeId -ne $env:ASHARE_ROUTE_ID)) {
     # Stop only a verified supervisor and its verified direct collector child.
     $taskChildren = Get-CimInstance Win32_Process -Filter "ParentProcessId=$($taskProcess.ProcessId)"
     foreach ($taskChild in $taskChildren) {
      if (Test-OwnedScript $taskChild $taskCollectorScript) {
       if ($taskName -eq 'longbridge') {
        Get-CimInstance Win32_Process -Filter "ParentProcessId=$($taskChild.ProcessId)" | Where-Object { $_.Name -eq 'longbridge.exe' -and $_.CommandLine -match '\sserve\s*$' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
       }
       Stop-Process -Id $taskChild.ProcessId -Force -ErrorAction SilentlyContinue }
     }
     Stop-Process -Id $taskProcess.ProcessId -Force -ErrorAction SilentlyContinue
     $taskProcess = $null
     Repair-PidRecord $taskSupervisorRecord $taskSupervisorScript $taskName
     Repair-PidRecord $taskCollectorRecord $taskCollectorScript
     Write-ServiceLog ('reloaded supervisor after route change or stalled heartbeat: ' + $taskName)
    }
    if (-not $taskProcess) {
     # A dead supervisor may leave a collector alive. Reclaim that verified
     # orphan so the replacement supervisor owns the actual uploading child.
     $taskOrphans = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { Test-OwnedScript $_ $taskCollectorScript })
     foreach ($taskOrphan in $taskOrphans) {
      Stop-Process -Id $taskOrphan.ProcessId -Force -ErrorAction SilentlyContinue
      Write-ServiceLog ('reclaimed orphan collector ' + $taskName + ' ' + $taskOrphan.ProcessId)
     }
     Repair-PidRecord $taskCollectorRecord $taskCollectorScript
     $taskProcess = Start-Process -FilePath $taskNode -ArgumentList @(('"' + $taskSupervisorScript + '"'), $taskName) -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru
     Write-ServiceLog ('launched ' + $taskName + ' supervisor ' + $taskProcess.Id)
    }
    $taskResults += @{ name = $taskName; supervisorPid = $(if ($taskProcess.ProcessId) { $taskProcess.ProcessId } else { $taskProcess.Id }); error = $null }
   } catch {
    Write-ServiceLog ('recovery failed for ' + $taskName + ': ' + $_.Exception.Message)
    $taskResults += @{ name = $taskName; error = $_.Exception.Message }
   }
  }
  @{ servicePid = $PID; updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); collectors = $taskResults } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $taskRuntime 'collector-service-state.json')
  if (-not $Once) { Start-Sleep -Seconds 15 }
 } while (-not $Once)
} finally {
 if ($taskAcquired) { $taskMutex.ReleaseMutex() }
 $taskMutex.Dispose()
}
