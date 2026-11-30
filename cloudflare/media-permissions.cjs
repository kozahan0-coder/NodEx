'use strict';
// Main-process policy; permission requests are never based on renderer claims.
function createMediaPermissions({stage,getWindow,dialog,desktopCapturer,platform=process.platform}){
 let choosing=false;
 const own=(wc,url)=>{const w=getWindow();return !!w&&!w.isDestroyed()&&wc===w.webContents&&stage.navigation(url);};
 const enabled=()=>stage.mediaAllowed()===true;
 const audioOnly=d=>Array.isArray(d?.mediaTypes)&&d.mediaTypes.length===1&&d.mediaTypes[0]==='audio';
 function check(wc,p,origin,d){
  if(!enabled()||!own(wc,d?.requestingUrl||origin)||d?.isMainFrame!==true)return false;
  // A microphone check alone must not bypass the explicit request dialog.
  return p==='display-capture';
 }
 function request(wc,p,done,d){
  if(!enabled()||!own(wc,d?.requestingUrl)||d?.isMainFrame!==true)return done(false);
  if(p==='display-capture')return done(true); // selection handler independently verifies user gesture
  if(p!=='media'||!audioOnly(d))return done(false);
  const w=getWindow();
  Promise.resolve(dialog.showMessageBox(w,{type:'question',title:'Mikrofon izni',message:'KozzyChat bu görüşme için mikrofon erişimi istiyor. Mikrofon başlangıçta kapalı kalacak.',buttons:['Reddet','İzin ver'],defaultId:0,cancelId:0,noLink:true})).then(r=>done(r.response===1&&enabled()&&own(wc,d.requestingUrl)),()=>done(false));
 }
 function display(r,done){
  const w=getWindow(),valid=()=>enabled()&&w&&!w.isDestroyed()&&w===getWindow()&&r.frame===w.webContents.mainFrame&&stage.navigation(r.securityOrigin)&&r.videoRequested===true&&r.userGesture===true;
  if(choosing||!valid())return done({});
  choosing=true;
  (async()=>{
   const sources=(await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:0,height:0}})).slice(0,25);
   if(!sources.length||!valid())return {};
   const result=await dialog.showMessageBox(w,{type:'question',title:'Ekran paylaşımı',message:'Paylaşacağın ekran veya pencereyi seç.',buttons:['Vazgeç',...sources.map((s,i)=>String(i+1)+'. '+s.name.replace(/[\r\n&]/g,' ').slice(0,100))],defaultId:0,cancelId:0,noLink:true});
   const video=sources[result.response-1];if(!video||!valid())return {};
   if(r.audioRequested){
    // Linux capture audio is not guaranteed by Electron; never silently use the microphone.
    if(platform!=='win32')return {};
    const a=await dialog.showMessageBox(w,{type:'warning',title:'Sistem sesi',message:'Tüm sistem sesleri ve bildirimler paylaşılabilir. Sistem sesi dahil edilsin mi?',buttons:['Vazgeç','Sistem sesini paylaş'],defaultId:0,cancelId:0,noLink:true});
    if(a.response!==1||!valid())return {};
    return {video,audio:'loopback'};
   }
   return {video};
  })().then(v=>{choosing=false;done(v);},()=>{choosing=false;done({});});
 }
 return Object.freeze({check,request,display});
}
module.exports={createMediaPermissions};
