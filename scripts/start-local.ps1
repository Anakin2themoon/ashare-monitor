$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
# Node does not inherit the Windows Internet Settings proxy automatically.
# Respect an explicit HTTPS_PROXY first, then the user's configured HTTP proxy.
if (-not $env:HTTPS_PROXY) {
    $internetSettings = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
    if ($internetSettings.ProxyEnable -eq 1 -and $internetSettings.ProxyServer) {
        $proxyAddress = [string]$internetSettings.ProxyServer
        if ($proxyAddress -notmatch '=') {
            if ($proxyAddress -notmatch '^https?://') { $proxyAddress = 'http://' + $proxyAddress }
            $env:HTTPS_PROXY = $proxyAddress
            $env:HTTP_PROXY = $proxyAddress
        }
    }
}
if ($env:HTTPS_PROXY) {
    $env:NODE_USE_ENV_PROXY = '1'
    $env:NO_PROXY = (@($env:NO_PROXY, 'localhost,127.0.0.1,::1') | Where-Object { $_ }) -join ','
}
node scripts/run-framework.mjs dev --host 127.0.0.1
