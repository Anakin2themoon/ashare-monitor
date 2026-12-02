$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
function Invoke-Checked([string]$Program, [string[]]$Arguments) {
 & $Program @Arguments
 if ($LASTEXITCODE -ne 0) { throw "$Program exited with $LASTEXITCODE" }
}
if ((git branch --show-current) -ne 'main' -or (git status --porcelain)) { throw 'Commit reviewed changes on main before release.' }
if ((git remote get-url origin) -ne 'https://github.com/Anakin2themoon/ashare-monitor.git') { throw 'Unexpected GitHub remote' }
$proxySettings = Get-ItemProperty 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Internet Settings'
if ($proxySettings.ProxyEnable -and $proxySettings.ProxyServer -notmatch '=') { $env:HTTPS_PROXY='http://'+$proxySettings.ProxyServer }
$env:NODE_USE_ENV_PROXY='1'
$env:NO_PROXY='localhost,127.0.0.1,::1'
$sha = git rev-parse HEAD
Invoke-Checked node @('node_modules/typescript/bin/tsc','--noEmit')
Invoke-Checked node @('--import','tsx','--test','--test-concurrency=4','tests/*.test.ts','tests/*.test.mjs','scripts/funding-history/*.test.mjs','scripts/trading-fees.test.mjs')
Invoke-Checked git @('-c','credential.helper=','-c','credential.helper=!gh auth git-credential','push','--set-upstream','origin','main')
$remote = gh api repos/Anakin2themoon/ashare-monitor/commits/main --jq .sha
if ($remote -ne $sha) { throw 'Remote commit mismatch' }
$env:VITE_RELEASE_COMMIT=$sha
Invoke-Checked node @('scripts/run-framework.mjs','build')
$release = @{commit=$sha;url="https://github.com/Anakin2themoon/ashare-monitor/commit/$sha"} | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path (Get-Location) 'dist/client/version.json'),$release)
Invoke-Checked node @('--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js','deploy','--config','wrangler.cloudflare.json')
Invoke-Checked node @('--input-type=module','-e','const url="https://ashare.date/"; for(let i=0;i<8;i++){try{const v=await (await fetch(url+"version.json?v="+Date.now(),{signal:AbortSignal.timeout(10000)})).json();const html=await (await fetch(url,{signal:AbortSignal.timeout(10000)})).text();if(v.commit===process.env.VITE_RELEASE_COMMIT && html.includes(v.commit.slice(0,12))){console.log(v.url);process.exit(0)}}catch{} await new Promise(r=>setTimeout(r,2000))}throw Error("Live release mismatch")')
