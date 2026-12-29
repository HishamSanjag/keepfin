#!/bin/bash
# Installs Keepfin from its disk image the way a person does, opens it from Applications and checks that it stays open
# and quits when asked:  bash scripts/test/smoke-mac-install.sh <dmg> [folder for a picture of the screen]
set -euo pipefail
dmg="$1"
shots="${2:-}"
mount=$(mktemp -d)
hdiutil attach "$dmg" -nobrowse -readonly -mountpoint "$mount"
test -d "$mount/Keepfin.app"
test -L "$mount/Applications" # the arrow target people drag the app onto
rm -rf /Applications/Keepfin.app
ditto "$mount/Keepfin.app" /Applications/Keepfin.app
hdiutil detach "$mount"

codesign --verify --deep --strict /Applications/Keepfin.app
# the app installs only engines whose checksum is the one recorded when they were fetched
node -e '
const fs = require("fs"), dir = "/Applications/Keepfin.app/Contents/Resources/tools/"
const tools = JSON.parse(fs.readFileSync(dir + "tools.json", "utf8"))
if (!tools["yt-dlp"]) throw new Error("the download engine is not in the app")
for (const [name, tool] of Object.entries(tools)) {
  const sum = require("crypto").createHash("sha256").update(fs.readFileSync(dir + tool.file)).digest("hex")
  if (sum !== tool.sha256) throw new Error(name + " was changed after it was fetched")
}'
plist=/Applications/Keepfin.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' -c 'Print :LSMinimumSystemVersion' -c 'Print :NSLocalNetworkUsageDescription' "$plist"
lipo -archs /Applications/Keepfin.app/Contents/MacOS/Keepfin

open -a /Applications/Keepfin.app
running() { pgrep -f '/Applications/Keepfin.app/Contents/MacOS/Keepfin' > /dev/null; }
for _ in $(seq 30); do running && break; sleep 1; done
sleep 15
running || { echo "Keepfin did not stay open" >&2; exit 1; }
if [ -n "$shots" ]; then mkdir -p "$shots" && screencapture -x "$shots/desktop.png" || echo "no picture of the screen on this runner"; fi

osascript -e 'tell application "Keepfin" to quit' || true
for _ in $(seq 20); do running || break; sleep 1; done
if running; then echo "Keepfin did not quit when asked" >&2; exit 1; fi
echo "PASS: installed from the disk image, opened, and quit"
