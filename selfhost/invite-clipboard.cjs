'use strict';
function validInvite(value,publicOrigin){
 if(typeof value!=='string'||value.length>16384)return false;
 try{const u=new URL(value);return u.origin===publicOrigin&&u.protocol==='https:'&&/^[a-z0-9-]+\.trycloudflare\.com$/.test(u.hostname)&&!u.port&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&/^#(?:quick|enroll|invite)=[A-Za-z0-9_%.-]+$/.test(u.hash);}catch{return false;}
}
function installInviteClipboard({ipcMain,clipboard,win,trusted,publicOrigin,onDiagnostic=()=>{}}){
 const report=reason=>{try{onDiagnostic({reason});}catch{}};
 ipcMain.handle('v6:copy-invite',async(e,value)=>{
  if(win.isDestroyed()||e.sender!==win.webContents){report('sender-rejected');return false;}
  const frame=e.senderFrame,main=win.webContents.mainFrame;
  // Compare the authoritative frame identity, allowing Electron to return a
  // different JS wrapper for the same frame. Never accept a subframe.
  if(!frame||!main||(frame!==main&&!(Number.isInteger(frame.routingId)&&Number.isInteger(frame.processId)&&frame.routingId===main.routingId&&frame.processId===main.processId&&frame.parent===null))){report('frame-rejected');return false;}
  if(!trusted(frame.url)){report('origin-rejected');return false;}
  if(!validInvite(value,publicOrigin)){report('invite-rejected');return false;}
  try{await clipboard.writeText(value,'clipboard');const result=await clipboard.readText?.('clipboard');report(result===value?'write-read-match':'write-completed');return true;}catch{report('write-failed');return false;}
 });
 win.once('closed',()=>ipcMain.removeHandler('v6:copy-invite'));
}
module.exports={validInvite,installInviteClipboard};
