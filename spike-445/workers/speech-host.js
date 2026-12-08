"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// ../../../../private/tmp/claude-501/-Users-tosinakinosho-workspace-local-knowledge-vault/be8e0c34-44fe-4b07-a9d2-792ab8b45fd8/scratchpad/wt445/electron/workers/speech-host.ts
var import_module = require("module");
var import_fs = __toESM(require("fs"));
var import_path = __toESM(require("path"));
function main() {
  const [engineDir, modelDir, wav] = process.argv.slice(2);
  const entry = import_path.default.join(engineDir, "sherpa-onnx-node", "sherpa-onnx.js");
  const engine = (0, import_module.createRequire)(entry)(entry);
  const started = Date.now();
  const parakeet = import_fs.default.existsSync(import_path.default.join(modelDir, "joiner.int8.onnx"));
  const model = parakeet ? {
    transducer: {
      encoder: import_path.default.join(modelDir, "encoder.int8.onnx"),
      decoder: import_path.default.join(modelDir, "decoder.int8.onnx"),
      joiner: import_path.default.join(modelDir, "joiner.int8.onnx")
    },
    modelType: "nemo_transducer"
  } : {
    moonshine: {
      encoder: import_path.default.join(modelDir, "encoder_model.ort"),
      mergedDecoder: import_path.default.join(modelDir, "decoder_model_merged.ort")
    }
  };
  const recognizer = new engine.OfflineRecognizer({
    featConfig: { sampleRate: 16e3, featureDim: 80 },
    modelConfig: {
      ...model,
      tokens: import_path.default.join(modelDir, "tokens.txt"),
      numThreads: 4,
      provider: "cpu",
      debug: 0
    }
  });
  const loaded = Date.now();
  const wave = engine.readWave(wav, false);
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: wave.sampleRate, samples: wave.samples });
  recognizer.decode(stream);
  const text = recognizer.getResult(stream).text.trim();
  const result = {
    ok: true,
    text,
    loadMs: loaded - started,
    transcribeMs: Date.now() - loaded,
    audioSeconds: Number((wave.samples.length / wave.sampleRate).toFixed(1)),
    model: parakeet ? "parakeet-tdt-0.6b-v2" : "moonshine-base",
    peakMemoryMb: Math.round(process.resourceUsage().maxRSS / 1024),
    platform: `${process.platform}-${process.arch}`,
    electron: process.versions.electron ?? null
  };
  process.stdout.write(`${JSON.stringify(result)}
`);
}
try {
  main();
} catch (err) {
  process.stdout.write(`${JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) })}
`);
  process.exitCode = 1;
}
