# Speech engine check in the snap (#445, spike only)

Not part of Vault. Runs the sherpa-onnx speech engine inside the installed
strict snap, using the snap's own Electron, to see whether confinement allows it
and how much memory each model needs.

Needs: x64 Linux, internet, and the Vault snap installed
(`sudo snap install local-knowledge-vault --edge`).

```bash
curl -L https://github.com/tosin2013/local-knowledge-vault/archive/refs/heads/spike/445-speech-engine.tar.gz | tar xz
sh local-knowledge-vault-spike-445-speech-engine/spike-445/run-in-snap.sh            # Moonshine, about 180 MB
sh local-knowledge-vault-spike-445-speech-engine/spike-445/run-in-snap.sh parakeet   # Parakeet TDT 0.6B, about 700 MB
```

Each run prints one `OK: packaged speech {...}` or `FAIL:` line. `peakMemoryMb` in
the OK line is the number #445 needs. Every file is pinned and checked by SHA-256.

Parakeet TDT 0.6B v2 is by NVIDIA, licensed CC-BY-4.0 (attribution required).

Cleanup: `rm -r ~/snap/local-knowledge-vault/common/spike-445 local-knowledge-vault-spike-445-speech-engine`
`workers/speech-host.js` is `electron/workers/speech-host.ts` bundled with esbuild.
