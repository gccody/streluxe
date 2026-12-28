#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p out
stage=$(mktemp -d "$PWD/out/build.XXXXXXXX")
trap 'rm -r -- "$stage"' EXIT
mkdir "$stage/images"
# Use the same mark as the web app, letterboxed for Roku's tile and splash sizes.
image() {
    ffmpeg -nostdin -loglevel error -i ../../assets/icon-512.png \
        -vf "scale=$2:$2:flags=lanczos,pad=$3:$4:(ow-iw)/2:(oh-ih)/2:black,format=rgb24" \
        -frames:v 1 "$stage/images/$1.png"
}
image icon_hd 166 290 218
image icon_fhd 250 540 405
image splash_hd 236 1280 720
image splash_fhd 354 1920 1080
cp -R manifest source components "$stage/"
(cd "$stage" && zip -q -X channel.zip manifest source/*.brs components/*.xml components/*.brs images/*.png)
mv "$stage/channel.zip" out/streluxe.zip
echo "$PWD/out/streluxe.zip"
