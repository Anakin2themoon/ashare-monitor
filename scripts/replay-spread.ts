import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {parseReplayInput,replaySpread} from '../lib/spread-replay';
import {spreadReplayExample} from '../lib/spread-replay-example';

const target=process.argv[2];
try{
 if(!target)throw Error('用法：node --import tsx scripts/replay-spread.ts --example 或填写回放 JSON 路径');
 const json=target==='--example'?spreadReplayExample():JSON.parse(await readFile(target,'utf8'));
 const input=parseReplayInput(json.input??json);
 const inputHash=createHash('sha256').update(JSON.stringify(input)).digest('hex');
 const result=replaySpread(input);
 console.log(JSON.stringify({inputHash,input,result},null,2));
}catch(error){
 console.error(error instanceof Error?error.message:error);
 process.exitCode=1;
}
