'use strict';
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {pathToFileURL}=require('node:url');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
app.disableHardwareAcceleration();
process.env.KOZZY_MLS_FIXTURE_ONLY='1';
const allowed=new Set(['encoded-smoke.html','encoded-smoke.mjs','frame-crypto.mjs','frame-transform-worker.mjs']);
const server=http.createServer((req,res)=>{
 const p=req.url.slice(1);
 if(req.method!=='GET'||!allowed.has(p)){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'Content-Type':p.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self'; worker-src 'self'; media-src blob: 'self'; connect-src 'self'; img-src 'self'; style-src 'none'"});
 res.end(fs.readFileSync(path.join(__dirname,p)));
});
async function run(){
 const {mlsFixture}=await import(pathToFileURL(path.join(__dirname,'frame-mls.test.mjs')));
 const f=await mlsFixture();
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin='http://127.0.0.1:'+server.address().port;
 const partition=session.fromPartition('encoded-smoke-local');
 partition.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
 partition.webRequest.onBeforeRequest({urls:['<all_urls>']},(details,cb)=>cb({cancel:!details.url.startsWith(origin+'/')&&!details.url.startsWith('blob:')}));
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,session:partition,backgroundThrottling:false}});
 try{
  await win.loadURL(origin+'/encoded-smoke.html');
  const result=await win.webContents.executeJavaScript('window.runEncodedSmoke('+JSON.stringify({aliceId:f.aliceId,alice:[...f.alice],bob:[...f.bob]})+')',true);
  if(result?.pass!==true)throw Error('Invalid fixture result');
  console.log('ENCODED_MEDIA_RESULT '+JSON.stringify(result));
 }finally{f.alice.fill(0);f.bob.fill(0);f.rotated.fill(0);win.destroy();server.close();}
}
const watchdog=setTimeout(()=>{console.error('Encoded transform test timed out');app.exit(1);},65000);
app.whenReady().then(run).then(()=>{clearTimeout(watchdog);app.exit(0);}).catch(e=>{clearTimeout(watchdog);console.error('Encoded media fixture failed: '+e.message);server.close();app.exit(1);});
