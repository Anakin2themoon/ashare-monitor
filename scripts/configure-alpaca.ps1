param([switch]$CheckOnly,[switch]$VerifyOnly)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if(-not $env:HTTPS_PROXY){
    $settings=Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
    if($settings.ProxyEnable -eq 1 -and $settings.ProxyServer -and $settings.ProxyServer -notmatch '='){
        $proxyAddress=[string]$settings.ProxyServer
        if($proxyAddress -notmatch '^https?://'){$proxyAddress='http://'+$proxyAddress}
        $env:HTTPS_PROXY=$proxyAddress
    }
}
if($env:HTTPS_PROXY){$env:NODE_USE_ENV_PROXY='1'}
$env:NO_PROXY=(@($env:NO_PROXY,'localhost,127.0.0.1,::1')|Where-Object {$_}) -join ','
if($CheckOnly){node --experimental-strip-types scripts/configure-alpaca.mjs --preflight;exit $LASTEXITCODE}
Write-Host '请先由本人完成Alpaca账号与SIP/BOATS权限开通。下面的密钥输入不会回显，也不会写入本地文件。'
$keySecure=Read-Host 'Alpaca API Key' -AsSecureString
$secretSecure=Read-Host 'Alpaca API Secret' -AsSecureString
$keyPtr=[IntPtr]::Zero;$secretPtr=[IntPtr]::Zero
try{
    $keyPtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($keySecure)
    $secretPtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secretSecure)
    $payload=@{ALPACA_API_KEY=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPtr);ALPACA_API_SECRET=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPtr)}|ConvertTo-Json -Compress
    if($VerifyOnly){$payload|node --experimental-strip-types scripts/configure-alpaca.mjs --stdin --verify-only}
    else{$payload|node --experimental-strip-types scripts/configure-alpaca.mjs --stdin}
    $taskExit=$LASTEXITCODE
}finally{
    if($keyPtr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPtr)}
    if($secretPtr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPtr)}
    $payload=$null;$keySecure.Dispose();$secretSecure.Dispose()
}
exit $taskExit
