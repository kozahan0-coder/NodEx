from pathlib import Path
import json, shutil
root=Path('source/kozzychat-v5.0.0-beta.8')
desktop=root/'desktop'
for f in ('stage-main.cjs','stage-config.cjs','stage-transport.cjs'):
    shutil.copyfile(Path('cloudflare')/f,desktop/f)
p=desktop/'package.json'
data=json.loads(p.read_text())
data.update(name='kozzychat-cloudflare-preview',productName='KozzyChat Cloudflare Preview',version='5.0.0-cloudflare.preview.1',main='stage-main.cjs')
p.write_text(json.dumps(data,indent=2)+'\n')
p=desktop/'build-deb.sh'
s=p.read_text()
s=s.replace('kozzychat_5.0.0~beta.8','kozzychat-cloudflare-preview_5.0.0~cloudflare.preview.1').replace('/opt/kozzychat','/opt/kozzychat-cloudflare-preview').replace('/usr/bin/kozzychat','/usr/bin/kozzychat-cloudflare-preview').replace('/usr/share/doc/kozzychat','/usr/share/doc/kozzychat-cloudflare-preview').replace('/kozzychat.desktop','/kozzychat-cloudflare-preview.desktop').replace('Package: kozzychat','Package: kozzychat-cloudflare-preview').replace('Version: 5.0.0~beta.8','Version: 5.0.0~cloudflare.preview.1').replace('Name=KozzyChat\n','Name=KozzyChat Cloudflare Preview\n').replace('Icon=kozzychat','Icon=kozzychat-cloudflare-preview').replace('/kozzychat.svg','/kozzychat-cloudflare-preview.svg')
p.write_text(s)
p=desktop/'windows-installer.iss'
s=p.read_text().replace('AppId=KozzyChat.Desktop','AppId=KozzyChat.CloudflarePreview').replace('AppName=KozzyChat\n','AppName=KozzyChat Cloudflare Preview\n').replace('AppVersion=5.0.0-beta.8','AppVersion=5.0.0-cloudflare.preview.1').replace('Programs\\KozzyChat','Programs\\KozzyChat-Cloudflare-Preview').replace('DefaultGroupName=KozzyChat','DefaultGroupName=KozzyChat Cloudflare Preview').replace('kozzychat-5.0.0-beta.8-win-x64-setup','kozzychat-cloudflare-preview-win-x64-setup').replace('Name: "{group}\\KozzyChat"','Name: "{group}\\KozzyChat Cloudflare Preview"')
p.write_text(s)
