/**
 * Speech host, packaging check only (#445 stage 1). Vault never starts it yet.
 *
 * Runs as its own process (Electron as Node), loads the sherpa-onnx engine from a
 * folder outside the package, transcribes one WAV and prints one JSON line.
 *
 *   speech-host.js <engine dir> <model dir> <wav>
 *
 * The engine dir holds `sherpa-onnx-node/` and `sherpa-onnx-<platform>-<arch>/`
 * side by side, the layout its loader looks for.
 */
import { createRequire } from 'module'
import fs from 'fs'
import path from 'path'

interface Recognizer {
  createStream(): { acceptWaveform(w: { sampleRate: number; samples: Float32Array }): void }
  decode(stream: unknown): void
  getResult(stream: unknown): { text: string }
}

interface Engine {
  OfflineRecognizer: new (config: unknown) => Recognizer
  readWave(file: string, enableExternalBuffer?: boolean): { sampleRate: number; samples: Float32Array }
}

function main(): void {
  const [engineDir, modelDir, wav] = process.argv.slice(2)
  const entry = path.join(engineDir, 'sherpa-onnx-node', 'sherpa-onnx.js')
  const engine = createRequire(entry)(entry) as Engine
  const started = Date.now()
  // Parakeet TDT (NeMo transducer) ships encoder/decoder/joiner; otherwise the folder holds Moonshine.
  const parakeet = fs.existsSync(path.join(modelDir, 'joiner.int8.onnx'))
  const model = parakeet
    ? {
        transducer: {
          encoder: path.join(modelDir, 'encoder.int8.onnx'),
          decoder: path.join(modelDir, 'decoder.int8.onnx'),
          joiner: path.join(modelDir, 'joiner.int8.onnx'),
        },
        modelType: 'nemo_transducer',
      }
    : {
        moonshine: {
          encoder: path.join(modelDir, 'encoder_model.ort'),
          mergedDecoder: path.join(modelDir, 'decoder_model_merged.ort'),
        },
      }
  const recognizer = new engine.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      ...model,
      tokens: path.join(modelDir, 'tokens.txt'),
      numThreads: 4,
      provider: 'cpu',
      debug: 0,
    },
  })
  const loaded = Date.now()
  // Electron forbids external buffers, so ask for copied samples.
  const wave = engine.readWave(wav, false)
  const stream = recognizer.createStream()
  stream.acceptWaveform({ sampleRate: wave.sampleRate, samples: wave.samples })
  recognizer.decode(stream)
  const text = recognizer.getResult(stream).text.trim()
  const result = {
    ok: true,
    text,
    loadMs: loaded - started,
    transcribeMs: Date.now() - loaded,
    audioSeconds: Number((wave.samples.length / wave.sampleRate).toFixed(1)),
    model: parakeet ? 'parakeet-tdt-0.6b-v2' : 'moonshine-base',
    peakMemoryMb: Math.round(process.resourceUsage().maxRSS / 1024),
    platform: `${process.platform}-${process.arch}`,
    electron: process.versions.electron ?? null,
  }
  process.stdout.write(`${JSON.stringify(result)}\n`)
}

try {
  main()
} catch (err) {
  process.stdout.write(`${JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) })}\n`)
  process.exitCode = 1
}
