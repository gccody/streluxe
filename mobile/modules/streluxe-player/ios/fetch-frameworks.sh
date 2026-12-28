#!/bin/sh
# Downloads the mpv and FFmpeg builds that frameworks.txt pins, checks them, and drops the slices an
# iPhone app never uses. Runs by itself on `pod install`; what is already there is left alone.
set -eu
cd "$(dirname "$0")"
mkdir -p Frameworks

fetch() {
  name=$1 url=$2 sum=$3
  [ "$(cat "Frameworks/$name.sum" 2>/dev/null)" = "$sum" ] && return 0
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  curl -fsSL --retry 3 -o "$work/a.zip" "$url"
  [ "$(shasum -a 256 "$work/a.zip" | cut -d' ' -f1)" = "$sum" ] || { echo "$name: wrong checksum" >&2; exit 1; }
  unzip -q "$work/a.zip" -d "$work/out"
  found=$(find "$work/out" -maxdepth 3 -name '*.xcframework' -type d | head -n 1)
  [ -n "$found" ] || { echo "$name: no framework inside" >&2; exit 1; }
  rm -rf "Frameworks/$name.xcframework"
  mv "$found" "Frameworks/$name.xcframework"
  python3 - "Frameworks/$name.xcframework" <<'PY'
import plistlib, shutil, sys
from pathlib import Path
root = Path(sys.argv[1])
info = root / "Info.plist"
data = plistlib.loads(info.read_bytes())
keep = [s for s in data["AvailableLibraries"] if s["SupportedPlatform"] == "ios" and s.get("SupportedPlatformVariant") != "maccatalyst"]
for library in data["AvailableLibraries"]:
    if library not in keep:
        shutil.rmtree(root / library["LibraryIdentifier"])
data["AvailableLibraries"] = keep
info.write_bytes(plistlib.dumps(data))
PY
  echo "$sum" > "Frameworks/$name.sum"
}

# A few at a time; each line is "name url sha256".
if [ $# -eq 3 ]; then
  fetch "$1" "$2" "$3"
else
  xargs -P 6 -n 3 sh ./fetch-frameworks.sh < frameworks.txt
  echo "mpv is ready."
fi
