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
        const invite=bootstrap.parseInvite(clipboard.readText().trim());
        const chosen=bootstrap.prepare(state,entries,invite);
        // Never offer a different server if the intended invite host is unavailable.
        await probe(chosen.config);
        directory.save(file,chosen.state);
        return {...chosen,launchHash:invite.hash};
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
