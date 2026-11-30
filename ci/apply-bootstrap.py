"""Apply reviewed bootstrap overlay to the hash-verified archive."""
from pathlib import Path
import shutil
root=Path('source/kozzychat-v5.0.0-beta.8')
overlay=Path('ci/overlay')
for rel in ['desktop/bootstrap.cjs','desktop/bootstrap-anchors.json','desktop/bootstrap-catalog.json','test/bootstrap.test.js']:
    target=root/rel
    assert not target.exists(), rel
    shutil.copyfile(overlay/rel,target)
def replace(rel,old,new):
    p=root/rel
    s=p.read_text(encoding='utf-8')
    assert s.count(old)==1, 'Unexpected source: '+rel
    p.write_text(s.replace(old,new),encoding='utf-8')
replace('desktop/main.cjs',"ipcMain,safeStorage}=require('electron')","ipcMain,safeStorage,clipboard}=require('electron')")
replace('desktop/main.cjs',"const signaling=require('./signaling-proxy.cjs');","const signaling=require('./signaling-proxy.cjs');\nconst bootstrap=require('./bootstrap.cjs');")
replace('desktop/main.cjs',"  if(!state.profiles.length&&!id){","""  let launchHash='';
  if(!state.profiles.length&&!id){
    const entries=bootstrap.catalog(directory.readJson(path.join(__dirname,'bootstrap-catalog.json')),directory.readJson(path.join(__dirname,'bootstrap-anchors.json')));
    const options=['Vazgeç','Davet bağlantısını panodan al','Gelişmiş: imzalı sunucu ekle',...entries.map(e=>e.name.replace(/&/g,'&&')+' — '+e.origin)];
    const choice=await dialog.showMessageBox({type:'info',title:'KozzyChat’e hoş geldin',message:entries.length?'Güvenilir bir sunucu seç veya davet bağlantısını kopyala.':'Henüz doğrulanmış genel kullanıma açık KozzyChat ağı yok.',detail:'Bir sunucuya katılmak için kayıt daveti gerekebilir. IP adresleri sunucu veya TURN işletmecisine görünebilir. Panoya yalnızca davet bağlantısını kopyala; uygulama sadece seçtiğinde panoyu okur.',buttons:options,defaultId:0,cancelId:0,noLink:true});
    if(choice.response===0)return null;
    if(choice.response===1){
      try{
        return await inviteFromClipboard(state,entries,file);
      }catch{
        await dialog.showMessageBox({type:'warning',message:'Davet doğrulanamadı veya güvenilir hedef sunucu erişilemiyor.',detail:'Davet başka sunucuya gönderilmedi. Bilinmeyen sunucu için bağımsız imzalı tanıtım gerekli.'});
        return null;
      }
    }
    if(choice.response>=3){
      const e=entries[choice.response-3];
      if(!e)throw Error('Invalid catalog selection');
      state=bootstrap.prepare(state,entries);
      const p=state.profiles.find(p=>p.origin===e.origin);
      const selected=directory.select(state,p.id);
      await probe(selected.config);directory.save(file,selected.state);return selected;
    }
""")
replace('desktop/main.cjs',"await win.loadURL(config.origin+'/');","await win.loadURL(config.origin+'/'+(selected.launchHash||''));")
# Existing group invite paste must not send a foreign invite secret to the active service.
replace('public/app.js',"    const url = new URL(input, location.origin);\n    const raw = url.hash", "    const url = new URL(input, location.origin);\n    if(url.origin!==location.origin||url.username||url.password||url.search||url.pathname!==location.pathname)throw new Error('Davet başka bir sunucuya ait.');\n    const raw = url.hash")

# Shared invitation flow: explicit clipboard access only; the secret is never in argv.
replace('desktop/main.cjs',"async function configFromDisk(){","""function bootstrapEntries(){
  return bootstrap.catalog(directory.readJson(path.join(__dirname,'bootstrap-catalog.json')),directory.readJson(path.join(__dirname,'bootstrap-anchors.json')));
}
async function inviteFromClipboard(state,entries,file){
  const selected=await bootstrap.resolveInvite(state,entries,clipboard.readText().trim(),{
    confirm:async ({name,origin,kind})=>{
      const r=await dialog.showMessageBox({type:'question',title:'Davet bağlantısıyla katıl',message:'Bu sunucuya bağlanmak istiyor musun?',detail:name+'\\n'+origin+'\\nSunucu bağlantı IP adresini görebilir. Davet yalnız bu sunucuya iletilecek.',buttons:['Vazgeç','Bağlan'],defaultId:0,cancelId:0,noLink:true});
      return r.response===1;
    },probe
  });
  if(!selected)return null;
  directory.save(file,selected.state);
  return selected;
}
async function configFromDisk(){""")
replace('desktop/main.cjs',"  let launchHash='';\n  if(!state.profiles.length&&!id){\n    const entries=bootstrap.catalog(directory.readJson(path.join(__dirname,'bootstrap-catalog.json')),directory.readJson(path.join(__dirname,'bootstrap-anchors.json')));","""  if(process.argv.includes('--join-from-clipboard')){
    if(server||id||descriptor)throw Error('Çakışan davet seçenekleri.');
    const consent=await dialog.showMessageBox({type:'question',title:'Davet bağlantısı',message:'Panoya kopyaladığın davet bağlantısı okunsun mu?',buttons:['Vazgeç','Panodan oku'],defaultId:0,cancelId:0,noLink:true});
    if(consent.response!==1)return null;
    try{return await inviteFromClipboard(state,bootstrapEntries(),file);}
    catch{await dialog.showMessageBox({type:'warning',message:'Davet doğrulanamadı veya hedef sunucu erişilemiyor.',detail:'Başka sunucuya bağlanılmadı. Kayıtlı profiller korunuyor.'});return null;}
  }
  if(!state.profiles.length&&!id){
    const entries=bootstrapEntries();""")
replace('desktop/main.cjs',"    {type:'separator'},\n    {label:'İmzalı sunucu tanıtımı ekle…'","""    {type:'separator'},
    {label:'Davet bağlantısıyla katıl…',click:action(async()=>{
      const r=await dialog.showMessageBox(win,{type:'question',title:'Davet bağlantısı',message:'Davet bağlantısını panoya kopyaladıysan yeni bağlantı açabilirsin.',detail:'Mevcut ses ve ekran paylaşımı kapanacak. Sonraki ekranda hedef sunucuyu onaylayabilirsin.',buttons:['Vazgeç','Davetle katıl'],defaultId:0,cancelId:0,noLink:true});
      if(r.response!==1)return;
      app.relaunch({args:[...(process.defaultApp?[__dirname]:[]),...(software?['--software-rendering']:[]),'--join-from-clipboard']});
      app.quit();
    })},
    {label:'İmzalı sunucu tanıtımı ekle…'""")
# No terminal commands in ordinary onboarding errors.
replace('desktop/main.cjs','Geçerli HTTPS sunucusu ve geçerli profil gerekli. İlk çalıştırma: KozzyChat --server=https://sunucu.example (isteğe bağlı --media=wss://sunucu.example/livekit). Yerel uygulama dosyalarını ve TLS ayarlarını da kontrol et.','Güvenilir sunucuya bağlanılamadı. Davetin geçerliliğini ve internet bağlantısını kontrol et. Sunucu tanıtımı için gelişmiş bağlantı seçeneklerini kullan.')
