#!/bin/sh
# Speech engine check inside the installed Vault snap (#445 stage 1, spike only).
# Usage, from anywhere:  sh run-in-snap.sh [moonshine|parakeet]   (default moonshine)
# It copies this folder into the snap's own data folder, runs the check there with
# the snap's Electron, and prints one OK or FAIL line. Nothing is installed.
set -e
model=${1:-moonshine}
case "$model" in moonshine|parakeet) ;; *) echo "FAIL: model must be moonshine or parakeet"; exit 1 ;; esac
here=$(cd "$(dirname "$0")" && pwd)
dest="$HOME/snap/local-knowledge-vault/common/spike-445"
if ! snap list local-knowledge-vault >/dev/null 2>&1; then echo "FAIL: the local-knowledge-vault snap isn't installed"; exit 1; fi
mkdir -p "$dest"
cp -R "$here/workers" "$here/packaged-speech-smoke.cjs" "$here/inside.sh" "$dest/"
printf '%s\n' "$model" > "$dest/model"
snap run --shell local-knowledge-vault -c 'sh "$SNAP_USER_COMMON/spike-445/inside.sh"'
