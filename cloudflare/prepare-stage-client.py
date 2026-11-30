"""Only stage-client UI, never applied to the regular release packages."""
from pathlib import Path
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
p.write_text(s,encoding='utf8')
