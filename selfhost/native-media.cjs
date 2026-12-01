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
  if(process.platform!=='win32'&&(process.platform!=='linux'||process.env.XDG_SESSION_TYPE==='wayland'||!process.env.DISPLAY))return false;
  const child=spawn(path.join(runtime,process.platform==='win32'?'kozzy-ptt.exe':'kozzy-ptt'),[],{stdio:['ignore','pipe','ignore'],windowsHide:true,shell:false});ptt=child;let data='',settled=false;
  return await new Promise(resolve=>{
   const finish=value=>{if(!settled){settled=true;resolve(value);}};
   pttTimer=setTimeout(()=>{finish(false);if(ptt===child)stopPtt();},1000);
   child.stdout.on('data',b=>{if(ptt!==child)return;data+=String(b);if(data.length>1024){finish(false);stopPtt();return;}let i;while((i=data.indexOf('\n'))>=0){const line=data.slice(0,i).trim();data=data.slice(i+1);if(line!=='D'&&line!=='U')continue;clearTimeout(pttTimer);pttTimer=setTimeout(()=>stopPtt(),350);send('v6:ptt',line==='D');finish(true);}});
   const died=()=>{finish(false);if(ptt===child)stopPtt();};child.once('error',died);child.once('exit',died);
  });
 });
 ipcMain.handle('v6:ptt-stop',e=>{if(valid(e))stopPtt();return true;});
 ipcMain.handle('v6:audio-start',async e=>{
  if(!valid(e)||process.platform!=='linux')return false;
  stopAudio();const generation=audioGeneration;
  const r=await dialog.showMessageBox(win,{type:'warning',title:'Sistem sesi paylaşımı',message:'Varsayılan ses çıkışının tüm sesini paylaş?',detail:'Oyunlar, bildirimler ve diğer uygulamalar dahil. Yalnızca seçilen pencerenin sesini ayırmaz.',buttons:['Hayır','Sistem sesini paylaş'],defaultId:0,cancelId:0,noLink:true});
  if(r.response!==1||generation!==audioGeneration||!valid(e))return false;
  try{
   const {stdout}=await exec('pactl',['get-default-sink'],{timeout:3000,maxBuffer:4096});const sink=stdout.trim();
   if(!/^[A-Za-z0-9_.:-]{1,200}$/.test(sink)||generation!==audioGeneration||!valid(e))return false;
   const child=spawn('parec',['--device='+sink+'.monitor','--raw','--format=float32le','--rate=48000','--channels=2','--latency-msec=40'],{stdio:['ignore','pipe','ignore'],shell:false});audio=child;let rest=Buffer.alloc(0),settled=false;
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
