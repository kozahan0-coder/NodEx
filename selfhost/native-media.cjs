'use strict';
const {spawn,execFile}=require('node:child_process'),{promisify}=require('node:util'),path=require('node:path');
const exec=promisify(execFile);
function installNativeMedia({ipcMain,dialog,win,runtime,trusted}){
 let ptt=null,audio=null,pttTimer=null,audioGeneration=0;
 const valid=e=>!win.isDestroyed()&&e.sender===win.webContents&&e.senderFrame===win.webContents.mainFrame&&trusted(e.senderFrame.url);
 const send=(channel,data)=>{if(!win.isDestroyed()&&!win.webContents.isDestroyed()&&trusted(win.webContents.getURL()))win.webContents.send(channel,data);};
 function stopPtt(){const child=ptt;ptt=null;clearTimeout(pttTimer);try{child?.kill();}catch{}send('v6:ptt',null);}
 function stopAudio(){++audioGeneration;const child=audio;audio=null;try{child?.kill();}catch{}}
 ipcMain.handle('v6:ptt-start',async e=>{
  if(!valid(e)||ptt)return false;
  const wayland=process.platform==='linux'&&process.env.XDG_SESSION_TYPE==='wayland';
  if(process.platform!=='win32'&&(process.platform!=='linux'||(!wayland&&!process.env.DISPLAY)))return false;
  const child=spawn(wayland?'/usr/bin/python3':path.join(runtime,process.platform==='win32'?'kozzy-ptt.exe':'kozzy-ptt'),wayland?[path.join(runtime,'wayland-ptt.py')]:[],{stdio:['ignore','pipe','ignore'],windowsHide:true,shell:false});ptt=child;let data='',settled=false;
  return await new Promise(resolve=>{
   const finish=value=>{if(!settled){settled=true;resolve(value);}};
   pttTimer=setTimeout(()=>{finish(false);if(ptt===child)stopPtt();},wayland?50000:1000);
   child.stdout.on('data',b=>{if(ptt!==child)return;data+=String(b);if(data.length>1024){finish(false);stopPtt();return;}let i;while((i=data.indexOf('\n'))>=0){const line=data.slice(0,i).trim();data=data.slice(i+1);if(line!=='D'&&line!=='U')continue;clearTimeout(pttTimer);pttTimer=setTimeout(()=>stopPtt(),350);send('v6:ptt',line==='D');finish(true);}});
   const died=()=>{finish(false);if(ptt===child)stopPtt();};child.once('error',died);child.once('exit',died);
  });
 });
 ipcMain.handle('v6:ptt-stop',e=>{if(valid(e))stopPtt();return true;});
 ipcMain.handle('v6:audio-start',async e=>{
  if(!valid(e)||process.platform!=='linux')return false;
  stopAudio();const generation=audioGeneration;
  try{
   const list=async kind=>JSON.parse((await exec('pactl',['-f','json','list',kind],{timeout:3000,maxBuffer:1024*1024})).stdout);
   // Only native PulseAudio is qualified for per-stream capture by the isolation test.
   // PipeWire may emulate monitor-stream differently; do not risk sharing unintended sound.
   const info=await exec('pactl',['info'],{timeout:3000,maxBuffer:4096,env:{...process.env,LC_ALL:'C'}}).then(x=>x.stdout).catch(()=> '');
   const nativePulse=/^Server Name:\s*pulseaudio\s*$/im.test(info);
   const inputs=nativePulse?await list('sink-inputs').catch(()=>[]):[];
   const candidates=inputs.filter(x=>Number.isInteger(x.index)&&Number.isInteger(x.sink)&&!x.corked&&x.properties?.['application.name']&&!/(?:kozzychat|nodex)/i.test(x.properties['application.name'])).slice(0,20);
   const title=x=>String(x.properties['application.name']).replace(/[\r\n&]/g,' ').slice(0,70)+' (#'+x.index+')';
   const r=await dialog.showMessageBox(win,{type:'warning',title:'Ses paylaşımı',message:'Paylaşılacak ses kaynağını seç',detail:'Uygulama seçimi yalnızca doğrulanan PulseAudio sunucularında gösterilir. Tüm sistem sesi seçeneği bildirimleri ve diğer uygulamaları da paylaşabilir.',buttons:['Hayır','Tüm sistem sesi',...candidates.map(title)],defaultId:0,cancelId:0,noLink:true});
   if(!r.response||generation!==audioGeneration||!valid(e))return false;
   let sink,selected=null;
   if(r.response===1)sink=(await exec('pactl',['get-default-sink'],{timeout:3000,maxBuffer:4096})).stdout.trim();
   else {
    selected=candidates[r.response-2];if(!selected)return false;
    const fresh=(await list('sink-inputs')).find(x=>x.index===selected.index);
    if(!fresh||fresh.sink!==selected.sink||fresh.properties?.['application.process.id']!==selected.properties?.['application.process.id']||fresh.properties?.['application.name']!==selected.properties?.['application.name'])return false;
    sink=(await list('sinks')).find(x=>x.index===fresh.sink)?.name;
   }
   if(typeof sink!=='string'||! /^[A-Za-z0-9_.:-]{1,200}$/.test(sink)||generation!==audioGeneration||!valid(e))return false;
   const args=['--device='+sink+'.monitor','--raw','--format=float32le','--rate=48000','--channels=2','--latency-msec=40'];
   if(selected)args.push('--monitor-stream='+selected.index);
   const child=spawn('parec',args,{stdio:['ignore','pipe','ignore'],shell:false});audio=child;let rest=Buffer.alloc(0),settled=false,monitorTimer=null;
   // Never fall back from application-only capture to the full sink.
   if(selected){let checking=false;monitorTimer=setInterval(async()=>{if(checking||audio!==child)return;checking=true;try{const fresh=(await list('sink-inputs')).find(x=>x.index===selected.index);if(!fresh||fresh.sink!==selected.sink||fresh.properties?.['application.process.id']!==selected.properties?.['application.process.id']||fresh.properties?.['application.name']!==selected.properties?.['application.name']){if(audio===child){stopAudio();send('v6:audio-end',true);}}}catch{if(audio===child){stopAudio();send('v6:audio-end',true);}}finally{checking=false;}},1000);child.once('exit',()=>clearInterval(monitorTimer));child.once('error',()=>clearInterval(monitorTimer));}
   return await new Promise(resolve=>{
    const finish=v=>{if(!settled){settled=true;clearTimeout(timer);resolve(v);}};
    const timer=setTimeout(()=>{finish(false);if(audio===child)stopAudio();},3000);
    const died=()=>{finish(false);if(audio===child){audio=null;send('v6:audio-end',true);}};child.once('error',died);child.once('exit',died);
    child.stdout.on('data',b=>{if(audio!==child)return;const all=Buffer.concat([rest,b]),end=all.length-all.length%8;rest=all.subarray(end);if(end){send('v6:audio',all.buffer.slice(all.byteOffset,all.byteOffset+end));finish(true);}});
   });
  }catch{return false;}
 });
 ipcMain.handle('v6:audio-stop',e=>{if(valid(e))stopAudio();return true;});
 const stop=()=>{stopPtt();stopAudio();};win.once('closed',stop);win.webContents.once('render-process-gone',stop);return stop;
}
module.exports={installNativeMedia};
