#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 1 || ! $1 =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]]; then
    echo "Usage: $0 ROKU_IP" >&2
    exit 2
fi
cd "$(dirname "$0")/.."
tools/package.sh
echo "Installing Streluxe on $1 replaces the current developer channel."
result=$(curl --fail --silent --show-error --digest --user rokudev --connect-timeout 10 \
    -F 'mysubmit=Install' -F 'archive=@out/streluxe.zip' "http://$1/plugin_install")
case "$result" in
    *"Install Success"*|*"Identical to previous version"*) echo "Streluxe is installed." ;;
    *) echo "Install not confirmed. Check http://$1/plugin_install for details." >&2; exit 1 ;;
esac
