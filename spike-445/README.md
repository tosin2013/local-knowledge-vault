# Speech engine check in the snap (#445, spike only)

Not part of Vault. Runs the sherpa-onnx speech engine inside the installed
strict snap, using the snap's own Electron, to see whether confinement allows it.

```bash
curl -L https://github.com/tosin2013/local-knowledge-vault/archive/refs/heads/spike/445-speech-engine.tar.gz | tar xz
sh local-knowledge-vault-spike-445-speech-engine/spike-445/run-in-snap.sh
```

It downloads about 180 MB (pinned engine and model, checked by SHA-256) into
`~/snap/local-knowledge-vault/common/spike-445`. Remove that folder afterwards.
`workers/speech-host.js` is `electron/workers/speech-host.ts` bundled with esbuild.
