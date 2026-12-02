import {replay} from './t1-replay.mjs';
self.onmessage=async event=>{
 try{self.postMessage({result:replay(JSON.parse(await event.data.text()))});}
 catch(error){self.postMessage({error:error.message});}
};
