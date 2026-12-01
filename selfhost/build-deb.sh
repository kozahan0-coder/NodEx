#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
dist=../desktop-dist
src="$dist/KozzyChat-linux-x64"
stage="$(mktemp -d)"
trap 'rm -rf -- "$stage"' EXIT
app="$stage/opt/kozzychat-selfhost"
mkdir -p "$app" "$stage/DEBIAN" "$stage/usr/bin" "$stage/usr/share/applications" "$stage/etc/apparmor.d"
cp -a "$src/." "$app/"
# mktemp starts at 0700; archive root and public directories must be traversable.
chmod 755 "$stage" "$stage/opt" "$app" "$stage/usr" "$stage/usr/bin" "$stage/usr/share" "$stage/usr/share/applications" "$stage/etc" "$stage/etc/apparmor.d" "$app/resources" "$app/resources/host-runtime"
chmod 755 "$app/KozzyChat" "$app/resources/host-runtime/kozzy-ptt" "$app/resources/host-runtime/cloudflared"
test -x "$app/KozzyChat"
test -x "$app/resources/host-runtime/kozzy-ptt"
test -x "$app/resources/host-runtime/cloudflared"
chmod 4755 "$app/chrome-sandbox"
cat > "$stage/usr/bin/kozzychat-selfhost" <<'LAUNCH'
#!/bin/sh
exec /opt/kozzychat-selfhost/KozzyChat "$@"
LAUNCH
chmod 755 "$stage/usr/bin/kozzychat-selfhost"
cat > "$stage/usr/share/applications/io.kozzychat.SelfHosted.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=KozzyChat Self-Hosted
Exec=/usr/bin/kozzychat-selfhost
Icon=applications-internet
Terminal=false
Categories=Network;Chat;
DESKTOP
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
cat > "$stage/DEBIAN/prerm" <<'PRE'
#!/bin/sh
set -e
if [ "$1" = remove ] && [ -r /sys/module/apparmor/parameters/enabled ] && [ "$(cat /sys/module/apparmor/parameters/enabled)" = Y ]; then
  apparmor_parser -R /etc/apparmor.d/kozzychat-selfhost
fi
PRE
chmod 755 "$stage/DEBIAN/postinst" "$stage/DEBIAN/prerm"
size=$(du -sk "$stage" | cut -f1)
cat > "$stage/DEBIAN/control" <<CONTROL
Package: kozzychat-selfhost
Version: 6.0.0~rc.3
Architecture: amd64
Maintainer: KozzyChat
Section: net
Priority: optional
Installed-Size: $size
Depends: libgtk-3-0t64 | libgtk-3-0, libnss3, libasound2t64 | libasound2, libgbm1, libx11-xcb1, libxkbcommon0, libdrm2, apparmor, pulseaudio-utils, libx11-6, python3, python3-dbus, python3-gi, xdg-desktop-portal
Description: Self-hosted encrypted chat and WebRTC media
CONTROL
dpkg-deb --root-owner-group --build "$stage" "$dist/kozzychat-selfhost_6.0.0~rc.3_amd64.deb"
