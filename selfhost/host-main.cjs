'use strict';
const {app,BrowserWindow,dialog,session,desktopCapturer,Menu,ipcMain,clipboard}=require('electron');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),os=require('node:os');
const {startTunnelWithRetry}=require('./tunnel.cjs');
const {installNativeMedia}=require('./native-media.cjs');
const {installInviteClipboard}=require('./invite-clipboard.cjs');
app.setName('NodEx');
// CI-only local UI instrumentation. The normal startup/consent/tunnel path
// remains identical; normal users do not receive a debugger-enabled window.
const ciArg=process.argv.find(x=>/^--nodex-ci-acceptance=[0-9]{4,5}$/.test(x));
const ciPort=ciArg?Number(ciArg.split('=')[1]):0;
const ciAcceptance=process.env.GITHUB_ACTIONS==='true'&&process.env.CI==='true'&&ciPort>=1024&&ciPort<=65535;
const ciDiagArg=process.argv.find(x=>/^--nodex-ci-diagnostics=[a-f0-9]{32}$/.test(x));
const ciDiagnostics=process.env.GITHUB_ACTIONS==='true'&&process.env.CI==='true'&&!!ciDiagArg;
const ciDiagFile=ciDiagnostics?path.join(os.tmpdir(),'nodex-ci-'+ciDiagArg.split('=')[1]+'.jsonl'):null;
function ciRecord(event){
 if(!ciDiagnostics)return;
 // Only fixed stage names and sanitized tunnel diagnostic objects; no
 // registration codes, host URL, instance IDs or invitation data.
 try{fs.appendFileSync(ciDiagFile,JSON.stringify(event)+'\n',{encoding:'utf8',mode:0o600});}catch{}
}
const ciMark=stage=>{ciRecord({stage});if(ciAcceptance)console.log('NODEX_CI_HOST_'+stage);};
if(ciAcceptance){app.commandLine.appendSwitch('remote-debugging-address','127.0.0.1');app.commandLine.appendSwitch('remote-debugging-port',String(ciPort));}
const userData=path.join(app.getPath('appData'),'KozzyChat-SelfHosted');fs.mkdirSync(userData,{recursive:true,mode:0o700});app.setPath('userData',userData);
let win,server,service,tunnel,stopNative,closing=false;
const lifetime=new AbortController();
function stop(){
 if(closing)return;closing=true;lifetime.abort();stopNative?.();tunnel?.stop();
 if(server){server.closeAllConnections();server.close();}
 try{service?.close();}catch{}
}
app.on('before-quit',stop);app.on('window-all-closed',()=>app.quit());
app.on('second-instance',()=>{if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.show();win.focus();}});
async function start(){
 const consent=await dialog.showMessageBox({type:'question',title:'NodEx 6.0',message:'Arkadaşların için özel sunucu oluştur',detail:'Sunucu bu bilgisayarda çalışır. Geçici HTTPS daveti oluşturulur. Uygulamayı kapatırsan görüşme sona erer. Doğrudan WebRTC bağlantısında katılımcılar IP adreslerini görebilir; bazı ağlarda ses ve ekran bağlantısı kurulamayabilir.',buttons:['Vazgeç','Sunucu oluştur'],defaultId:1,cancelId:0,noLink:true});
 if(consent.response!==1)return app.quit();ciMark('CONSENT');
 const instance=crypto.randomBytes(16).toString('hex');
 const ses=session.fromPartition('kozzy-host-'+instance);
 win=new BrowserWindow({width:1250,height:820,minWidth:800,minHeight:600,backgroundColor:'#10151d',title:'NodEx',webPreferences:{session:ses,preload:path.join(__dirname,'native-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,devTools:ciAcceptance,backgroundThrottling:false}});
 win.setMenuBarVisibility(false);
 await win.loadFile(path.join(__dirname,'startup.html'));
 ciMark('STARTUP_VISIBLE');
 const stage=text=>{if(!closing&&!win.isDestroyed())void win.webContents.executeJavaScript('document.getElementById("stage").textContent='+JSON.stringify(text)).catch(()=>{});};
 const runtime=app.isPackaged?path.join(process.resourcesPath,'host-runtime'):path.resolve(__dirname,'../host-runtime');
 const binary=path.join(runtime,process.platform==='win32'?'cloudflared.exe':'cloudflared');
 if(!fs.existsSync(binary))throw Error('Paket içinde Cloudflared bulunamadı.');
 const {createApplication,configFromEnv}=require(path.join(runtime,'server.js'));
 const code=crypto.randomBytes(32).toString('base64url');
 const dir=path.join(app.getPath('userData'),'sessions',instance);fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const config={...configFromEnv(),host:'127.0.0.1',port:0,dbFile:path.join(dir,'room.sqlite'),trustProxy:0,instanceAccessCode:code,livekitApiKey:'',livekitApiSecret:'',livekitInternalUrl:'http://127.0.0.1:7880',publicLivekitUrl:'ws://127.0.0.1:7880',mediaTransportPolicy:'standard',relay:null,maxDevices:16,maxGroupMembers:4,maxGroups:1,maxRoomsPerGroup:1,selfHostInstance:instance,publicOrigin:null};
 service=createApplication({config});server=service.app.listen(0,'127.0.0.1');
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
 const port=server.address().port,origin='http://127.0.0.1:'+port;ciMark('SERVER');
 const local=await fetch(origin+'/healthz',{redirect:'error',signal:AbortSignal.timeout(4000)});if(!local.ok||(await local.json()).selfHostInstance!==instance)throw Error('Yerel sunucu sağlık kontrolü başarısız.');ciMark('LOCAL_HEALTH');
 stage("Arkadaşlarının katılacağı HTTPS davet adresi alınıyor…");
 tunnel=await startTunnelWithRetry({binary,port,instance,signal:lifetime.signal,onDiagnostic:d=>{if(d.event==="origin-assigned")stage("Davet adresinin bu sunucuya ulaştığı doğrulanıyor…");ciRecord({tunnel:d});if(ciAcceptance)console.log('NODEX_CI_TUNNEL '+JSON.stringify(d));},onExit:()=>{if(!closing){dialog.showErrorBox('NodEx','Davet tüneli kapandı. Yeni bir sunucu oluşturmak için uygulamayı yeniden aç.');app.quit();}}},{onRetry:(n,reason,ms)=>stage('Davet hizmeti bekleniyor. '+(n+1)+'. deneme '+Math.ceil(ms/1000)+' saniye sonra başlayacak.')});
 if(closing){tunnel.stop();return;}
 config.publicOrigin=tunnel.origin;ciMark('TUNNEL');
 const trusted=url=>{try{const u=new URL(url);return u.origin===origin&&u.pathname==='/'&&!u.search;}catch{return false;}};
 const own=(wc,d)=>win&&!win.isDestroyed()&&wc===win.webContents&&d?.isMainFrame===true&&trusted(d.requestingUrl||origin);
 ses.setPermissionCheckHandler((wc,p,o,d)=>!!own(wc,d)&&((p==='media'&&d.mediaType==='audio')||p==='display-capture'||p==='speaker-selection'));
 ses.setPermissionRequestHandler((wc,p,cb,d)=>cb(!!own(wc,d)&&(p==='display-capture'||p==='speaker-selection'||p==='media'&&d.mediaTypes?.length===1&&d.mediaTypes[0]==='audio')));
 ses.setDisplayMediaRequestHandler(async(r,cb)=>{
  try{
   const valid=()=>win&&!win.isDestroyed()&&r.frame===win.webContents.mainFrame&&trusted(r.securityOrigin)&&r.userGesture&&r.videoRequested;
   if(!valid())return cb({});
   const sources=(await desktopCapturer.getSources({types:['window','screen'],thumbnailSize:{width:0,height:0}})).slice(0,24);
   const result=await dialog.showMessageBox(win,{type:'question',message:'Paylaşılacak ekranı veya pencereyi seç',buttons:['Vazgeç',...sources.map((s,i)=>String(i+1)+'. '+s.name.replace(/[\r\n&]/g,' ').slice(0,90))],cancelId:0,defaultId:0,noLink:true});
   const video=sources[result.response-1];if(!valid()||!video)return cb({});
   if(r.audioRequested&&process.platform==='win32'){
    const a=await dialog.showMessageBox(win,{type:'warning',message:'Tüm sistem sesini de paylaşmak istiyor musun?',buttons:['Yalnız ekran','Sistem sesini paylaş'],defaultId:0,cancelId:0});
    if(!valid())return cb({});if(a.response===1)return cb({video,audio:'loopback'});
   }
   return cb({video});
  }catch{cb({});}
 });
 ses.on('will-download',e=>e.preventDefault());
 win.setMenuBarVisibility(true);
 stopNative=installNativeMedia({ipcMain,dialog,win,runtime,trusted});
 installInviteClipboard({ipcMain,clipboard,win,trusted,publicOrigin:tunnel.origin});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',(e,u)=>{if(!trusted(u))e.preventDefault();});
 win.webContents.on('will-redirect',e=>e.preventDefault());
 Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'NodEx',submenu:[{label:'Sunucuyu kapat',click:()=>app.quit()},{role:'quit'}]}]));
 ciMark('WINDOW');await win.loadURL(origin+'/#host='+code);ciMark('LOADED');
}
if(!app.requestSingleInstanceLock())app.quit();else app.whenReady().then(async()=>{if(process.argv.includes('--verify-install')){const runtime=path.join(process.resourcesPath,'host-runtime');for(const name of ['server.js',process.platform==='win32'?'cloudflared.exe':'cloudflared',process.platform==='win32'?'kozzy-ptt.exe':'kozzy-ptt','public/vendor/v6-noise/rnnoise.wasm','wayland-ptt.py'])fs.accessSync(path.join(runtime,name),fs.constants.R_OK);const probe=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});await probe.loadURL('about:blank');if(!await probe.webContents.executeJavaScript('typeof process === "undefined"'))throw Error('Renderer isolation failed');console.log('KOZZY_INSTALL_OK');probe.destroy();app.exit(0);return;}await start();}).catch(e=>{if(closing)return;if(process.argv.includes('--verify-install')){console.error('KOZZY_INSTALL_FAILED',String(e.message).slice(0,250));app.exit(1);return;}ciRecord({failureCode:['CLOUDFLARED_EXIT','HEALTH_TIMEOUT','ORIGIN_TIMEOUT','SPAWN','PARAMETERS'].includes(e?.code)?e.code:'OTHER'});ciMark('FAILED');dialog.showErrorBox('NodEx başlatılamadı',String(e.message).slice(0,250));stop();app.quit();});
