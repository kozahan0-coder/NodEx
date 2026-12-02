'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const listen=(channel,fn)=>{const cb=(_e,data)=>fn(data);ipcRenderer.on(channel,cb);return ()=>ipcRenderer.removeListener(channel,cb);};
contextBridge.exposeInMainWorld('kozzyNative',{
 platform:process.platform,copyInvite:value=>ipcRenderer.invoke('v6:copy-invite',value),
 pttStart:()=>ipcRenderer.invoke('v6:ptt-start'),pttStop:()=>ipcRenderer.invoke('v6:ptt-stop'),onPtt:fn=>listen('v6:ptt',fn),
 audioStart:()=>ipcRenderer.invoke('v6:audio-start'),audioStop:()=>ipcRenderer.invoke('v6:audio-stop'),onAudio:fn=>listen('v6:audio',fn),onAudioEnd:fn=>listen('v6:audio-end',fn)
});
