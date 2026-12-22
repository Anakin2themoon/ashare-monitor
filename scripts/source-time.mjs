const MAX_WAIT_MS = 1_000;

/**
 * Wait for timestamps slightly ahead of the collector clock before validating
 * or publishing the observation. Source timestamps and the receipt clock
 * remain unchanged. A distant or invalid timestamp never reaches the feed.
 */
export async function waitForSourceTime(times, {clock=Date.now, sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 if(!times.length||times.some(at=>!Number.isSafeInteger(at)||at<=0))throw Error('缺少有效盘口源时间');
 const latest=Math.max(...times),delay=latest-clock();
 if(delay>MAX_WAIT_MS)throw Error('盘口源时间超前超过 1 秒');
 if(delay>0)await sleep(delay+1);
 if(clock()<latest)throw Error('盘口源时间仍晚于采集时刻');
}
