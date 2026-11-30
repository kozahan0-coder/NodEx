from pathlib import Path
import json, shutil
root=Path('source/kozzychat-v5.0.0-beta.8')
desktop=root/'desktop'
for f in ('stage-main.cjs','stage-config.cjs','stage-transport.cjs','media-permissions.cjs','worker-dns.cjs'):
    shutil.copyfile(Path('cloudflare')/f,desktop/f)
p=desktop/'package.json'
data=json.loads(p.read_text())
data.update(name='kozzychat-cloudflare-preview',productName='KozzyChat Cloudflare Preview',version='5.0.0',main='stage-main.cjs')
p.write_text(json.dumps(data,indent=2)+'\n')
p=desktop/'build-deb.sh'
s=p.read_text()
s=s.replace('kozzychat_5.0.0~beta.8','kozzychat-cloudflare-preview_5.0.0~cloudflare.preview.1').replace('/opt/kozzychat','/opt/kozzychat-cloudflare-preview').replace('/usr/bin/kozzychat','/usr/bin/kozzychat-cloudflare-preview').replace('/usr/share/doc/kozzychat','/usr/share/doc/kozzychat-cloudflare-preview').replace('/kozzychat.desktop','/kozzychat-cloudflare-preview.desktop').replace('Package: kozzychat','Package: kozzychat-cloudflare-preview').replace('Version: 5.0.0~beta.8','Version: 5.0.0~cloudflare.preview.1').replace('Name=KozzyChat\n','Name=KozzyChat Cloudflare Preview\n').replace('Icon=kozzychat','Icon=kozzychat-cloudflare-preview').replace('/kozzychat.svg','/kozzychat-cloudflare-preview.svg')
s=s.replace('Priority: optional\n','Priority: optional\nDepends: libgtk-3-0t64 | libgtk-3-0, libnss3, libasound2t64 | libasound2, libgbm1, libx11-xcb1, libxkbcommon0, libdrm2, libsecret-1-0, apparmor\nRecommends: gnome-keyring\n')
# Ubuntu 24.04 supports per-executable userns permission, without turning off Chromium's sandbox.
# No SUID or global kernel setting changes. The binary and profile are root-owned by dpkg.
anchor='mkdir -p -- "$(dirname -- "$out")"'
assert s.count(anchor)==1
s=s.replace(anchor,'''mkdir -p "$stage/etc/apparmor.d"
cat > "$stage/etc/apparmor.d/kozzychat-cloudflare-preview" <<'PROFILE'
abi <abi/4.0>,
include <tunables/global>
/opt/kozzychat-cloudflare-preview/KozzyChat flags=(unconfined) {
  userns,
  include if exists <local/kozzychat-cloudflare-preview>
}
PROFILE
cat > "$stage/DEBIAN/postinst" <<'POST'
#!/bin/sh
set -e
if [ "$1" = configure ] && [ -r /sys/module/apparmor/parameters/enabled ] && [ "$(cat /sys/module/apparmor/parameters/enabled)" = Y ]; then
  apparmor_parser -r /etc/apparmor.d/kozzychat-cloudflare-preview
fi
POST
cat > "$stage/DEBIAN/prerm" <<'PRE'
#!/bin/sh
set -e
if [ "$1" = remove ] && [ -r /sys/module/apparmor/parameters/enabled ] && [ "$(cat /sys/module/apparmor/parameters/enabled)" = Y ]; then
  apparmor_parser -R /etc/apparmor.d/kozzychat-cloudflare-preview
fi
PRE
chmod 755 "$stage/DEBIAN/postinst" "$stage/DEBIAN/prerm"
'''+anchor)
p.write_text(s)
p=desktop/'windows-installer.iss'
s=p.read_text().replace('AppId=KozzyChat.Desktop','AppId=KozzyChat.CloudflarePreview').replace('AppName=KozzyChat\n','AppName=KozzyChat Cloudflare Preview\n').replace('AppVersion=5.0.0-beta.8','AppVersion=5.0.0').replace('Programs\\KozzyChat','Programs\\KozzyChat-Cloudflare-Preview').replace('DefaultGroupName=KozzyChat','DefaultGroupName=KozzyChat Cloudflare Preview').replace('kozzychat-5.0.0-beta.8-win-x64-setup','kozzychat-cloudflare-preview-win-x64-setup').replace('Name: "{group}\\KozzyChat"','Name: "{group}\\KozzyChat Cloudflare Preview"')
p.write_text(s)
