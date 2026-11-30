'use strict';
const {app,BrowserWindow,session,dialog,desktopCapturer,Menu,ipcMain,safeStorage,clipboard}=require('electron');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {ASSETS}=require('./policy.cjs'),{bounded}=require('./transport.cjs'),{vaultKey}=require('./vault.cjs');
const {createStageTransport}=require('./stage-transport.cjs'),connections=require('./stage-config.cjs');
const {createMediaPermissions}=require('./media-permissions.cjs');
const {createWorkerFetcher}=require('./worker-dns.cjs');
let win;
app.setName('KozzyChat Cloudflare Preview');
const userDir=path.join(app.getPath('appData'),'KozzyChat-Cloudflare-Preview');
fs.mkdirSync(userDir,{recursive:true,mode:0o700});app.setPath('userData',userDir);
const configFile=()=>path.join(app.getPath('userData'),'private-connection.enc');
async function choose(){
 const f=await dialog.showOpenDialog({title:'KozzyChat — kaydettiğin bağlantı anahtarını seç',properties:['openFile'],filters:[{name:'Özel bağlantı',extensions:['txt','json']}]});
 if(f.canceled)return null;
 const c=connections.readInvite(f.filePaths[0]);
 const r=await dialog.showMessageBox({type:'warning',title:'Özel deneme sunucusu',message:'Bu adresi güvendiğin sunucu işletmecisiyle doğrula. Bağlantı anahtarın şifreli işletim sistemi kasasına kaydedilecek.',detail:c.origin+'\nMedya yalnız sunucu açıkça izin verirse ve sen onaylarsan etkinleşir. Bağlantı dosyası gizli grup erişim anahtarı içerir. Bu KozzyChat adresinin sistem DNS çözümlemesi başarısız olursa Google şifreli DNS kullanılabilir; sohbet ve anahtarlar DNS hizmetine gönderilmez.',buttons:['Vazgeç','Bağlan'],defaultId:0,cancelId:0,noLink:true});
 return r.response===1?c:null;
}
function transport(c){return createStageTransport({origin:c.origin,upstream:c.origin,token:c.stageToken,assets:ASSETS,uiDir:path.join(__dirname,'ui'),bounded,fetcher:createWorkerFetcher(c.origin)});}
async function start(){
 if(process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0')throw Error('TLS disabled');
 connections.requireVault(safeStorage);
 let c=connections.load(configFile(),safeStorage),fresh=!c;
 if(!c)c=await choose();if(!c){app.quit();return;}
 const origin=c.origin,stage=transport(c);
 if(!(await stage.handler(new Request(origin+'/api/v4/capabilities'))).ok)throw Error('Unverified stage');
 if(fresh)connections.save(configFile(),safeStorage,c);
 const ses=session.fromPartition('persist:kozzy-cf-preview-'+crypto.createHash('sha256').update(origin).digest('hex'));
 ses.protocol.handle('https',req=>stage.handler(req));
 ses.webRequest.onBeforeRequest((d,done)=>{
  if(stage.mediaAllowed()&&d.url.startsWith('blob:'+origin+'/'))return done({cancel:false});
  const rule=stage.classify(d.url,d.method),nav=d.resourceType==='mainFrame'&&d.method==='GET'&&stage.navigation(d.url);
  done({cancel:!(nav||rule&&(rule.type==='asset'||rule.type==='api'&&d.resourceType==='xhr'))});
 });
 const permissions=createMediaPermissions({stage,getWindow:()=>win,dialog,desktopCapturer});
 ses.setPermissionRequestHandler(permissions.request);ses.setPermissionCheckHandler(permissions.check);
 ses.setDisplayMediaRequestHandler(permissions.display);ses.on('will-download',e=>e.preventDefault());
 win=new BrowserWindow({width:1280,height:840,minWidth:900,minHeight:600,title:'KozzyChat — Cloudflare özel sohbet önizlemesi',webPreferences:{session:ses,preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,nodeIntegrationInWorker:false,nodeIntegrationInSubFrames:false,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false,devTools:false,backgroundThrottling:false}});
 const wc=win.webContents;
 ipcMain.handle('kozzy:vault-key',(e,profile,create)=>{
  if(e.sender!==wc||e.senderFrame!==wc.mainFrame||!stage.navigation(e.senderFrame.url))throw Error('Untrusted vault caller');
  return vaultKey({safeStorage,root:path.join(app.getPath('userData'),'vault'),origin,profile,create});
 });
 wc.setWindowOpenHandler(()=>({action:'deny'}));
 wc.on('will-navigate',(e,url)=>{if(!stage.navigation(e.url||url))e.preventDefault();});
 wc.on('will-frame-navigate',(e,url,_inPlace,isMainFrame)=>{if(!(e.isMainFrame??isMainFrame)||!stage.navigation(e.url||url))e.preventDefault();});
 wc.on('will-redirect',e=>e.preventDefault());wc.on('will-attach-webview',e=>e.preventDefault());
 let busy=false;
 const action=fn=>async()=>{if(busy)return;busy=true;try{await fn();}catch{dialog.showErrorBox('KozzyChat','İşlem reddedildi. Bağlantı ve yetkiyi kontrol et.');}finally{busy=false;}};
 Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'KozzyChat',submenu:[
  {label:'Davet bağlantısıyla katıl…',click:action(async()=>{
   const r=await dialog.showMessageBox(win,{type:'question',message:'Panodaki daveti okumak ve aynı sunucuda katılmak istiyor musun?',buttons:['Vazgeç','Daveti oku'],defaultId:0,cancelId:0});if(r.response!==1)return;
   const raw=clipboard.readText().trim();if(raw.length>4096||!stage.navigation(raw)||!new URL(raw).hash)throw Error('Untrusted invitation');await win.loadURL(raw);
  })},
  {label:'Bağlantıyı yeniden dene',click:action(()=>win.loadURL(origin+'/'))},
  {label:'Özel bağlantıyı değiştir…',click:action(async()=>{const next=await choose();if(!next)return;if(!(await transport(next).handler(new Request(next.origin+'/api/v4/capabilities'))).ok)throw Error('Unverified stage');connections.save(configFile(),safeStorage,next);app.relaunch();app.quit();})},
  {label:'Bu sürüm hakkında',click:action(()=>dialog.showMessageBox(win,{type:'info',message:'Cloudflare özel sohbet önizlemesi',detail:'OpenMLS şifreli sohbet. Medya yalnız doğrulanmış pilot yetkisiyle açılır. Linux sistem sesi henüz desteklenmiyor. İmzasız, bağımsız güvenlik denetiminden geçmemiş önizleme.'}))},{role:'quit'}]}]));
 await win.loadURL(origin+'/');
}
if(!app.requestSingleInstanceLock())app.quit();else{
 app.on('second-instance',()=>{if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.focus();}});
 app.on('window-all-closed',()=>app.quit());
 app.whenReady().then(start).catch(()=>{dialog.showErrorBox('KozzyChat başlatılamadı','Geçerli özel bağlantı dosyası, erişilebilir Cloudflare sunucusu ve işletim sistemi şifreli anahtar kasası gerekli. Şifresiz saklama veya otomatik başka sunucuya geçiş yok.');app.quit();});
}
