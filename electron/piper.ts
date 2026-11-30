/**
 * Piper (#415): an optional local voice for spoken replies, used after the
 * speech provider's voice (Ollama `phonon`) and before the system voices.
 *
 * Nothing is downloaded until the user presses the download button in
 * Settings → Voice. Then Vault fetches the Piper program from its GitHub release
 * and one voice from the rhasspy/piper-voices collection, checks each file
 * against a pinned SHA-256, and keeps them in Vault's data folder (the snap's
 * common folder in a snap, where strict confinement allows running them).
 *
 * Licenses:
 *  - Piper 2023.11.14-2 (rhasspy/piper) is MIT. Its release bundle also carries
 *    ONNX Runtime (MIT) and espeak-ng (GPL-3.0-or-later). Vault doesn't ship or
 *    link any of it: it downloads the bundle on request and runs it as a
 *    separate program.
 *  - Voices are offered only when their dataset is public domain or permissively
 *    licensed AND the voice was trained from scratch (a fine-tuned voice inherits
 *    its parent's dataset, and many Piper voices descend from restrictive ones).
 *    Each voice's MODEL_CARD is downloaded beside it.
 *
 * The newer Piper (OHF-Voice/piper1-gpl) is GPL-3.0 and not used here. The
 * 2023 release has no working macOS bundle (its libraries are missing), so on a
 * Mac Vault keeps phonon and the system voices.
 */
import { spawn as nodeSpawn } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import JSZip from 'jszip'
import { resolveUserDataDir } from './user-data'
import type { PiperStatus, PiperVoiceInfo, VoicePullProgress } from './types'

export const PIPER_RELEASE = '2023.11.14-2'
const RELEASE_URL = `https://github.com/rhasspy/piper/releases/download/${PIPER_RELEASE}`
/** rhasspy/piper-voices pinned to one commit so the checksums stay valid. */
const VOICES_URL = 'https://huggingface.co/rhasspy/piper-voices/resolve/7d1912925c997866f80a3948d2122926c87a6058'
const PIPER_ENGINE_LICENSE =
  'Piper is MIT-licensed. Its download also includes ONNX Runtime (MIT) and espeak-ng (GPL-3.0-or-later); Vault runs it as a separate program and doesn’t ship it.'
const SPEAK_TIMEOUT_MS = 60_000
/** Piper reads one line of input per utterance; keep requests modest. */
const PIPER_MAX_CHARS = 4000

export interface PiperAsset {
  file: string
  sha256: string
  bytes: number
  /** Path of the program inside the archive. */
  exe: string
}

/** Release bundles by `${platform}-${arch}`. */
export const PIPER_ASSETS: Record<string, PiperAsset> = {
  'linux-x64': { file: 'piper_linux_x86_64.tar.gz', sha256: 'a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992', bytes: 26460462, exe: 'piper/piper' },
  'linux-arm64': { file: 'piper_linux_aarch64.tar.gz', sha256: 'fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb', bytes: 26004717, exe: 'piper/piper' },
  'win32-x64': { file: 'piper_windows_amd64.zip', sha256: 'f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea', bytes: 22477236, exe: 'piper/piper.exe' },
}

export interface PiperVoiceDef {
  id: string
  label: string
  language: string
  quality: 'medium' | 'high'
  /** Folder in rhasspy/piper-voices. */
  dir: string
  license: string
  licenseUrl: string
  files: { onnx: { sha256: string; bytes: number }; json: { sha256: string; bytes: number } }
}

/**
 * Voices Vault offers. LJ Speech: public-domain recordings (LibriVox), and the
 * voices were trained from scratch on it and dedicated to the public domain.
 */
export const PIPER_VOICES: PiperVoiceDef[] = [
  {
    id: 'en_US-ljspeech-medium',
    label: 'LJ Speech (US English)',
    language: 'en_US',
    quality: 'medium',
    dir: 'en/en_US/ljspeech/medium',
    license: 'Public domain (LJ Speech dataset; voice trained from scratch)',
    licenseUrl: 'https://keithito.com/LJ-Speech-Dataset/',
    files: {
      onnx: { sha256: '6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22', bytes: 63531379 },
      json: { sha256: '141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860', bytes: 4972 },
    },
  },
  {
    id: 'en_US-ljspeech-high',
    label: 'LJ Speech (US English, higher quality)',
    language: 'en_US',
    quality: 'high',
    dir: 'en/en_US/ljspeech/high',
    license: 'Public domain (LJ Speech dataset; voice trained from scratch)',
    licenseUrl: 'https://keithito.com/LJ-Speech-Dataset/',
    files: {
      onnx: { sha256: '5d4f08ba6a2a48c44592eed3ce56bf85e9de3dd4e20df90541ae68a8310c029a', bytes: 114199011 },
      json: { sha256: '7e1f4634af596d83cca997fb7a931ba80b70f8a316a2655ee69c55365e0ace14', bytes: 4970 },
    },
  },
]

type FetchLike = typeof fetch
type SpawnLike = typeof nodeSpawn

export interface PiperDeps {
  fetchImpl?: FetchLike
  spawnImpl?: SpawnLike
  platform?: string
  arch?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
}

export function piperAsset(platform: string = process.platform, arch: string = process.arch): PiperAsset | null {
  return PIPER_ASSETS[`${platform}-${arch}`] ?? null
}

/**
 * Where Piper lives: the snap's common folder in a snap (shared across
 * revisions, and strict confinement may run programs there), else Vault's data
 * folder. LKV_USER_DATA_DIR (tests, portable setups) always wins.
 */
export function piperRoot(env: NodeJS.ProcessEnv = process.env): string {
  if (!env.LKV_USER_DATA_DIR?.trim() && env.SNAP_USER_COMMON) return path.join(env.SNAP_USER_COMMON, 'piper')
  return path.join(resolveUserDataDir(), 'piper')
}

function engineDir(env?: NodeJS.ProcessEnv): string {
  return path.join(piperRoot(env), PIPER_RELEASE)
}

function voicePaths(v: PiperVoiceDef, env?: NodeJS.ProcessEnv) {
  const dir = path.join(piperRoot(env), 'voices')
  return { dir, onnx: path.join(dir, `${v.id}.onnx`), json: path.join(dir, `${v.id}.onnx.json`), card: path.join(dir, `${v.id}.MODEL_CARD.txt`) }
}

export function findPiperVoice(id: string): PiperVoiceDef | undefined {
  return PIPER_VOICES.find((v) => v.id === id)
}

function exePath(deps: PiperDeps): string | null {
  const asset = piperAsset(deps.platform, deps.arch)
  return asset ? path.join(engineDir(deps.env), asset.exe) : null
}

function piperEngineInstalled(deps: PiperDeps = {}): boolean {
  const exe = exePath(deps)
  return !!exe && fs.existsSync(exe)
}

export function piperVoiceInstalled(id: string, env?: NodeJS.ProcessEnv): boolean {
  const v = findPiperVoice(id)
  if (!v) return false
  const p = voicePaths(v, env)
  return fs.existsSync(p.onnx) && fs.existsSync(p.json)
}

/** What Settings → Voice shows about Piper. `voice` is the chosen voice id ('' = none yet). */
export function piperStatus(voice: string, deps: PiperDeps = {}): PiperStatus {
  const platform = deps.platform ?? process.platform
  const supported = !!piperAsset(platform, deps.arch)
  const env = deps.env ?? process.env
  const voices: PiperVoiceInfo[] = PIPER_VOICES.map((v) => ({
    id: v.id,
    label: v.label,
    language: v.language,
    quality: v.quality,
    sizeBytes: v.files.onnx.bytes + v.files.json.bytes,
    license: v.license,
    licenseUrl: v.licenseUrl,
    installed: piperVoiceInstalled(v.id, env),
  }))
  const engineInstalled = supported && piperEngineInstalled(deps)
  const chosen = voices.find((v) => v.id === voice)
  return {
    supported,
    engineInstalled,
    engineBytes: piperAsset(platform, deps.arch)?.bytes ?? 0,
    engineLicense: PIPER_ENGINE_LICENSE,
    voice: chosen ? chosen.id : '',
    voices,
    ready: engineInstalled && !!chosen?.installed,
    ...(supported
      ? {}
      : {
          note:
            platform === 'darwin'
              ? 'Piper isn’t offered on a Mac yet: its 2023 release has no working Mac build. Vault uses phonon or your Mac’s voices.'
              : 'Piper isn’t available for this computer’s processor. Vault uses your computer’s voices.',
        }),
  }
}

function sha256(buf: Uint8Array): string {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

/** Download one file into memory with progress, checking size and checksum. */
async function download(
  url: string,
  want: { sha256: string; bytes: number },
  onBytes: (completed: number, total: number) => void,
  fetchImpl: FetchLike
): Promise<Buffer> {
  const res = await fetchImpl(url, { redirect: 'follow' })
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status}).`)
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let got = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    parts.push(value)
    got += value.byteLength
    if (got > want.bytes * 2) throw new Error('The download is much larger than expected, so Vault stopped it.')
    onBytes(got, want.bytes)
  }
  const buf = Buffer.concat(parts)
  if (sha256(buf) !== want.sha256) throw new Error('The downloaded file didn’t match its checksum, so Vault didn’t keep it. Try again later.')
  return buf
}

/** A relative archive path that stays inside the target folder, or null. Pure. */
export function safeEntryPath(name: string): string | null {
  const clean = name.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!clean || clean.startsWith('/') || /^[a-zA-Z]:/.test(clean) || clean.split('/').includes('..')) return null
  return clean
}

/**
 * Unpack a .tar.gz (the Linux bundles): regular files, folders and symlinks
 * (the shared libraries link to their versioned names). Anything that would land
 * outside `dest` is skipped.
 */
export function extractTarGz(buf: Buffer, dest: string): void {
  const tar = zlib.gunzipSync(buf)
  const links: Array<{ at: string; target: string }> = []
  let off = 0
  while (off + 512 <= tar.length) {
    const header = tar.subarray(off, off + 512)
    if (header.every((b) => b === 0)) break
    const str = (a: number, n: number) => header.subarray(a, a + n).toString('utf8').replace(/\0.*$/s, '')
    const prefix = str(345, 155)
    const name = (prefix ? `${prefix}/` : '') + str(0, 100)
    const size = parseInt(str(124, 12).trim() || '0', 8)
    const type = str(156, 1) || '0'
    const mode = parseInt(str(100, 8).trim() || '644', 8)
    const body = tar.subarray(off + 512, off + 512 + size)
    off += 512 + Math.ceil(size / 512) * 512
    const rel = safeEntryPath(name)
    if (!rel) continue
    const at = path.join(dest, rel)
    if (type === '5') fs.mkdirSync(at, { recursive: true })
    else if (type === '0') {
      fs.mkdirSync(path.dirname(at), { recursive: true })
      fs.writeFileSync(at, body, { mode: mode & 0o755 })
    } else if (type === '2') {
      const target = str(157, 100)
      if (safeEntryPath(path.posix.join(path.posix.dirname(rel), target))) links.push({ at, target })
    }
  }
  // Links last, as copies (they work everywhere). A link can point at another
  // link, so repeat until nothing more resolves.
  let pending = links
  while (pending.length) {
    const left = pending.filter((l) => {
      const from = path.join(path.dirname(l.at), l.target)
      if (!fs.existsSync(from)) return true
      fs.copyFileSync(from, l.at)
      return false
    })
    if (left.length === pending.length) break
    pending = left
  }
}

/** Unpack a .zip (the Windows bundle). */
export async function extractZip(buf: Buffer, dest: string): Promise<void> {
  const zip = await JSZip.loadAsync(buf)
  for (const entry of Object.values(zip.files)) {
    const rel = safeEntryPath(entry.name)
    if (!rel) continue
    const at = path.join(dest, rel)
    if (entry.dir) {
      fs.mkdirSync(at, { recursive: true })
      continue
    }
    fs.mkdirSync(path.dirname(at), { recursive: true })
    fs.writeFileSync(at, await entry.async('nodebuffer'))
  }
}

/**
 * Download Piper (when it isn't here yet) and one voice, after the user asked.
 * Reports progress as `VoicePullProgress` with `model: "piper:<voice id>"`.
 */
export async function installPiper(
  voiceId: string,
  onProgress: (p: VoicePullProgress) => void,
  deps: PiperDeps = {}
): Promise<VoicePullProgress> {
  const model = `piper:${voiceId}`
  const report = (p: Omit<VoicePullProgress, 'model'>): VoicePullProgress => {
    const full = { model, ...p }
    onProgress(full)
    return full
  }
  const fail = (error: string) => report({ status: 'error', done: true, error })
  const voice = findPiperVoice(voiceId)
  if (!voice) return fail('That voice isn’t one Vault offers.')
  const asset = piperAsset(deps.platform, deps.arch)
  if (!asset) return fail(piperStatus('', deps).note as string)
  const fetchImpl = deps.fetchImpl ?? fetch
  const env = deps.env ?? process.env
  try {
    if (!piperEngineInstalled(deps)) {
      const buf = await download(`${RELEASE_URL}/${asset.file}`, asset, (completed, total) => report({ status: 'Downloading Piper', completed, total }), fetchImpl)
      report({ status: 'Unpacking Piper' })
      const dir = engineDir(env)
      const tmp = `${dir}.partial`
      fs.rmSync(tmp, { recursive: true, force: true })
      fs.mkdirSync(tmp, { recursive: true })
      if (asset.file.endsWith('.zip')) await extractZip(buf, tmp)
      else extractTarGz(buf, tmp)
      if (!fs.existsSync(path.join(tmp, asset.exe))) throw new Error('The Piper download didn’t contain the program.')
      fs.chmodSync(path.join(tmp, asset.exe), 0o755)
      fs.rmSync(dir, { recursive: true, force: true })
      fs.renameSync(tmp, dir)
    }
    if (!piperVoiceInstalled(voice.id, env)) {
      const p = voicePaths(voice, env)
      fs.mkdirSync(p.dir, { recursive: true })
      const json = await download(`${VOICES_URL}/${voice.dir}/${voice.id}.onnx.json`, voice.files.json, () => undefined, fetchImpl)
      const onnx = await download(`${VOICES_URL}/${voice.dir}/${voice.id}.onnx`, voice.files.onnx, (completed, total) => report({ status: `Downloading ${voice.label}`, completed, total }), fetchImpl)
      fs.writeFileSync(p.card, `${voice.label}\nLicense: ${voice.license}\nDataset: ${voice.licenseUrl}\nSource: ${VOICES_URL}/${voice.dir}/MODEL_CARD\n`)
      fs.writeFileSync(p.json, json)
      fs.writeFileSync(`${p.onnx}.partial`, onnx)
      fs.renameSync(`${p.onnx}.partial`, p.onnx)
    }
    return report({ status: 'success', done: true })
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err))
  }
}

/**
 * Speak `text` with Piper: one run of the program per request, WAV on stdout.
 * Errors come back as plain words; the caller falls back to the system voice.
 */
export function piperSpeak(
  text: string,
  voiceId: string,
  deps: PiperDeps = {}
): Promise<{ ok: true; audio: Uint8Array } | { ok: false; error: string }> {
  const input = (text ?? '').replace(/\s+/g, ' ').trim().slice(0, PIPER_MAX_CHARS)
  if (!input) return Promise.resolve({ ok: false, error: 'Nothing to say.' })
  const voice = findPiperVoice(voiceId)
  const exe = exePath(deps)
  if (!voice || !exe || !piperEngineInstalled(deps) || !piperVoiceInstalled(voice.id, deps.env)) {
    return Promise.resolve({ ok: false, error: 'The Piper voice isn’t downloaded. Download it in Settings → Voice.' })
  }
  const model = voicePaths(voice, deps.env).onnx
  const timeoutMs = deps.timeoutMs ?? SPEAK_TIMEOUT_MS
  return new Promise((resolve) => {
    let settled = false
    const done = (r: { ok: true; audio: Uint8Array } | { ok: false; error: string }) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(r)
    }
    const child = (deps.spawnImpl ?? nodeSpawn)(exe, ['--model', model, '--output_file', '-', '--quiet'], {
      cwd: path.dirname(exe),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    const out: Buffer[] = []
    let err = ''
    const timer = setTimeout(() => {
      child.kill()
      done({ ok: false, error: `Piper took longer than ${Math.round(timeoutMs / 1000)}s.` })
    }, timeoutMs)
    child.stdout?.on('data', (c: Buffer) => out.push(c))
    child.stderr?.on('data', (c: Buffer) => {
      err = (err + c.toString()).slice(-400)
    })
    child.on('error', (e) => done({ ok: false, error: `Piper didn’t start: ${e.message}` }))
    child.on('close', (code) => {
      const audio = Buffer.concat(out)
      if (code === 0 && audio.byteLength > 44) done({ ok: true, audio: new Uint8Array(audio) })
      else done({ ok: false, error: `Piper stopped (exit ${code})${err.trim() ? `: ${err.trim().split('\n').pop()}` : ''}` })
    })
    child.stdin?.end(`${input}\n`)
  })
}
