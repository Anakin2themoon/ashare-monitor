param([string]$NodePath)
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
if(-not $NodePath){$NodePath=(Get-Command node -ErrorAction Stop).Source}
$taskScript=Join-Path $PSScriptRoot 'funding-history/service.mjs'
$taskRuntime=Join-Path $taskRoot '.sites-runtime/funding-history'
New-Item -ItemType Directory -Path $taskRuntime -Force | Out-Null
$taskLock=Join-Path $taskRuntime 'service.lock'
if(Test-Path -LiteralPath $taskLock){
 $taskOwner=Get-Content -LiteralPath $taskLock -Raw | ConvertFrom-Json
 $taskProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$taskOwner.pid)"
 if($taskProcess -and $taskProcess.Name -eq 'node.exe' -and $taskProcess.CommandLine.Replace('/','\').Contains($taskScript.Replace('/','\'))){exit 0}
 # Remove only the stale record, never a process that reused the PID.
 Remove-Item -LiteralPath $taskLock
}
$taskProxy=Get-ItemProperty -LiteralPath 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Internet Settings' -ErrorAction SilentlyContinue
if($taskProxy.ProxyEnable -eq 1 -and $taskProxy.ProxyServer -notmatch '='){$env:HTTPS_PROXY='http://'+$taskProxy.ProxyServer}
$env:NODE_USE_ENV_PROXY='1';$env:NO_PROXY='localhost,127.0.0.1,::1'
& $NodePath $taskScript >> (Join-Path $taskRuntime 'launcher.log') 2>&1
exit $LASTEXITCODE
