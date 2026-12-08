/**
 * Packaged-build speech check (#445 stage 1). Run with the packaged binary in Node mode:
 *   ELECTRON_RUN_AS_NODE=1 <Vault binary> scripts/packaged-speech-smoke.cjs <resources dir | speech-host.js> [work dir]
 * Downloads the pinned engine and model, checks every SHA-256, starts the speech host
 * from inside app.asar in its own process and expects known words from a sample WAV.
 * LKV_TAMPER=hash|engine breaks one input on purpose; the run must then fail.
 */
const { spawnSync } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')
const zlib = require('zlib')

const VERSION = '2.0.3'
const ENGINES = {
  node: 'aef90cc7c7923266e58e1f52405ac1967ea3a3a4478602301e3b9e3e683a1380',
  'darwin-arm64': '7e48259845d72528d344a0a4ca4c2837af7a6ea111bf5604096707dc3d3e2ff8',
  'darwin-x64': '0818d29eaff62b9f9f4e8c4042b8f73920562c31879ad33f9862c91dbda10571',
  'linux-x64': '7db826dabf368aacc5bb63a918948d5aff206d01730c1153e5918ba67d705880',
  'linux-arm64': '0d41c3b83cefc468990c718a276079a2d7a3c4eb8d3bf087cff0fbd71524d3c6',
  'win-x64': 'a965ef89c99381d99e0ae45e94021df6e2bd4db47f5cf97914dbde2507f32191',
}
const MODEL_URL = 'https://huggingface.co/csukuangfj2/sherpa-onnx-moonshine-base-en-quantized-2026-02-27/resolve/8f4d6c58c03d40bcea40043bb7120a878f2bbef6'
const MODEL = {
  'decoder_model_merged.ort': 'd9d7b333af34bc552580576ddcf248a1c6c839e0d3b43b09afb9376ed009899d',
  'encoder_model.ort': '7c66495948d0d08ec1af454cd4b5514862ae6511e94712a60e6d83eaec8dc8cf',
  'tokens.txt': '2870d843e14c1e187bf1913a521562a63b53933814bd7f2145120468f494a049',
  LICENSE: '6148d7574a6554b7379b633cfd4c4fe5840c3f548d13bc83e00b52dc6fa00abd',
  'test_wavs/0.wav': '148b936b43ce7c546a866e64da059f0458aee2d65e617f16e9d94f06e8d99ed6',
}
// LKV_SPEECH_MODEL=parakeet: NVIDIA Parakeet TDT 0.6B v2 (CC-BY-4.0), sherpa-onnx int8 export, about 661 MB.
// The sample WAV still comes from the Moonshine repo (pinned above).
const PARAKEET_URL = 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8/resolve/84b478d541cdbf0c296a7ab5f1e20a6f8f998114'
const PARAKEET = {
  'encoder.int8.onnx': '92a10bd9c23936ea0566c29f963bc57c2a5df4261b6a8921c39abea66557ca8b',
  'decoder.int8.onnx': '4d097bae3bac5c96018d5293ba39f1b657296102b142affda40378f38b020f41',
  'joiner.int8.onnx': '77a29f3e5ac7d37074e0af465391b80f314015d5b97f0f90c6c7767f1d56f428',
  'tokens.txt': 'ec182b70dd42113aff6c5372c75cac58c952443eb22322f57bbd7f53977d497d',
}
const SPEECH_MODEL = process.env.LKV_SPEECH_MODEL || 'moonshine'
const EXPECT = ['ask not what your country', 'ask what you can do for your country']
const TAMPER = process.env.LKV_TAMPER || ''

async function fetchPinned(url, sha256) {
  let lastError
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      const want = TAMPER === 'hash' ? '0'.repeat(64) : sha256
      const got = crypto.createHash('sha256').update(buf).digest('hex')
      if (got !== want) throw Object.assign(new Error(`checksum mismatch for ${url}: ${got}`), { final: true })
      return buf
    } catch (err) {
      if (err.final) throw err
      lastError = err
    }
  }
  throw new Error(`download failed for ${url}: ${lastError.message}`)
}

/** npm tarballs hold plain files under package/. Anything else is refused. */
function unpack(tgz, dest) {
  const tar = zlib.gunzipSync(tgz)
  for (let off = 0; off + 512 <= tar.length; ) {
    const h = tar.subarray(off, off + 512)
    if (h.every((b) => b === 0)) break
    const str = (a, n) => h.subarray(a, a + n).toString('utf8').replace(/\0.*$/s, '')
    const size = parseInt(str(124, 12).trim() || '0', 8)
    const name = str(0, 100)
    const type = str(156, 1) || '0'
    if (!/^package\/[\w.-]+$/.test(name) || type !== '0') throw new Error(`unexpected archive entry ${name} (${type})`)
    fs.mkdirSync(dest, { recursive: true })
    fs.writeFileSync(path.join(dest, name.slice('package/'.length)), tar.subarray(off + 512, off + 512 + size))
    off += 512 + Math.ceil(size / 512) * 512
  }
}

async function main() {
  const target = path.resolve(process.argv[2])
  const host = target.endsWith('.js') ? target : path.join(target, 'app.asar', 'dist-electron', 'workers', 'speech-host.js')
  if (!fs.existsSync(host)) throw new Error(`speech host missing: ${host}`)
  const work = process.argv[3] ? path.resolve(process.argv[3]) : fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-speech-'))
  const engineDir = path.join(work, 'engine')
  const modelDir = path.join(work, 'model')
  const key = `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`
  if (!ENGINES[key]) throw new Error(`no engine for ${key}`)
  for (const k of ['node', key]) {
    const name = `sherpa-onnx-${k}`
    unpack(await fetchPinned(`https://registry.npmjs.org/${name}/-/${name}-${VERSION}.tgz`, ENGINES[k]), path.join(engineDir, name))
  }
  if (!['moonshine', 'parakeet'].includes(SPEECH_MODEL)) throw new Error(`unknown LKV_SPEECH_MODEL ${SPEECH_MODEL}`)
  const files = SPEECH_MODEL === 'parakeet'
    ? [...Object.entries(PARAKEET).map(([f, sha]) => [PARAKEET_URL, f, sha]), [MODEL_URL, 'test_wavs/0.wav', MODEL['test_wavs/0.wav']]]
    : Object.entries(MODEL).map(([f, sha]) => [MODEL_URL, f, sha])
  for (const [base, file, sha] of files) {
    const at = path.join(modelDir, file)
    fs.mkdirSync(path.dirname(at), { recursive: true })
    fs.writeFileSync(at, await fetchPinned(`${base}/${file}`, sha))
  }
  if (TAMPER === 'engine') {
    const lib = path.join(engineDir, `sherpa-onnx-${key}`, 'sherpa-onnx.node')
    fs.truncateSync(lib, Math.floor(fs.statSync(lib).size / 2))
  }
  // A minimal environment: no API keys reach the host.
  const env = { ELECTRON_RUN_AS_NODE: '1' }
  for (const k of ['SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'PATH', 'LD_LIBRARY_PATH']) if (process.env[k]) env[k] = process.env[k]
  const run = spawnSync(process.execPath, [host, engineDir, modelDir, path.join(modelDir, 'test_wavs/0.wav')], {
    env,
    cwd: work,
    encoding: 'utf8',
    timeout: 120000,
    windowsHide: true,
  })
  if (run.error) throw run.error
  const line = run.stdout.trim().split('\n').pop()
  if (run.status !== 0) throw new Error(`speech host exit ${run.status} ${run.signal || ''}: ${line} ${run.stderr.slice(-800)}`)
  const result = JSON.parse(line)
  const heard = result.text.toLowerCase()
  const missing = EXPECT.filter((w) => !heard.includes(w))
  if (!result.ok || missing.length) throw new Error(`unexpected transcript (missing ${missing}): ${line}`)
  console.log('OK: packaged speech', line)
}

main().catch((err) => {
  console.error('FAIL:', err.message)
  process.exit(1)
})
