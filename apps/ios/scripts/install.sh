#!/bin/sh
set -e
cd "$(dirname "$0")/.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

team="${APPLE_TEAM_ID:-$(defaults read com.apple.dt.Xcode IDEProvisioningTeamByIdentifier 2>/dev/null | sed -n 's/.*teamID = \([A-Z0-9]*\);.*/\1/p' | head -1)}"
if [ -z "$team" ]; then
  echo "Inicia sesión con tu Apple ID en Xcode > Settings > Accounts."
  exit 1
fi

devices="$(mktemp)"
trap 'rm -f "$devices"' EXIT
xcrun devicectl list devices --json-output "$devices" >/dev/null
device="$(python3 -c '
import json, sys
found = json.load(open(sys.argv[1]))["result"]["devices"]
phones = [d for d in found if d["hardwareProperties"].get("deviceType") == "iPhone" and d["connectionProperties"].get("pairingState") == "paired"]
print(phones[0]["identifier"] if phones else "")
' "$devices")"
if [ -z "$device" ]; then
  echo "Conecta el iPhone por cable, desbloquéalo y pulsa Confiar."
  exit 1
fi

sh scripts/build.sh DEVELOPMENT_TEAM="$team" -allowProvisioningUpdates -allowProvisioningDeviceRegistration
xcrun devicectl device install app --device "$device" build/Release-iphoneos/App.app
