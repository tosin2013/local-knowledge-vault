cd "$SNAP_USER_COMMON/spike-445"
export ELECTRON_RUN_AS_NODE=1
exec "$SNAP/desktop-init.sh" "$SNAP/desktop-common.sh" "$SNAP/desktop-gnome-specific.sh" "$SNAP/local-knowledge-vault" packaged-speech-smoke.cjs "$PWD/workers/speech-host.js" "$PWD/work"
