from pathlib import Path
import hashlib, zipfile, shutil, json, sys, subprocess
root=Path('source/kozzychat-v5.0.0-beta.8')
p=Path('kozzychat-v5.0.0-beta.8-validation.zip')
assert hashlib.sha256(p.read_bytes()).hexdigest()=='bd073155f6acba610e754b11e029a14e783467ccc874ee5722ec9e756a9e6b36'
assert not root.exists()
with zipfile.ZipFile(p) as z:
 for e in z.infolist():
  n=Path(e.filename);assert not n.is_absolute() and '..' not in n.parts and n.parts[0]==root.name and '\\' not in e.filename
  assert (e.external_attr>>16)&0o170000!=0o120000
 z.extractall('source')
subprocess.run([sys.executable,'ci/apply-mls-state.py'],check=True)
def edit(path, pairs):
 p=root/path;s=p.read_text(encoding='utf8')
 for a,b in pairs:
  assert s.count(a)==1,(path,a,s.count(a))
  s=s.replace(a,b)
 p.write_text(s,encoding='utf8')
shutil.copyfile('selfhost/presence.cjs',root/'lib/nodex-presence.cjs')
edit('server.js',[
 ("  const roomWaiters = new Map();","  const nodexPresence=require('./lib/nodex-presence.cjs').createPresence();\n  const roomWaiters = new Map();"),
 ("        const afterSequence = Number(body.afterSequence || 0);","        if(body.presence!==undefined){\n          if(!config.selfHostInstance)throw new AuthorizationError('Presence unavailable');\n          const x=body.presence;if(!x||typeof x!=='object'||!Number.isSafeInteger(x.epoch)||typeof x.hash!=='string'||x.hash.length>128)throw new Error('Invalid presence');\n          return nodexPresence.authorized(repository,{roomId,deviceId:command.deviceId,epoch:x.epoch,hash:x.hash,sessionId:x.sessionId,op:x.op});\n        }\n        const afterSequence = Number(body.afterSequence || 0);"),
 ("  return { app, repository, config, logger, close: () => {","  return { app, repository, config, logger, nodexPresence, close: () => {"),
 ("const APP_VERSION = '5.0.0-beta.8';","const APP_VERSION = '6.0.2';"),
 ("connectSrc: [\"'self'\", livekitConnectSource(config)],","connectSrc: [\"'self'\"],"),
 ("camera=(self), microphone=(self)","camera=(), microphone=(self), speaker-selection=(self)"),
 ("res.json({ ok: true, version: APP_VERSION })","res.json({ ok: true, version: APP_VERSION, selfHostInstance:config.selfHostInstance })"),
 ("    if (!roomService) return res.status(503)","    if(config.selfHostInstance)return res.json({ok:true,version:APP_VERSION,selfHosted:true});\n    if (!roomService) return res.status(503)"),
 ("    mediaActive: !!roomService,","    mediaActive: !!config.selfHostInstance,\n    selfHosted:!!config.selfHostInstance,\n    publicOrigin:config.publicOrigin,"),
 ("maxAge: '1h', etag: true","maxAge: 0, etag: true"),
])
q=chr(96)
oldlink="const link = "+q+"$"+"{location.origin}$"+"{location.pathname}#quick=$"+"{secret.token}"+q+";"
newlink="const link = selfHostInviteLink('quick',secret.token);"
edit('public/app.js',[
 ("  state.launchPayload = readLaunchPayload();","  state.launchPayload = readLaunchPayload();\n  const hostCode=location.hostname==='127.0.0.1'&&/^#host=[A-Za-z0-9_-]{43}$/.test(location.hash)?location.hash.slice(6):null;\n  if(hostCode)clearLaunchHash();"),
 ("if (state.launchPayload && activeProfile === ProfileScope.LEGACY && confirm(","if (state.launchPayload && activeProfile === ProfileScope.LEGACY && (state.capabilities.selfHosted || confirm("),
 ("mevcut ortak kimlikle devam.')) {","mevcut ortak kimlikle devam.'))) {"),
 ("const suggestedName = profileStorage.getItem('display-name') || ProfileScope.defaultName();","const suggestedName = profileStorage.getItem('display-name') || (state.capabilities.selfHosted&&state.launchPayload?.quickToken ? await selfHostName() : ProfileScope.defaultName());"),
 ("const accessCode = await requestAccessCode();","const accessCode = hostCode || await requestAccessCode();"),
 ("  await handleLaunchPayload();","  await handleLaunchPayload();\n  if(state.capabilities.selfHosted)await bootstrapSelfHost();"),
 ("async function connectMedia() {","async function connectMedia() {\n  if(state.capabilities?.selfHosted)return connectSelfHost();"),
 ("async function disconnectMedia(explicit=true){","async function disconnectMedia(explicit=true){\n  if(selfHostCall)stopSelfHost();"),
 ("  state.roomStatus = status;","  state.roomStatus = status;\n  if(selfHostCall)try{sameSelfBinding(selfHostCall.binding);}catch{stopSelfHost();}"),
 ("(state.room || mediaConnecting)) await disconnectMedia(false);","(state.room || selfHostCall || mediaConnecting)) await disconnectMedia(false);"),
 ("try { appendChat(JSON.parse(decoder.decode(b64urlToBytes(processed.plaintext))), false, event.senderDeviceId); }","try { const data=JSON.parse(decoder.decode(b64urlToBytes(processed.plaintext))); if(data.type==='p2p-v6'){await selfHostCall?.receive(data,event.senderDeviceId);}else appendChat(data, false, event.senderDeviceId); }"),
 ("function updateControls(){","function updateControls(){\n  if(selfHostCall){selfHostControls(selfHostCall.state());return;}"),
 ("  const payloadHash = await hashPayload(join.commitBytes);\n  await api(ACTION.ROOM_EVENT_APPEND, { eventId, roomId, kind:'mls.commit', epoch:Number(join.epoch),", "  const baseEpoch = await selfHostExternalEpoch(join.commitBytes,info.groupInfo,roomId,Number(state.roomStatus.room.currentEpoch));\n  const payloadHash = await hashPayload(join.commitBytes);\n  const appended=await api(ACTION.ROOM_EVENT_APPEND, { eventId, roomId, kind:'mls.commit', epoch:baseEpoch,"),
 ("      if (entry.type !== 'commit') continue;", "      if (entry.type !== 'commit') continue;\n      if(entry.purpose==='external_join'){const base=await selfHostExternalEpoch(entry.payload,null,entry.roomId);entry.epoch=base;entry.toEpoch=base+1;}"),
 ("      if (Number(latest.room.currentEpoch) >= Number(event.epoch) + 1) {\n        let exported = await rpc('mls.exportGroupInfo', { roomId:event.roomId }).catch(() => null);\n        if (!exported || Number(exported.epoch) < Number(latest.room.currentEpoch)) {\n          const caughtUp = await rpc('mls.processEvent', { roomId:event.roomId, event });\n          if (caughtUp.type !== 'commit' || Number(caughtUp.epoch) !== Number(latest.room.currentEpoch)) throw new Error('Onaylanmış MLS katılım commit’i yerel duruma uygulanamadı.');\n          adoptCursor(event.roomId, caughtUp.cursor);\n          exported = { groupInfoBytes:caughtUp.groupInfoBytes, epoch:Number(caughtUp.epoch) };\n        }\n        const localHash = await hashGroupInfo(exported.groupInfoBytes);\n        if (localHash !== latest.room.groupInfoHash) throw new Error('Onaylanmış katılım sonrası yerel MLS GroupInfo sunucudaki uzlaşma özetiyle eşleşmiyor.');\n        await setCursor(event.roomId, event.sequence);\n        await rpc('inbox.ack', { id:event.id });\n        state.pendingExternalEvent = null;\n        if (state.room) await rotateMediaKey();\n        continue;\n      }","      if (Number(latest.room.currentEpoch) >= Number(event.epoch) + 1) {\n        const targetEpoch=Number(event.epoch)+1;\n        let exported=await rpc('mls.exportGroupInfo',{roomId:event.roomId});\n        const localEpoch=Number(exported.epoch),serverEpoch=Number(latest.room.currentEpoch);\n        const action=KozzyEpochReplay.plan(localEpoch,targetEpoch,serverEpoch);\n        if(action==='apply'){\n          const caughtUp=await rpc('mls.processEvent',{roomId:event.roomId,event});\n          if(caughtUp.type!=='commit'||Number(caughtUp.epoch)!==targetEpoch)throw new Error('MLS commit beklenen sıradaki epoch değerine ilerlemedi.');\n          adoptCursor(event.roomId,caughtUp.cursor);\n          exported={groupInfoBytes:caughtUp.groupInfoBytes,epoch:Number(caughtUp.epoch)};\n        }\n        // A fresh external join has an authenticated snapshot at its join epoch;\n        // commits that precede that snapshot must not be applied to it again.\n        // During catch-up each intermediate commit is authenticated by OpenMLS.\n        // Compare the consensus hash when the local state reaches the current server epoch.\n        if(Number(exported.epoch)===serverEpoch){\n          const localHash=await hashGroupInfo(exported.groupInfoBytes);\n          if(localHash!==latest.room.groupInfoHash)throw new Error('MLS GroupInfo sunucudaki uzlaşma özetiyle eşleşmiyor.');\n        }\n        await setCursor(event.roomId,event.sequence);\n        await rpc('inbox.ack',{id:event.id});\n        state.pendingExternalEvent=null;\n        if(state.room&&Number(exported.epoch)===serverEpoch)await rotateMediaKey();\n        continue;\n      }"),
 ("    try { await pollEvents({ waitMs:20_000, signal:controller.signal }); }\n    finally", "    try { await pollEvents({ waitMs:20_000, signal:controller.signal }); }\n    catch(error){if(generation!==state.eventPollGeneration||controller.signal.aborted)return;toast('Güvenli olay senkronizasyonu yeniden deneniyor: '+error.message,'warning');await new Promise(resolve=>setTimeout(resolve,1500));}\n    finally"),
 ("    const canRead = membershipActive() || ['APPROVED_PENDING_COMMIT','COMMIT_ACCEPTED'].includes(state.roomStatus?.myJoinRequest?.state);", "    const canRead = membershipActive() || (!state.capabilities?.selfHosted && ['APPROVED_PENDING_COMMIT','COMMIT_ACCEPTED'].includes(state.roomStatus?.myJoinRequest?.state));"),
 ("  if (membershipActive() && state.roomStatus.room.cryptoState === 'ACTIVE') await verifyRoomCryptoState(state.roomStatus.room);", "  if (membershipActive() && state.roomStatus.room.cryptoState === 'ACTIVE') {const verified=await verifyRoomCryptoState(state.roomStatus.room,{allowBehind:true});els.chatInput.disabled=!verified;els.chatForm.querySelector('button').disabled=!verified;if(!verified)els.joinRoom.disabled=true;}"),
 ("  if (!text || !membershipActive() || state.roomStatus.room.cryptoState !== 'ACTIVE') return;", "  if (!text || !membershipActive() || state.roomStatus.room.cryptoState !== 'ACTIVE') return;\n  if(state.capabilities?.selfHosted&&!await verifyRoomCryptoState(state.roomStatus.room,{force:true}))return;"),
 ("  const merged = await rpc('mls.mergePending', { roomId, eventId });\n  const groupInfoHash = await hashGroupInfo(merged.groupInfoBytes);","  const joinSequence=KozzyJoinCursor.validate(appended,{eventId,roomId,deviceId:state.identity.deviceId,baseEpoch});\n  const merged = await rpc('mls.mergePending', { roomId, eventId });\n  if(Number(merged.epoch)!==baseEpoch+1)throw Error('MLS üyelik dönemi geçersiz.');\n  await KozzyJoinCursor.initialize({sequence:joinSequence,read:()=>rpc('cursor.get',{roomId}),advance:sequence=>setCursor(roomId,sequence)});\n  const groupInfoHash = await hashGroupInfo(merged.groupInfoBytes);"),
 ("""  await api(ACTION.ROOM_COMMIT_CANDIDATE, { roomId:state.selectedRoom.id, envelopeId:eventId, epoch:Number(merged.epoch), groupInfo:merged.groupInfoBytes, groupInfoHash });
  await api(ACTION.ROOM_COMMIT_CONFIRM, { roomId:state.selectedRoom.id, envelopeId:eventId, epoch:Number(merged.epoch), groupInfoHash });
  await rpc('outbox.ack', { id:eventId });
  await refreshRoom();
}

async function refreshAudioDevices()""","""  const want={roomId:state.selectedRoom.id,envelopeId:eventId,epoch:Number(merged.epoch),groupInfoHash,targetDeviceId:member.deviceId};
  const candidate=await api(ACTION.ROOM_COMMIT_CANDIDATE,{roomId:want.roomId,envelopeId:eventId,epoch:want.epoch,groupInfo:merged.groupInfoBytes,groupInfoHash});
  await NodExRemoval.complete(candidate,want,{confirm:()=>api(ACTION.ROOM_COMMIT_CONFIRM,{roomId:want.roomId,envelopeId:eventId,epoch:want.epoch,groupInfoHash}),readStatus:()=>api(ACTION.ROOM_STATUS,{roomId:want.roomId})});
  await rpc('outbox.ack', { id:eventId });
  await refreshRoom();
}

async function refreshAudioDevices()"""),
 ("""      completed = true;
      controller.abort();
      if (modalAbortController === controller) modalAbortController = null;
      els.modal.close();""","""      completed = true;
      controller.abort();
      // A submit may have opened another dialog while awaiting its handler.
      if (modalAbortController === controller) {
        modalAbortController = null;
        els.modal.close();
      }"""),
 ("""  els.modal.addEventListener('close', () => {
    if (!completed && typeof onCancel === 'function') onCancel();
    controller.abort();
    if (modalAbortController === controller) modalAbortController = null;
    els.modalSubmit.disabled = false;
  }, { once: true, signal: controller.signal });""","""  els.modal.addEventListener('close', () => {
    // close is queued by the browser. An older dialog's close can arrive
    // after a new dialog opens (invite -> copy). Do not abort the new form.
    if (els.modal.open || modalAbortController !== controller) return;
    if (!completed && typeof onCancel === 'function') onCancel();
    controller.abort();
    modalAbortController = null;
    els.modalSubmit.disabled = false;
  }, { signal: controller.signal });"""),
 (oldlink,newlink),
 ("onSubmit:async()=>{ await copyText(link); toast('Bağlantı panoya kopyalandı.'); }","onSubmit:async()=>{ await selfHostCopyInvite(link); toast('Bağlantı panoya kopyalandı.'); }"),
 ("const link="+q+"$"+"{location.origin}$"+"{location.pathname}#enroll=$"+"{secret.token}"+q+";","const link=selfHostInviteLink('enroll',secret.token);"),
 ("const link = "+q+"$"+"{location.origin}$"+"{location.pathname}#invite=$"+"{encodeSharePayload(payload)}"+q+";","const link = selfHostInviteLink('invite',encodeSharePayload(payload));"),
])
app=root/'public/app.js'
s=app.read_text(encoding='utf8')+'\n'+Path('selfhost/linux-audio.js').read_text(encoding='utf8')+'\n'+Path('selfhost/noise.js').read_text(encoding='utf8')+'\n'+Path('selfhost/network-policy.js').read_text(encoding='utf8')+'\n'+Path('selfhost/video-policy.js').read_text(encoding='utf8')+'\n'+Path('selfhost/quality.js').read_text(encoding='utf8')+'\n'+Path('selfhost/p2p.js').read_text(encoding='utf8')+'\n'+Path('selfhost/join-cursor.js').read_text(encoding='utf8')+'\n'+Path('selfhost/epoch-replay.js').read_text(encoding='utf8')+'\n'+Path('selfhost/external-epoch.js').read_text(encoding='utf8')+'\n'+Path('selfhost/removal-confirm.js').read_text(encoding='utf8')+'\n'+Path('selfhost/invite-link.js').read_text(encoding='utf8')+'\n'+Path('selfhost/overlay.js').read_text(encoding='utf8')
app.write_text(s,encoding='utf8')
desktop=root/'desktop'
shutil.copyfile('selfhost/system-audio-worklet.js',root/'public/vendor/v6-system-audio.js')
for f in ('host-main.cjs','tunnel.cjs','native-preload.cjs','native-media.cjs','invite-clipboard.cjs'):shutil.copyfile(Path('selfhost')/f,desktop/f)
pkg=desktop/'package.json';data=json.loads(pkg.read_text());data.update(name='kozzychat-selfhost',productName='NodEx',version='6.0.2',main='host-main.cjs');pkg.write_text(json.dumps(data,indent=2))
shutil.copyfile('selfhost/build-deb.sh',desktop/'build-deb.sh')
p=desktop/'windows-installer.iss';s=p.read_text().replace('AppId=KozzyChat.Desktop','AppId=KozzyChat.SelfHosted').replace('AppName=KozzyChat\n','AppName=NodEx\n').replace('AppVersion=5.0.0-beta.8','AppVersion=6.0.2').replace('Programs\\KozzyChat','Programs\\KozzyChat-SelfHosted').replace('DefaultGroupName=KozzyChat','DefaultGroupName=NodEx').replace('kozzychat-5.0.0-beta.8-win-x64-setup','NodEx-6.0.2-Windows-x64-setup');p.write_text(s)

# Brand only human-visible HTML and installer labels. Keep protocol, AppId, executable and storage identifiers stable.
import re
for html in (root/'public').glob('*.html'):
 s=html.read_text(encoding='utf8')
 s=re.sub(r'>([^<>]*KozzyChat[^<>]*)<',lambda m:'>'+m.group(1).replace('KozzyChat','NodEx')+'<',s)
 s=re.sub(r'((?:alt|title|aria-label)\s*=\s*["\'])([^"\']*KozzyChat[^"\']*)(["\'])',lambda m:m.group(1)+m.group(2).replace('KozzyChat','NodEx')+m.group(3),s)
 html.write_text(s,encoding='utf8')
p=desktop/'windows-installer.iss';s=p.read_text(encoding='utf8')
s=re.sub(r'(?m)^(AppPublisher=)KozzyChat$',r'\g<1>NodEx',s)
s=re.sub(r'(?m)^(Name:\s*"[^"\r\n]*)KozzyChat(?=[^"\r\n]*";)',r'\g<1>NodEx',s)
p.write_text(s,encoding='utf8')
assert 'AppName=NodEx' in s and 'AppId=KozzyChat.SelfHosted' in s

# A visible, named input is required for keyboard/screen-reader use and native CI UI automation.
edit('public/index.html',[("<input id=\"chat-input\" maxlength=", "<input id=\"chat-input\" aria-label=\"Mesaj yaz\" maxlength=")])

# V6 uses its WebRTC mesh. Load the legacy transport only if that path is selected.
p=root/'public/app.js'
s=p.read_text(encoding='utf8')
provider=s[s.index('class MlsParticipantKeyProvider'):s.index('function storedBoolean')]
s=s.replace(provider,'').replace('const LK = window.LivekitClient;', 'let LK;')
s=s.replace('  const keyProvider = new MlsParticipantKeyProvider();',
 """  await import('/vendor/livekit-client.2.20.0.umd.js');
  LK = window.LivekitClient;
  stillSelected();
"""+provider+'  const keyProvider = new MlsParticipantKeyProvider();')
start=s.index('async function sendChat(event)')
s=s[:start]+Path('selfhost/send-chat.js').read_text()+s[s.index('function appendChat(',start):]
p.write_text(s+'\n'+Path('selfhost/room-controls.js').read_text(),encoding='utf8')
edit('public/app.js',[
 ("clearLaunchHash(); state.launchPayload = null;\n    await refreshGroups();\n    await selectGroup(claim.groupId);",
  "clearLaunchHash(); state.launchPayload = null;\n    if(!state.groups.some(g=>g.id===claim.groupId))await refreshGroups();\n    await selectGroup(claim.groupId);"),
])
edit('public/index.html',[
 ('  <script src="/vendor/livekit-client.2.20.0.umd.js"></script>',''),
 ('<title>NodEx V5 Beta 8</title>','<title>NodEx</title>'),
 ('aria-hidden="true">K</div>','aria-hidden="true">N</div>'),
 ('class="profile-icon">KC','class="profile-icon">N'),
 ('<p class="eyebrow">MLS + LIVEKIT E2EE</p>',''),
 ('Soldan bir grup ve oda seç.', 'Bir grup ve oda seç.'),
 ('<div id="room-view" class="hidden">','<div id="room-view" class="hidden" data-pane="chat">'),
 ('<section id="pending-box"', '''<nav class="room-switch" aria-label="Oda görünümü">
          <button type="button" data-show-pane="chat" aria-pressed="true">Sohbet</button>
          <button type="button" data-show-pane="call" aria-pressed="false">Görüşme</button>
        </nav>
        <section id="pending-box"'''),
 ('<button id="camera-toggle"', '<button id="hold-to-talk" type="button" hidden>Basılı tutarak konuş</button>\n            <button id="camera-toggle"'),
 ('<form id="chat-form"', '<small id="chat-send-status" role="status"></small>\n            <form id="chat-form"'),
])
p=root/'public/styles.css'
with p.open('a',encoding='utf8') as css: css.write('\n'+Path('selfhost/room.css').read_text())
shutil.copyfile('selfhost/startup.html', desktop/'startup.html')
