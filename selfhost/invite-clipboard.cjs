'use strict';
function validInvite(value,publicOrigin){
 if(typeof value!=='string'||value.length>16384)return false;
 try{const u=new URL(value);return u.origin===publicOrigin&&u.protocol==='https:'&&/^[a-z0-9-]+\.trycloudflare\.com$/.test(u.hostname)&&!u.port&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&/^#(?:quick|enroll|invite)=[A-Za-z0-9_%.-]+$/.test(u.hash);}catch{return false;}
}
function installInviteClipboard({ipcMain,clipboard,win,trusted,publicOrigin}){
 ipcMain.handle('v6:copy-invite',(e,value)=>{
  if(win.isDestroyed()||e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame||!trusted(e.senderFrame.url)||!validInvite(value,publicOrigin))return false;
  clipboard.writeText(value);return true;
 });
 win.once('closed',()=>ipcMain.removeHandler('v6:copy-invite'));
}
module.exports={validInvite,installInviteClipboard};
