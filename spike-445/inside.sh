cd "$SNAP_USER_COMMON/spike-445"
export ELECTRON_RUN_AS_NODE=1
LKV_SPEECH_MODEL=$(cat model 2>/dev/null || echo moonshine)
export LKV_SPEECH_MODEL
exec "$SNAP/desktop-init.sh" "$SNAP/desktop-common.sh" "$SNAP/desktop-gnome-specific.sh" "$SNAP/local-knowledge-vault" packaged-speech-smoke.cjs "$PWD/workers/speech-host.js" "$PWD/work-$LKV_SPEECH_MODEL"
