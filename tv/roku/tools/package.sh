#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p out
rm -f out/streluxe.zip
zip -q -X -D -r out/streluxe.zip manifest source components fonts images -x '*/.*'
echo "$PWD/out/streluxe.zip"
