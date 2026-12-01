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
edit('server.js',[
 ("const APP_VERSION = '5.0.0-beta.8';","const APP_VERSION = '6.0.0-rc.1';"),
 ("connectSrc: [\"'self'\", livekitConnectSource(config)],","connectSrc: [\"'self'\"],"),
 ("camera=(self), microphone=(self)","camera=(), microphone=(self), speaker-selection=(self)"),
 ("res.json({ ok: true, version: APP_VERSION })","res.json({ ok: true, version: APP_VERSION, selfHostInstance:config.selfHostInstance })"),
 ("    if (!roomService) return res.status(503)","    if(config.selfHostInstance)return res.json({ok:true,version:APP_VERSION,selfHosted:true});\n    if (!roomService) return res.status(503)"),
 ("    mediaActive: !!roomService,","    mediaActive: !!config.selfHostInstance,\n    selfHosted:!!config.selfHostInstance,\n    publicOrigin:config.publicOrigin,"),
 ("maxAge: '1h', etag: true","maxAge: 0, etag: true"),
])
q=chr(96)
oldlink="const link = "+q+"$"+"{location.origin}$"+"{location.pathname}#quick=$"+"{secret.token}"+q+";"
newlink="const link = "+q+"$"+"{state.capabilities.publicOrigin||location.origin}/#quick=$"+"{secret.token}"+q+";"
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
 (oldlink,newlink),
])
app=root/'public/app.js'
s=app.read_text(encoding='utf8')+'\n'+Path('selfhost/linux-audio.js').read_text(encoding='utf8')+'\n'+Path('selfhost/noise.js').read_text(encoding='utf8')+'\n'+Path('selfhost/quality.js').read_text(encoding='utf8')+'\n'+Path('selfhost/p2p.js').read_text(encoding='utf8')+'\n'+Path('selfhost/overlay.js').read_text(encoding='utf8')
app.write_text(s,encoding='utf8')
desktop=root/'desktop'
shutil.copyfile('selfhost/system-audio-worklet.js',root/'public/vendor/v6-system-audio.js')
for f in ('host-main.cjs','tunnel.cjs','native-preload.cjs','native-media.cjs'):shutil.copyfile(Path('selfhost')/f,desktop/f)
pkg=desktop/'package.json';data=json.loads(pkg.read_text());data.update(name='kozzychat-selfhost',productName='KozzyChat Self-Hosted',version='6.0.0-rc.1',main='host-main.cjs');pkg.write_text(json.dumps(data,indent=2))
p=desktop/'build-deb.sh';s=p.read_text().replace('kozzychat_5.0.0~beta.8','kozzychat-selfhost_6.0.0~rc.1').replace('/opt/kozzychat','/opt/kozzychat-selfhost').replace('/usr/bin/kozzychat','/usr/bin/kozzychat-selfhost').replace('/usr/share/doc/kozzychat','/usr/share/doc/kozzychat-selfhost').replace('/kozzychat.desktop','/kozzychat-selfhost.desktop').replace('Package: kozzychat','Package: kozzychat-selfhost').replace('Version: 5.0.0~beta.8','Version: 6.0.0~rc.1').replace('Name=KozzyChat\n','Name=KozzyChat Self-Hosted\n').replace('Icon=kozzychat','Icon=kozzychat-selfhost').replace('/kozzychat.svg','/kozzychat-selfhost.svg')
s=s.replace('Priority: optional\n','Priority: optional\nDepends: libgtk-3-0t64 | libgtk-3-0, libnss3, libasound2t64 | libasound2, libgbm1, libx11-xcb1, libxkbcommon0, libdrm2, apparmor, pulseaudio-utils, libx11-6\n')
anchor='mkdir -p -- "$(dirname -- "$out")"'
assert s.count(anchor)==1
s=s.replace(anchor,'''mkdir -p "$stage/etc/apparmor.d"
cat > "$stage/etc/apparmor.d/kozzychat-selfhost" <<'PROFILE'
abi <abi/4.0>,
include <tunables/global>
/opt/kozzychat-selfhost/KozzyChat flags=(unconfined) {
  userns,
  include if exists <local/kozzychat-selfhost>
}
PROFILE
cat > "$stage/DEBIAN/postinst" <<'POST'
#!/bin/sh
set -e
if [ "$1" = configure ] && [ -r /sys/module/apparmor/parameters/enabled ] && [ "$(cat /sys/module/apparmor/parameters/enabled)" = Y ]; then
  apparmor_parser -r /etc/apparmor.d/kozzychat-selfhost
fi
POST
chmod 755 "$stage/DEBIAN/postinst"
'''+anchor);p.write_text(s)
p=desktop/'windows-installer.iss';s=p.read_text().replace('AppId=KozzyChat.Desktop','AppId=KozzyChat.SelfHosted').replace('AppName=KozzyChat\n','AppName=KozzyChat Self-Hosted\n').replace('AppVersion=5.0.0-beta.8','AppVersion=6.0.0-rc.1').replace('Programs\\KozzyChat','Programs\\KozzyChat-SelfHosted').replace('DefaultGroupName=KozzyChat','DefaultGroupName=KozzyChat Self-Hosted').replace('kozzychat-5.0.0-beta.8-win-x64-setup','kozzychat-selfhost-6.0.0-rc.1-win-x64-setup');p.write_text(s)
