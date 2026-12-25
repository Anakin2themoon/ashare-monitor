export function releaseVersion(commit:string|undefined){
 return commit&&/^[0-9a-f]{40}$/.test(commit)?{commit,url:'https://github.com/Anakin2themoon/ashare-monitor/commit/'+commit}:null;
}
