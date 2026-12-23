#!/usr/bin/env bash
# Linux x64, Electron 33.4.11, prebuilt clean copy only. No network or package downloads.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
root="$PWD"
test -f desktop/resources/default/app.html
test -f desktop/resources/default/inline-scanner.js
: "${TMPDIR:?Point TMPDIR at a private test directory}"
: "${ELECTRON_OVERRIDE_DIST_PATH:?Use the verified Electron distribution}"
test -x "$ELECTRON_OVERRIDE_DIST_PATH/electron"
unset DBUS_SESSION_BUS_ADDRESS WAYLAND_DISPLAY
export NO_AT_BRIDGE=1 LANG=C.UTF-8 LANGUAGE=zh_TW
export npm_config_offline=true npm_config_audit=false npm_config_update_notifier=false
for width in 1200 1440; do
  (
    home=$(mktemp -d "$TMPDIR/toolbar-$width.XXXXXX")
    export HOME="$home" TMPDIR="$home" XDG_RUNTIME_DIR="$home" XDG_CONFIG_HOME="$home/config"
    export XDG_CACHE_HOME="$home/.cache" EKDELTA_USER_DATA="$home/user"
    export NODE_OPTIONS="--require=\"$root/tests/toolbar/electron.cjs\"" SHOT_WIDTH="$width"
    cd desktop
    python3 -I ../tests/fast-input/offline.py timeout -k 3 180 npm start -- \
      --lang=zh-TW --force-device-scale-factor=1 --disable-gpu \
      --disable-background-networking --disable-component-update --disable-sync \
      --disable-extensions --ozone-platform=headless --headless \
      --ozone-override-screen-size=1680,1024 --enable-logging=stderr
  )
done
