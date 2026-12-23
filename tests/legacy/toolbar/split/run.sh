#!/usr/bin/env bash
# Linux x64, clean private test copy. Same offline launch as tests/toolbar.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../.."
test -f desktop/resources/default/app.html
test -f desktop/resources/default/inline-scanner.js
test -x "${ELECTRON_OVERRIDE_DIST_PATH:?Use verified Electron 33.4.11}/electron"
home=$(mktemp -d "${TMPDIR:?Use a private test directory}/split-XXXXXX")
unset DBUS_SESSION_BUS_ADDRESS WAYLAND_DISPLAY
export NO_AT_BRIDGE=1 LANG=C.UTF-8 LANGUAGE=zh_TW
export npm_config_offline=true npm_config_audit=false npm_config_update_notifier=false
export HOME="$home" TMPDIR="$home" XDG_RUNTIME_DIR="$home" XDG_CONFIG_HOME="$home/config"
export XDG_CACHE_HOME="$home/.cache" EKDELTA_USER_DATA="$home/user"
export NODE_OPTIONS="--require=\"$PWD/tests/toolbar/split/electron.cjs\""
cd desktop
python3 -I ../tests/fast-input/offline.py timeout -k 3 120 npm start -- \
  --lang=zh-TW --force-device-scale-factor=1 --disable-gpu \
  --disable-background-networking --disable-component-update --disable-sync \
  --disable-extensions --ozone-platform=headless --headless \
  --ozone-override-screen-size=1680,1024 --enable-logging=stderr
