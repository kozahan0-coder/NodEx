'use strict';
const {startTunnelWithRetry}=require('./tunnel.cjs'),{createServer}=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
(async()=>{
 const instance=crypto.randomBytes(16).toString('hex'),nonce=crypto.randomBytes(16).toString('hex');
 const server=createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');if(req.url==='/healthz')res.end(JSON.stringify({selfHostInstance:instance}));else if(req.url==='/probe')res.end(JSON.stringify({nonce}));else{res.statusCode=404;res.end('{}');}});
 let tunnel;
 try{
  await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
  tunnel=await startTunnelWithRetry({binary:process.argv[2],port:server.address().port,instance,onDiagnostic:d=>console.log('V6_TUNNEL_DIAGNOSTIC '+JSON.stringify(d))},{onRetry:(attempt,error)=>console.warn('V6_TUNNEL_RETRY '+JSON.stringify({attempt,error}))});
  const response=await fetch(tunnel.origin+'/probe',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
  assert.equal(response.status,200);assert.equal((await response.json()).nonce,nonce);
  console.log('V6_TUNNEL_RESULT '+JSON.stringify({pass:true,scope:'real public HTTPS Quick Tunnel, temporary random test endpoint; no user data or media'}));
 }finally{tunnel?.stop();server.closeAllConnections();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error('V6_TUNNEL_RESULT '+JSON.stringify({pass:false,error:String(e.message).replace(/https:\/\/[^\s]+/g,'[redacted]')}));process.exitCode=1;});
