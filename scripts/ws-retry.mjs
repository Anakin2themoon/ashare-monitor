export function reconnectDelay(failures){return Math.min(300000,15000*2**Math.min(Math.max(0,failures-1),5));}
// Delays are calculated when messages are actually sent; abandoned sockets
// cannot contribute a later subscription burst after reconnect.
export function subscribePaced(socket,messages,{interval=500,delay=(fn,ms)=>{setTimeout(fn,ms);}}={}){
 messages.forEach((message,i)=>delay(()=>{if(socket.readyState===1)socket.send(JSON.stringify(message));},i*interval));
}
