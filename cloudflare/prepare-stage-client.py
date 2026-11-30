"""Only stage-client UI, never applied to the regular release packages."""
from pathlib import Path
import shutil
root=Path('source/kozzychat-v5.0.0-beta.8')
p=root/'public/app.js'
s=p.read_text(encoding='utf8')
def replace(a,b):
 global s
 assert s.count(a)==1,a
 s=s.replace(a,b)
replace("  state.launchPayload = readLaunchPayload();", """  if(state.capabilities.mode!=='private-staging'||state.capabilities.backend!=='cloudflare-durable-object'||state.capabilities.mediaActive!==false||state.capabilities.pollingMode!=='bounded-short-poll')throw new Error('Bu deneme yalnız Cloudflare sohbet sunucusuna bağlanabilir.');
  state.launchPayload = readLaunchPayload();""")
replace('async function connectMedia() {','''async function connectMedia() {
  if(state.capabilities?.backend==='cloudflare-durable-object'&&state.capabilities?.mediaActive===true)return connectCloudflareMedia();
  if(state.capabilities?.mediaActive===false){
    els.mediaStatus.textContent='Cloudflare özel deneme · Ses ve ekran paylaşımı henüz kapalı';
    return;
  }''')
replace("  renderPendingBox(pendingCommit, myJoinRequest);","""  if(state.capabilities.mediaActive===false && myMembership?.state==='ACTIVE'){
    els.joinRoom.disabled=true;els.joinRoom.textContent='Sohbet üyeliği etkin';
    els.mediaStatus.textContent='Cloudflare özel deneme · Yalnız şifreli sohbet';
    for(const b of [els.mic,els.ptt,els.camera,els.screen,els.renewMedia,els.leaveMedia])b.disabled=true;
  }
  renderPendingBox(pendingCommit, myJoinRequest);""")
replace('    try { await pollEvents({ waitMs:20_000, signal:controller.signal }); }','    try { await pollEvents({ waitMs:0, signal:controller.signal }); }')
replace('    finally { if (state.eventPollAbort === controller) state.eventPollAbort = null; }','''    finally { if (state.eventPollAbort === controller) state.eventPollAbort = null; }
    // Durable Objects currently returns immediately. Bound request volume and
    // avoid an unbounded busy loop. No retry of a mutating signed command.
    await new Promise(resolve=>setTimeout(resolve,4000));''')
replace("  }), 3000);\n  approvePreauthorizedCommits().catch(() => {});","  }), 6000);\n  approvePreauthorizedCommits().catch(() => {});")
replace('  eventPollLoop(generation).catch((error)', '  eventPollLoop(generation).catch((error)')
replace('async function disconnectMedia(explicit=true){','async function disconnectMedia(explicit=true){\n  stopCloudflareMedia("Görüşme kapatıldı");')
replace("  state.roomStatus = status;","  state.roomStatus = status;\n  if(state.cfMedia){try{state.cfAssertBinding?.();}catch{stopCloudflareMedia('MLS üyeliği değişti');}}")
replace("event.kind === 'mls.commit' && (state.room || mediaConnecting)","event.kind === 'mls.commit' && (state.room || state.cfMedia || mediaConnecting)")
replace("  if (state.room && !enabled)","  if ((state.room || state.cfMedia) && !enabled)")
replace("state.capabilities.mediaActive!==false","(state.capabilities.mediaActive!==false && !(state.capabilities.mediaActive===true&&state.capabilities.realtimeProtocol===1))")
replace('function updateControls(){','function updateControls(){\n  if(state.cfMedia)return;')
replace("(state.room ? 'Görüşmedesin' : 'Görüşmeye bağlan')","((state.room||state.cfMedia) ? 'Görüşmedesin' : 'Görüşmeye bağlan')")
s=s+"\n"+Path('cloudflare/realtime-overlay.js').read_text(encoding='utf8')
p.write_text(s,encoding='utf8')

# Local cryptographic worker integration. Production media remains disabled.
for name in ('media-descriptor.mjs','realtime-ui.mjs','realtime-client.mjs','frame-crypto.mjs','signed-frame.mjs','frame-transform-worker.mjs'):
 shutil.copyfile(Path('cloudflare')/name,root/'public'/name)
p=root/'public/crypto-worker.js'
s=p.read_text(encoding='utf8')
s="import {sealMediaDescriptor,openMediaDescriptor} from './media-descriptor.mjs';\n"+s
anchor="    case 'mls.exportFrameKey': return mlsExportFrameKey(params.roomId);"
assert s.count(anchor)==1
s=s.replace(anchor,anchor+"""
    case 'media.sealDescriptor':
    case 'media.openDescriptor': {
      const identity=await ensureIdentity();
      const binding=params.binding;
      const info=await mlsExportGroupInfo(binding.roomId);
      if(Number(info.epoch)!==binding.epoch||await hashBase64url(globalThis.KozzyGroupInfoState.consensusBytes(base64urlToBytes(info.groupInfoBytes)))!==binding.groupInfoHash)throw new Error('MLS binding mismatch');
      const frame=await mlsExportFrameKey(binding.roomId);
      if(Number(frame.epoch)!==binding.epoch)throw new Error('MLS epoch changed');
      const frameKey=base64urlToBytes(frame.frameKeyBytes);
      try{
        if(method==='media.sealDescriptor')return await sealMediaDescriptor({frameKey,binding,context:params.context,publicKey:params.publicKey,identity,sign:b=>crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},identity.authPrivateKey,b)});
        return await openMediaDescriptor({frameKey,binding,descriptor:params.descriptor,expectedDeviceId:params.expectedDeviceId,activeDeviceIds:params.activeDeviceIds});
      }finally{frameKey.fill(0);}
    }""")
p.write_text(s,encoding='utf8')
p=root/'desktop/policy.cjs'
s=p.read_text(encoding='utf8')
anchor="'/crypto-worker.js':'crypto-worker.js',"
assert s.count(anchor)==1
p.write_text(s.replace(anchor,anchor+''.join("'/"+name+"':'"+name+"'," for name in ('media-descriptor.mjs','realtime-ui.mjs','realtime-client.mjs','frame-crypto.mjs','signed-frame.mjs','frame-transform-worker.mjs'))),encoding='utf8')
