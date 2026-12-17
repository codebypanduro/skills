#!/usr/bin/env bash
# Prints a QR code for an Expo dev-client server as plain text (paste it in a code block in chat),
# and saves it as a PNG. Usage: qr.sh <app slug> <https Metro URL> [png path]
set -euo pipefail
slug=$1 url=$2 png=${3:-}
enc=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$url")
link="exp+${slug}://expo-development-client/?url=${enc}"
cache=${XDG_CACHE_HOME:-$HOME/.cache}/test-checklist-qr
[ -d "$cache/node_modules/qrcode" ] || (mkdir -p "$cache" && npm i -s --prefix "$cache" qrcode >/dev/null 2>&1)
NODE_PATH="$cache/node_modules" node -e '
const q = require("qrcode"), [link, png] = process.argv.slice(1);
q.toString(link, { type: "utf8", errorCorrectionLevel: "L" }, (e, s) => { if (e) throw e; console.log(s); console.log(link); });
if (png) q.toFile(png, link, { width: 400 }, (e) => { if (e) throw e; });
' "$link" "$png"
