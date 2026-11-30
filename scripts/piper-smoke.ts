/**
 * Offline smoke for the optional Piper voice (#415): catalog and paths, safe
 * unpacking, download-on-request with checksums and progress, running the
 * program (a stand-in script here), and the phonon → Piper → system order in
 * `speak`. No network: downloads come from an in-memory fetch.
 *
 *   npm run test:piper
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import crypto from 'crypto'
import zlib from 'zlib'
import JSZip from 'jszip'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-piper-'))
process.env.LKV_USER_DATA_DIR = tmp
process.env.LKV_OLLAMA_URL = 'http://127.0.0.1:9'
process.env.LKV_LMSTUDIO_URL = 'http://127.0.0.1:9/v1'

let passed = 0
let failed = 0
function assert(cond: boolean, msg: string): void {
  if (cond) {
    passed++
    console.log(`  ✓ ${msg}`)
  } else {
    failed++
    console.error(`  ✗ ${msg}`)
  }
}

/** A minimal ustar archive: [name, type, body-or-link-target, mode]. */
function tarOf(entries: Array<[string, '0' | '2' | '5', string | Buffer, number?]>, longPrefix = false): Buffer {
  const blocks: Buffer[] = []
  for (const [name, type, data, mode] of entries) {
    const h = Buffer.alloc(512)
    let n = name
    if (longPrefix && name.includes('/')) {
      const i = name.indexOf('/')
      h.write(name.slice(0, i), 345)
      n = name.slice(i + 1)
    }
    h.write(n, 0)
    h.write(((mode ?? 0o644).toString(8)).padStart(7, '0') + '\0', 100)
    const body = type === '0' ? Buffer.from(data) : Buffer.alloc(0)
    h.write(body.length.toString(8).padStart(11, '0') + '\0', 124)
    h.write(type, 156)
    if (type === '2') h.write(String(data), 157)
    h.write('ustar', 257)
    blocks.push(h, body, Buffer.alloc((512 - (body.length % 512)) % 512))
  }
  blocks.push(Buffer.alloc(1024))
  return zlib.gzipSync(Buffer.concat(blocks))
}

const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex')

function wav(): Buffer {
  const out = Buffer.alloc(48)
  out.write('RIFF', 0)
  out.writeUInt32LE(40, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(22050, 24)
  out.writeUInt32LE(44100, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(4, 40)
  return out
}

async function main(): Promise<void> {
  console.log('\n=== Local Knowledge Vault — Piper voice (#415) ===\n')
  const piper = require('../electron/piper') as typeof import('../electron/piper')
  const voice = require('../electron/voice') as typeof import('../electron/voice')

  console.log('Catalog and paths')
  assert(piper.piperAsset('linux', 'x64')?.file === 'piper_linux_x86_64.tar.gz' && piper.piperAsset('linux', 'arm64') !== null && piper.piperAsset('win32', 'x64')?.exe === 'piper/piper.exe', 'Linux x64/arm64 and Windows x64 bundles')
  assert(piper.piperAsset('darwin', 'arm64') === null && piper.piperAsset('linux', 'ia32') === null, 'no Mac bundle (the 2023 release lacks its libraries), no 32-bit')
  assert(piper.PIPER_VOICES.every((v) => /public domain/i.test(v.license) && v.files.onnx.sha256.length === 64), 'only public-domain voices, each with a pinned checksum')
  assert(!piper.PIPER_VOICES.some((v) => /lessac|amy|libritts/i.test(v.id)), 'no voices from restrictive datasets')
  assert(piper.piperRoot({ SNAP_USER_COMMON: '/home/u/snap/lkv/common' }) === '/home/u/snap/lkv/common/piper', 'in a snap, Piper lives in the snap’s common folder')
  assert(piper.piperRoot({ SNAP_USER_COMMON: '/x', LKV_USER_DATA_DIR: tmp }) === path.join(tmp, 'piper') && piper.piperRoot() === path.join(tmp, 'piper'), 'LKV_USER_DATA_DIR wins; otherwise the data folder')
  const mac = piper.piperStatus('', { platform: 'darwin', arch: 'arm64' })
  assert(!mac.supported && /Mac/.test(mac.note ?? '') && !mac.ready && mac.engineBytes === 0, 'Mac: explained, not offered')
  assert(/processor/.test(piper.piperStatus('', { platform: 'linux', arch: 'ia32' }).note ?? ''), 'other processors: explained')
  const fresh = piper.piperStatus('nope', { platform: 'linux', arch: 'x64' })
  assert(fresh.supported && !fresh.engineInstalled && fresh.voice === '' && !fresh.ready && fresh.voices.every((v) => !v.installed), 'nothing downloaded until asked')
  assert(piper.findPiperVoice('en_US-ljspeech-medium')?.quality === 'medium' && !piper.findPiperVoice('x'), 'finds voices by id')

  console.log('\nSafe unpacking')
  assert(piper.safeEntryPath('./piper/piper') === 'piper/piper' && piper.safeEntryPath('a\\b') === 'a/b', 'normal paths kept')
  assert([ '', '/etc/passwd', 'C:/x', '../x', 'a/../../x' ].every((p) => piper.safeEntryPath(p) === null), 'absolute and escaping paths refused')
  const tdir = path.join(tmp, 'tar')
  piper.extractTarGz(
    tarOf([
      ['piper/', '5', ''],
      ['piper/lib.so', '2', 'lib.so.1'],
      ['piper/lib.so.1', '2', 'lib.so.1.2'],
      ['piper/lib.so.1.2', '0', 'LIB'],
      ['piper/piper', '0', '#!/bin/sh\n', 0o755],
      ['piper/dangling', '2', 'missing'],
      ['piper/outside', '2', '../../etc/passwd'],
      ['../evil', '0', 'x'],
    ]),
    tdir
  )
  assert(fs.readFileSync(path.join(tdir, 'piper/lib.so'), 'utf8') === 'LIB' && fs.readFileSync(path.join(tdir, 'piper/lib.so.1'), 'utf8') === 'LIB', 'links (even chained) become copies')
  assert(!fs.existsSync(path.join(tdir, 'piper/dangling')) && !fs.existsSync(path.join(tdir, 'piper/outside')) && !fs.existsSync(path.join(tmp, 'evil')), 'dangling, escaping links and escaping files skipped')
  assert((fs.statSync(path.join(tdir, 'piper/piper')).mode & 0o111) !== 0, 'program stays executable')
  piper.extractTarGz(tarOf([['pre/fixed.txt', '0', 'ok']], true), tdir)
  assert(fs.readFileSync(path.join(tdir, 'pre/fixed.txt'), 'utf8') === 'ok', 'reads the ustar name prefix')
  // An old-style header with blank mode, size and type is a plain empty file.
  const oldHeader = Buffer.alloc(512)
  oldHeader.write('old/blank.txt', 0)
  piper.extractTarGz(zlib.gzipSync(Buffer.concat([oldHeader, Buffer.alloc(1024)])), tdir)
  assert(fs.readFileSync(path.join(tdir, 'old/blank.txt'), 'utf8') === '', 'blank header fields fall back to an empty file')
  const zip = new JSZip()
  zip.folder('piper')
  zip.file('piper/piper.exe', 'EXE')
  zip.file('../evil.txt', 'x')
  const zdir = path.join(tmp, 'zip')
  await piper.extractZip(await zip.generateAsync({ type: 'nodebuffer' }), zdir)
  assert(fs.readFileSync(path.join(zdir, 'piper/piper.exe'), 'utf8') === 'EXE' && !fs.existsSync(path.join(tmp, 'evil.txt')), 'zip unpacked, escaping entries skipped')

  console.log('\nDownload on request')
  // Stand-in bundle: a script that reads stdin and prints a WAV (or fails on demand).
  const script = `#!/bin/sh\ninput=$(cat)\ncase "$input" in\n  *FAIL*) echo "bad model" >&2; exit 3;;\n  *SLOW*) sleep 5;;\nesac\ncat "$(dirname "$0")/sample.wav"\n`
  const bundle = tarOf([
    ['piper/', '5', ''],
    ['piper/piper', '0', script, 0o755],
    ['piper/sample.wav', '0', wav()],
  ])
  const noExe = tarOf([['piper/readme', '0', 'no program']])
  const winZip = new JSZip()
  winZip.file('piper/piper.exe', 'EXE')
  const winBuf = await winZip.generateAsync({ type: 'nodebuffer' })
  const onnx = Buffer.from('fake onnx model')
  const json = Buffer.from('{"audio":{"sample_rate":22050}}')
  const v0 = piper.PIPER_VOICES[0]
  const v1 = piper.PIPER_VOICES[1]
  for (const v of [v0, v1]) {
    v.files.onnx = { sha256: sha(onnx), bytes: onnx.length }
    v.files.json = { sha256: sha(json), bytes: json.length }
  }
  const realLinux = { ...piper.PIPER_ASSETS['linux-x64'] }
  piper.PIPER_ASSETS['linux-x64'] = { ...realLinux, sha256: sha(bundle), bytes: bundle.length }
  piper.PIPER_ASSETS['win32-x64'] = { ...piper.PIPER_ASSETS['win32-x64'], sha256: sha(winBuf), bytes: winBuf.length }
  const files: Record<string, Buffer> = {
    'piper_linux_x86_64.tar.gz': bundle,
    'piper_windows_amd64.zip': winBuf,
    [`${v0.id}.onnx`]: onnx,
    [`${v0.id}.onnx.json`]: json,
    [`${v1.id}.onnx`]: onnx,
    [`${v1.id}.onnx.json`]: json,
  }
  const asked: string[] = []
  const fetchImpl = (async (url: string) => {
    asked.push(url)
    const f = files[path.basename(new URL(url).pathname)]
    return f ? new Response(new Uint8Array(f)) : new Response('missing', { status: 404 })
  }) as unknown as typeof fetch
  const linux = { platform: 'linux', arch: 'x64', fetchImpl }

  const progress: Array<{ status: string; completed?: number; total?: number }> = []
  const end = await piper.installPiper(v0.id, (p) => progress.push(p), linux)
  assert(end.done === true && !end.error && end.status === 'success' && end.model === `piper:${v0.id}`, 'downloads Piper and the voice')
  assert(asked.some((u) => u.includes(`releases/download/${piper.PIPER_RELEASE}/piper_linux_x86_64.tar.gz`)) && asked.some((u) => u.includes('huggingface.co/rhasspy/piper-voices/resolve/') && u.endsWith(`${v0.dir}/${v0.id}.onnx`)), 'from the pinned release and voice commit')
  assert(progress.some((p) => p.status === 'Downloading Piper' && p.total === bundle.length) && progress.some((p) => p.status === 'Unpacking Piper') && progress.some((p) => p.status.startsWith('Downloading LJ Speech')), 'reports progress for each step')
  assert(fs.readFileSync(path.join(tmp, 'piper/voices', `${v0.id}.MODEL_CARD.txt`), 'utf8').includes('Public domain'), 'keeps the voice’s license note beside it')
  const ready = piper.piperStatus(v0.id, linux)
  assert(ready.ready && ready.engineInstalled && ready.voice === v0.id && ready.voices[0].installed && !ready.voices[1].installed, 'status: ready with that voice')
  asked.length = 0
  await piper.installPiper(v1.id, () => undefined, linux)
  assert(!asked.some((u) => u.includes('releases/download')) && piper.piperVoiceInstalled(v1.id), 'a second voice reuses the downloaded program')
  assert(!piper.piperVoiceInstalled('nope'), 'unknown voices are never installed')

  const errs = async (id: string, deps: Parameters<typeof piper.installPiper>[2]) => (await piper.installPiper(id, () => undefined, deps)).error ?? ''
  assert(/isn’t one Vault offers/.test(await errs('x', linux)), 'refuses voices outside the list')
  assert(/Mac/.test(await errs(v0.id, { platform: 'darwin', arch: 'arm64' })), 'refuses on a Mac with the reason')
  assert(/processor/.test(await errs(v0.id, { platform: 'linux', arch: 'ia32' })), 'refuses on other processors')
  const otherRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-piper2-'))
  const env2 = { LKV_USER_DATA_DIR: otherRoot }
  process.env.LKV_USER_DATA_DIR = otherRoot
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response('x', { status: 404 })) as unknown as typeof fetch
  assert(/HTTP 404/.test(await errs(v0.id, { platform: 'linux', arch: 'x64', env: env2 })), 'a failed download says so (default fetch)')
  globalThis.fetch = realFetch
  assert(/checksum/.test(await errs(v0.id, { ...linux, env: env2, fetchImpl: (async () => new Response(new Uint8Array(bundle.subarray(0, bundle.length - 1)))) as unknown as typeof fetch })), 'a file that fails its checksum is not kept')
  assert(/much larger/.test(await errs(v0.id, { ...linux, env: env2, fetchImpl: (async () => new Response(new Uint8Array(bundle.length * 3))) as unknown as typeof fetch })), 'an oversized download is stopped')
  piper.PIPER_ASSETS['linux-x64'] = { ...realLinux, sha256: sha(noExe), bytes: noExe.length }
  files['piper_linux_x86_64.tar.gz'] = noExe
  assert(/didn’t contain the program/.test(await errs(v0.id, { ...linux, env: env2 })), 'a bundle without the program is refused')
  assert(!fs.existsSync(path.join(otherRoot, 'piper', piper.PIPER_RELEASE)), 'nothing half-unpacked is left as installed')
  const win = await piper.installPiper(v0.id, () => undefined, { platform: 'win32', arch: 'x64', env: env2, fetchImpl })
  assert(!win.error && fs.existsSync(path.join(otherRoot, 'piper', piper.PIPER_RELEASE, 'piper/piper.exe')), 'Windows: unpacks the zip bundle')
  assert(/HTTP 500|Download failed/.test(await errs(v0.id, { platform: 'linux', arch: 'arm64', env: env2, fetchImpl: (async () => new Response(null, { status: 500 })) as unknown as typeof fetch })), 'a reply without a body fails cleanly')
  const thrown = await piper.installPiper(v0.id, () => undefined, { platform: 'linux', arch: 'arm64', env: env2, fetchImpl: (async () => { throw 'offline' }) as unknown as typeof fetch })
  assert(thrown.error === 'offline', 'a non-Error failure is reported as text')
  process.env.LKV_USER_DATA_DIR = tmp

  console.log('\nSpeaking')
  const said = await piper.piperSpeak('  Hello   there.  ', v0.id, linux)
  assert(said.ok && Buffer.from(said.audio.subarray(0, 4)).toString() === 'RIFF', 'runs Piper and returns its WAV')
  const bad = await piper.piperSpeak('FAIL', v0.id, linux)
  assert(!bad.ok && /exit 3/.test(bad.error) && /bad model/.test(bad.error), 'a failed run reports the exit code and Piper’s message')
  const slow = await piper.piperSpeak('SLOW', v0.id, { ...linux, timeoutMs: 300 })
  assert(!slow.ok && /longer than 0s/.test(slow.error), 'a stuck run is stopped')
  const { EventEmitter } = require('events') as typeof import('events')
  const broken = (() => {
    const child = new EventEmitter() as unknown as import('child_process').ChildProcess
    setTimeout(() => (child as unknown as import('events').EventEmitter).emit('error', new Error('EACCES')), 5)
    return child
  }) as unknown as typeof import('child_process').spawn
  const noStart = await piper.piperSpeak('Hi', v0.id, { ...linux, spawnImpl: broken })
  assert(!noStart.ok && /didn’t start: EACCES/.test(noStart.error), 'a program that can’t start is explained')
  assert(!(await piper.piperSpeak(' ', v0.id, linux)).ok && !(await piper.piperSpeak(undefined as unknown as string, v0.id, linux)).ok, 'nothing to say')
  assert(/isn’t downloaded/.test(((await piper.piperSpeak('Hi', 'x', linux)) as { error: string }).error) && !(await piper.piperSpeak('Hi', v0.id, { platform: 'darwin', arch: 'arm64' })).ok, 'not downloaded → explained')
  const quiet = await piper.piperSpeak('Hi', v0.id, {
    ...linux,
    spawnImpl: (() => {
      const child = new EventEmitter() as unknown as import('child_process').ChildProcess
      setTimeout(() => (child as unknown as import('events').EventEmitter).emit('close', 1), 5)
      return child
    }) as unknown as typeof import('child_process').spawn,
  })
  assert(!quiet.ok && quiet.error === 'Piper stopped (exit 1)', 'a silent failure still says it stopped')

  console.log('\nVoice settings and speech order')
  assert(voice.sanitizeVoiceSettings({ piperVoice: v0.id, output: 'piper' }).piperVoice === v0.id && voice.sanitizeVoiceSettings({ piperVoice: 'made-up' }).piperVoice === '' && voice.sanitizeVoiceSettings({ output: 'piper' }).output === 'piper', 'keeps only offered voices; piper is a valid output')
  assert(voice.sanitizeVoiceSettings({}, { ...voice.DEFAULT_VOICE_SETTINGS, piperVoice: undefined }).piperVoice === '', 'missing Piper voice → none')
  const sent: string[] = []
  const dl = await voice.downloadPiperVoice(v1.id, (p) => sent.push(p.status), linux)
  assert(!dl.error && voice.getVoiceSettings().piperVoice === v1.id && sent.at(-1) === 'success', 'a finished download becomes the Piper voice')
  const dlBad = await voice.downloadPiperVoice('x', () => undefined, linux)
  assert(!!dlBad.error && voice.getVoiceSettings().piperVoice === v1.id, 'a failed download changes nothing')

  const base = { ...voice.DEFAULT_VOICE_SETTINGS, enabled: true, piperVoice: v0.id }
  const tagsNoPhonon = (async (url: string) =>
    new Response(JSON.stringify(String(url).endsWith('/api/tags') ? { models: [{ name: 'lfm3-audio:latest' }] } : {}), { headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
  voice.resetVoiceStatusCache()
  const st = await voice.voiceStatus(base, { fetchImpl: tagsNoPhonon, piper: linux })
  assert(!st.canSpeak && st.piper?.ready === true && /Piper voice LJ Speech/.test(st.ttsHint ?? ''), 'status: Piper speaks when phonon can’t')
  const stNone = await voice.voiceStatus({ ...base, piperVoice: undefined }, { fetchImpl: tagsNoPhonon, piper: linux })
  assert(stNone.piper?.ready === false && /built-in voices/.test(stNone.ttsHint ?? ''), 'status: no Piper voice chosen → the old hint')
  const viaPiper = await voice.speak('Hello.', base, { piper: linux, fetchImpl: (async () => { throw new Error('should not call the provider') }) as unknown as typeof fetch })
  assert(viaPiper.ok, 'phonon missing at the last check → straight to Piper')

  voice.resetVoiceStatusCache()
  const wavFetch = (async () => new Response(new Uint8Array(wav()))) as unknown as typeof fetch
  const viaProvider = await voice.speak('Hello.', base, { piper: linux, fetchImpl: wavFetch })
  assert(viaProvider.ok && viaProvider.audio.byteLength === 48, 'the provider’s voice comes first when it can speak')
  const fallback = await voice.speak('Hello.', base, { piper: linux, fetchImpl: (async () => new Response('nope', { status: 404 })) as unknown as typeof fetch })
  assert(fallback.ok, 'a failing provider voice falls back to Piper')
  const both = await voice.speak('FAIL', base, { piper: linux, fetchImpl: (async () => new Response('nope', { status: 404 })) as unknown as typeof fetch })
  assert(!both.ok && /404/.test(both.error) && /exit 3/.test(both.error), 'both failing: both reasons, then the system voice')
  const onlyPiper = await voice.speak('Hello.', { ...base, output: 'piper' }, { piper: linux, fetchImpl: wavFetch })
  assert(onlyPiper.ok, 'output “piper” uses Piper only')
  const piperFails = await voice.speak('FAIL', { ...base, output: 'piper' }, { piper: linux })
  assert(!piperFails.ok && /^Piper stopped/.test(piperFails.error), 'output “piper”: a Piper failure is reported on its own')
  const piperMissing = await voice.speak('Hello.', { ...base, output: 'piper', piperVoice: '' }, { piper: linux })
  assert(!piperMissing.ok && /isn’t downloaded/.test(piperMissing.error), 'output “piper” without a voice → system voice')
  const noPiper = await voice.speak('Hello.', { ...base, piperVoice: undefined }, { piper: linux, fetchImpl: (async () => new Response('nope', { status: 404 })) as unknown as typeof fetch })
  assert(!noPiper.ok && !/Piper/.test(noPiper.error), 'without Piper, provider errors pass through as before')

  fs.rmSync(otherRoot, { recursive: true, force: true })
  fs.rmSync(tmp, { recursive: true, force: true })
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`)
  if (failed > 0) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
