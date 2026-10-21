$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if(-not $env:HTTPS_PROXY){
 $proxySettings=Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
 if($proxySettings.ProxyEnable -eq 1 -and $proxySettings.ProxyServer -and $proxySettings.ProxyServer -notmatch '='){
  $proxyAddress=[string]$proxySettings.ProxyServer
  if($proxyAddress -notmatch '^https?://'){$proxyAddress='http://'+$proxyAddress}
  $env:HTTPS_PROXY=$proxyAddress
 }
}
if($env:HTTPS_PROXY){$env:NODE_USE_ENV_PROXY='1'}
$env:NO_PROXY='localhost,127.0.0.1,::1'
node --experimental-strip-types scripts/longbridge-collector.mjs >> .sites-runtime/longbridge-collector.log 2>&1
