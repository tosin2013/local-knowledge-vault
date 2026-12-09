/**
 * Voice study (#413): a small client for OpenAI-compatible audio routes.
 *
 *   POST {base}/v1/audio/transcriptions   speech to text (Ollama: `lfm3-audio`)
 *   POST {base}/v1/audio/speech           text to speech (Ollama: `phonon` + a voice)
 *
 * Ollama is the default and runs on this computer. Any other OpenAI-compatible
 * provider the user has added goes through the same code path; the settings mark
 * a cloud provider so the user knows audio would leave the machine.
 *
 * Settings live in `lkv-voice-settings.json` in userData. Keys stay in the main
 * process (provider-store) and never reach the renderer.
 */
import fs from 'fs'
import path from 'path'
import { resolveUserDataDir } from './user-data'
import { getProviderConfig, getProviderKey, listProviderConfigs } from './provider-store'
import { joinUrl, readErrorDetail, redactError } from './providers/http'
import { findPiperVoice, installPiper, piperSpeak, piperStatus, type PiperDeps } from './piper'
import type {
  ProviderConfig,
  VoiceProviderOption,
  VoicePullProgress,
  VoiceSettings,
  VoiceSpeakResult,
  VoiceStatus,
  VoiceTranscribeResult,
} from './types'

const SETTINGS_FILE = 'lkv-voice-settings.json'
export const DEFAULT_STT_MODEL = 'lfm3-audio'
export const DEFAULT_TTS_MODEL = 'phonon'
export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  enabled: false,
  spokenReplies: true,
  providerId: 'ollama',
  speechProviderId: '',
  sttModel: DEFAULT_STT_MODEL,
  ttsModel: DEFAULT_TTS_MODEL,
  output: 'provider',
  voice: '',
  piperVoice: '',
}
/** Ollama's `/v1/audio/speech` takes up to 4,096 characters per request. */
export const SPEECH_CHUNK_CHARS = 4000
/** Recordings are short spoken answers; 25 MB of 16 kHz mono WAV is over 13 minutes. */
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024
const STATUS_TIMEOUT_MS = 4000
const AUDIO_TIMEOUT_MS = 120_000

type FetchLike = typeof fetch

export interface VoiceDeps {
  fetchImpl?: FetchLike
  /** Defaults to the SNAP environment variable. */
  isSnap?: boolean
  timeoutMs?: number
  /** Piper (#415): download folder, platform and process overrides for tests. */
  piper?: PiperDeps
}

/**
 * Phonon's 40M checkpoints are licensed CC BY-NC (non-commercial), so Vault only
 * uses the Apache-2.0 `phonon`. Matches `phonon-40m`, `phonon:40m`, `phonon_40M-en` …
 */
export function isNonCommercialSpeechModel(model: string): boolean {
  return /(^|[-_:./])40m($|[-_:./])/i.test((model ?? '').trim())
}

function cleanModel(v: unknown, fallback: string): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s || s.length > 200 || /\s/.test(s)) return fallback
  return s
}

/** Validate a stored or incoming settings object. Pure. */
export function sanitizeVoiceSettings(raw: Partial<VoiceSettings> | null | undefined, base: VoiceSettings = DEFAULT_VOICE_SETTINGS): VoiceSettings {
  const r = raw ?? {}
  const providerId = typeof r.providerId === 'string' && r.providerId.trim() ? r.providerId.trim().slice(0, 200) : base.providerId
  let ttsModel = cleanModel(r.ttsModel, base.ttsModel)
  if (isNonCommercialSpeechModel(ttsModel)) ttsModel = DEFAULT_TTS_MODEL
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : base.enabled,
    spokenReplies: typeof r.spokenReplies === 'boolean' ? r.spokenReplies : base.spokenReplies,
    providerId,
    speechProviderId:
      typeof r.speechProviderId === 'string' ? r.speechProviderId.trim().slice(0, 200) : (base.speechProviderId ?? ''),
    sttModel: cleanModel(r.sttModel, base.sttModel),
    ttsModel,
    output: r.output === 'system' || r.output === 'provider' || r.output === 'piper' ? r.output : base.output,
    voice: typeof r.voice === 'string' ? r.voice.trim().slice(0, 200) : base.voice,
    // Only voices Vault offers (checked licenses); anything else means none.
    piperVoice: typeof r.piperVoice === 'string' ? (findPiperVoice(r.piperVoice.trim()) ? r.piperVoice.trim() : '') : (base.piperVoice ?? ''),
  }
}

function settingsPath(): string {
  return path.join(resolveUserDataDir(), SETTINGS_FILE)
}

export function getVoiceSettings(): VoiceSettings {
  try {
    return sanitizeVoiceSettings(JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) as Partial<VoiceSettings>)
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS }
  }
}

export function setVoiceSettings(patch: Partial<VoiceSettings>): VoiceSettings {
  const next = sanitizeVoiceSettings(patch, getVoiceSettings())
  fs.writeFileSync(settingsPath(), JSON.stringify(next, null, 2), 'utf8')
  return next
}

/** The provider for spoken replies (#455): `speechProviderId`, else the listening provider. */
export function speakingProviderId(s: Pick<VoiceSettings, 'providerId' | 'speechProviderId'>): string {
  return s.speechProviderId || s.providerId
}

/* ---- Provider resolution ---- */

export interface AudioTarget {
  id: string
  label: string
  /** Ends with `/v1`: the OpenAI-compatible root. */
  apiBase: string
  /** The provider's own base URL (Ollama's native API lives here). */
  baseUrl: string
  ollama: boolean
  local: boolean
  apiKey: string | null
}

/** Providers that can serve OpenAI-compatible audio routes (Anthropic cannot). */
export function voiceProviderOptions(list: ProviderConfig[] = listProviderConfigs()): VoiceProviderOption[] {
  return list
    .filter((p) => p.kind === 'ollama' || p.kind === 'openai-compatible')
    .map((p) => ({ id: p.id, label: p.label, local: p.local, ollama: p.kind === 'ollama' }))
}

export function resolveAudioTarget(
  providerId: string,
  lookup: (id: string) => ProviderConfig | undefined = getProviderConfig,
  keyFor: (id: string, presetId?: string) => string | null = getProviderKey
): AudioTarget | null {
  const p = lookup(providerId)
  if (!p || (p.kind !== 'ollama' && p.kind !== 'openai-compatible')) return null
  const ollama = p.kind === 'ollama'
  const baseUrl = p.baseUrl.replace(/\/+$/, '')
  const apiBase = ollama || !/\/v\d+$/.test(baseUrl) ? joinUrl(baseUrl, '/v1') : baseUrl
  return { id: p.id, label: p.label, apiBase, baseUrl, ollama, local: p.local, apiKey: keyFor(p.id, p.presetId) }
}

function authHeaders(t: AudioTarget): Record<string, string> {
  return t.apiKey ? { Authorization: `Bearer ${t.apiKey}` } : {}
}

async function timed(fetchImpl: FetchLike, url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new Error(`Timed out after ${Math.round(ms / 1000)}s`)
    throw err
  } finally {
    clearTimeout(timer)
  }
}

function errText(err: unknown): string {
  return redactError(err instanceof Error ? err.message : String(err))
}

/** `phonon` matches an installed `phonon:latest`; `lfm3-audio:2b` matches exactly. */
export function hasModel(installed: string[], model: string): boolean {
  const want = model.trim().toLowerCase()
  return installed.some((n) => {
    const name = n.toLowerCase()
    return name === want || name === `${want}:latest` || (!want.includes(':') && name.startsWith(`${want}:`))
  })
}

/* ---- Status ---- */

/**
 * Whether the speech provider could speak at the last status check, per
 * provider and model (#415). `speak` skips straight to Piper when it couldn't.
 */
const providerSpeaks = new Map<string, boolean>()
const speaksKey = (s: Pick<VoiceSettings, 'providerId' | 'speechProviderId' | 'ttsModel'>) => `${speakingProviderId(s)}\n${s.ttsModel}`

/** Tests: forget what the last status checks found. */
export function resetVoiceStatusCache(): void {
  providerSpeaks.clear()
}

export async function voiceStatus(settings: VoiceSettings = getVoiceSettings(), deps: VoiceDeps = {}): Promise<VoiceStatus> {
  const status = await combinedStatus(settings, deps)
  providerSpeaks.set(speaksKey(settings), status.canSpeak)
  const piper = piperStatus(settings.piperVoice ?? '', deps.piper)
  const piperLabel = piper.voices.find((v) => v.id === piper.voice)?.label
  if (piper.ready && (settings.output === 'piper' || !status.canSpeak)) {
    return { ...status, piper, ttsHint: `Spoken replies use the Piper voice ${piperLabel}, on this computer.` }
  }
  return { ...status, piper }
}

/**
 * Listening and speaking can use different providers (#455). Each is checked on
 * its own; listening fields come from the first, speaking fields from the second.
 */
async function combinedStatus(settings: VoiceSettings, deps: VoiceDeps): Promise<VoiceStatus> {
  const listen = await providerStatus(settings, deps)
  const speakId = speakingProviderId(settings)
  const spk = speakId === settings.providerId ? listen : await providerStatus({ ...settings, providerId: speakId }, deps)
  const { ttsHint: _listenTtsHint, suggested: listenSuggested, ...rest } = listen
  const suggested = { ...(listenSuggested?.sttModel ? { sttModel: listenSuggested.sttModel } : {}), ...(spk.suggested?.ttsModel ? { ttsModel: spk.suggested.ttsModel } : {}) }
  return {
    ...rest,
    canSpeak: spk.canSpeak,
    voices: spk.voices,
    ...(spk.ttsHint ? { ttsHint: spk.ttsHint } : {}),
    ...(Object.keys(suggested).length ? { suggested } : {}),
    speechProviderId: speakId,
    speechProviderLabel: spk.providerLabel,
    speechLocal: spk.local,
    speechOllama: spk.ollama,
    speechReachable: spk.reachable,
    ...(spk.models ? { speechModels: spk.models } : {}),
  }
}

async function providerStatus(settings: VoiceSettings, deps: VoiceDeps): Promise<VoiceStatus> {
  const fetchImpl = deps.fetchImpl ?? fetch
  const snap = deps.isSnap ?? !!process.env.SNAP
  const providers = voiceProviderOptions()
  const target = resolveAudioTarget(settings.providerId)
  const base: VoiceStatus = {
    providerId: settings.providerId,
    providerLabel: target?.label ?? settings.providerId,
    local: target?.local ?? true,
    ollama: target?.ollama ?? false,
    reachable: false,
    canTranscribe: false,
    canSpeak: false,
    sttModel: settings.sttModel,
    ttsModel: settings.ttsModel,
    voices: [],
    snap,
    providers,
  }
  if (!target) {
    return { ...base, sttHint: 'Pick a provider for speech in Settings → Voice. Until then, type your answers.' }
  }
  const ms = deps.timeoutMs ?? STATUS_TIMEOUT_MS
  if (target.ollama) {
    let installed: string[]
    try {
      const res = await timed(fetchImpl, joinUrl(target.baseUrl, '/api/tags'), { headers: authHeaders(target) }, ms)
      if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`)
      const data = (await res.json()) as { models?: Array<{ name?: string; model?: string }> }
      installed = (data.models ?? []).map((m) => String(m.name ?? m.model ?? '')).filter(Boolean)
    } catch {
      return {
        ...base,
        sttHint: 'Ollama isn’t running, so Vault can’t hear you yet. Start Ollama, or type your answers.',
        ttsHint: 'Spoken replies use your computer’s built-in voices until Ollama is running.',
      }
    }
    const canTranscribe = hasModel(installed, settings.sttModel)
    const canSpeak = hasModel(installed, settings.ttsModel)
    let voices: string[] = []
    if (canSpeak) voices = await ollamaVoices(target, settings.ttsModel, fetchImpl, ms)
    return {
      ...base,
      reachable: true,
      canTranscribe,
      canSpeak,
      voices,
      ...(canTranscribe
        ? {}
        : { sttHint: `To answer out loud, download the speech-to-text model: ollama pull ${settings.sttModel}. You can keep typing meanwhile.` }),
      ...(canSpeak
        ? {}
        : {
            ttsHint: `Spoken replies use your computer’s built-in voices. For Ollama voices, download ${settings.ttsModel} (ollama pull ${settings.ttsModel}); Ollama currently runs it on Apple Silicon Macs.`,
          }),
    }
  }
  // Another OpenAI-compatible provider (#453): its `/models` list says which models
  // this key may use. A model that isn't listed won't work, so say so here instead
  // of at the first recording. A server that lists nothing gets the benefit of the doubt.
  let res: Response
  try {
    res = await timed(fetchImpl, joinUrl(target.apiBase, '/models'), { headers: authHeaders(target) }, ms)
  } catch {
    return { ...base, sttHint: `Vault couldn’t reach ${target.label}. Type your answers, or pick another provider for speech.` }
  }
  if (!res.ok) {
    return { ...base, sttHint: `${target.label} answered HTTP ${res.status}. Check the provider in Settings, or type your answers.` }
  }
  const models = await listedModels(res)
  if (!models.length) return { ...base, reachable: true, canTranscribe: true, canSpeak: true }
  // A listening model (whisper-…) can't speak, and a voice model can't listen, even when listed.
  const canTranscribe = hasModel(models, settings.sttModel) && !isSpeechOutputModel(settings.sttModel)
  const canSpeak = hasModel(models, settings.ttsModel) && !isSpeechInputModel(settings.ttsModel)
  const some = models.slice(0, 8).join(', ') + (models.length > 8 ? ', …' : '')
  // Kokoro-FastAPI and similar servers list their voices; Ollama's come from /api/show above.
  const voices = canSpeak ? await openAIVoices(target, fetchImpl, ms) : []
  return {
    ...base,
    reachable: true,
    canTranscribe,
    canSpeak,
    voices,
    models,
    suggested: suggestSpeechModels(models),
    ...(canTranscribe
      ? {}
      : {
          sttHint: hasModel(models, settings.sttModel)
            ? `${settings.sttModel} is a speech model, not speech to text. Choose ${target.label}’s speech-to-text model below.`
            : `${target.label} doesn’t offer ${settings.sttModel}. Choose its speech-to-text model below (it offers ${some}).`,
        }),
    ...(canSpeak
      ? {}
      : {
          ttsHint: hasModel(models, settings.ttsModel)
            ? `${settings.ttsModel} only listens, so spoken replies use your computer’s voices. Choose a speech model below if ${target.label} has one.`
            : `${target.label} doesn’t offer ${settings.ttsModel}, so spoken replies use your computer’s voices. Choose its speech model below if it has one.`,
        }),
  }
}

/**
 * Voice names from `GET /v1/audio/voices` (Kokoro-FastAPI: `{ voices: [{ id, name }] }`;
 * plain lists of strings work too). Empty when the server has no such route.
 */
export async function openAIVoices(t: AudioTarget, fetchImpl: FetchLike = fetch, ms = STATUS_TIMEOUT_MS): Promise<string[]> {
  try {
    const res = await timed(fetchImpl, joinUrl(t.apiBase, '/audio/voices'), { headers: authHeaders(t) }, ms)
    if (!res.ok) return []
    const body = (await res.json()) as unknown
    const raw = Array.isArray(body) ? body : body && typeof body === 'object' && Array.isArray((body as { voices?: unknown }).voices) ? (body as { voices: unknown[] }).voices : []
    const names = raw
      .map((v) => {
        if (typeof v === 'string') return v
        if (v && typeof v === 'object') {
          const o = v as { id?: unknown; name?: unknown }
          return typeof o.id === 'string' ? o.id : typeof o.name === 'string' ? o.name : ''
        }
        return ''
      })
      .map((s) => s.trim())
      .filter((s) => s && s.length <= 200 && !/\s/.test(s))
    return [...new Set(names)].slice(0, 200)
  } catch {
    return []
  }
}

/** Model ids from an OpenAI-style `/models` answer (`{ data: [{ id }] }`); empty when unreadable. */
async function listedModels(res: Response): Promise<string[]> {
  try {
    const body = (await res.json()) as { data?: unknown }
    const ids = (Array.isArray(body.data) ? body.data : [])
      .map((m) => (m && typeof m === 'object' && typeof (m as { id?: unknown }).id === 'string' ? (m as { id: string }).id.trim() : ''))
      .filter((s) => s && s.length <= 200)
    return [...new Set(ids)].slice(0, 500)
  } catch {
    return []
  }
}

const STT_HINT = /whisper|transcri|speech-to-text|\bstt\b|\basr\b|parakeet|lfm\d*-audio|voxtral/i
const TTS_HINT = /\btts\b|tts-|-tts|text-to-speech|kokoro|phonon|piper|orpheus/i

/** Looks like a speech-to-text model (`whisper-small`, `gpt-4o-transcribe`…). Pure. */
export function isSpeechInputModel(model: string): boolean {
  return STT_HINT.test(model) && !TTS_HINT.test(model)
}

/** Looks like a text-to-speech model (`tts-1`, `kokoro`…). Pure. */
export function isSpeechOutputModel(model: string): boolean {
  return TTS_HINT.test(model) && !STT_HINT.test(model)
}

/**
 * Likely speech-to-text and speech models among a provider's models (#453), so
 * picking a provider in Settings → Voice picks usable models too. Pure.
 */
export function suggestSpeechModels(models: string[]): { sttModel?: string; ttsModel?: string } {
  const sttModel = models.find((m) => STT_HINT.test(m))
  const voices = models.filter((m) => TTS_HINT.test(m) && !STT_HINT.test(m) && !isNonCommercialSpeechModel(m))
  // A named voice model (Kokoro-FastAPI also lists `tts-1` aliases first) reads better in Settings.
  const ttsModel = voices.find((m) => /kokoro|phonon/i.test(m)) ?? voices[0]
  return { ...(sttModel ? { sttModel } : {}), ...(ttsModel ? { ttsModel } : {}) }
}

/** Voice names from Ollama's `/api/show` (`voices`); empty when it lists none. */
export async function ollamaVoices(t: AudioTarget, model: string, fetchImpl: FetchLike = fetch, ms = STATUS_TIMEOUT_MS): Promise<string[]> {
  try {
    const res = await timed(
      fetchImpl,
      joinUrl(t.baseUrl, '/api/show'),
      { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders(t) }, body: JSON.stringify({ model }) },
      ms
    )
    if (!res.ok) return []
    const data = (await res.json()) as { voices?: unknown }
    const raw = Array.isArray(data.voices) ? data.voices : []
    const names = raw
      .map((v) => (typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as { name?: unknown }).name === 'string' ? (v as { name: string }).name : ''))
      .map((s) => s.trim())
      .filter(Boolean)
    return [...new Set(names)].slice(0, 200)
  } catch {
    return []
  }
}

/* ---- Speech to text ---- */

export async function transcribe(
  audio: Uint8Array | ArrayBuffer,
  settings: VoiceSettings = getVoiceSettings(),
  deps: VoiceDeps = {}
): Promise<VoiceTranscribeResult> {
  const bytes = audio instanceof Uint8Array ? audio : new Uint8Array(audio ?? new ArrayBuffer(0))
  if (!bytes.byteLength) return { ok: false, error: 'Vault didn’t hear anything. Try again a little closer to the mic.' }
  if (bytes.byteLength > MAX_AUDIO_BYTES) return { ok: false, error: 'That recording is too long. Keep spoken answers under a few minutes.' }
  const target = resolveAudioTarget(settings.providerId)
  if (!target) return { ok: false, error: 'No speech provider is set up. Pick one in Settings → Voice.' }
  const form = new FormData()
  form.append('model', settings.sttModel)
  form.append('response_format', 'json')
  form.append('file', new Blob([new Uint8Array(bytes)], { type: 'audio/wav' }), 'answer.wav')
  try {
    const res = await timed(
      deps.fetchImpl ?? fetch,
      joinUrl(target.apiBase, '/audio/transcriptions'),
      { method: 'POST', headers: authHeaders(target), body: form },
      deps.timeoutMs ?? AUDIO_TIMEOUT_MS
    )
    if (!res.ok) {
      const detail = await readErrorDetail(res, target.label)
      if (res.status === 404 && target.ollama) {
        return { ok: false, error: `${detail}. Download the speech-to-text model with: ollama pull ${settings.sttModel}` }
      }
      return { ok: false, error: detail }
    }
    const raw = await res.text()
    let text = raw
    try {
      const body = JSON.parse(raw) as { text?: unknown }
      text = typeof body.text === 'string' ? body.text : ''
    } catch {
      /* response_format=text servers answer with the plain transcript */
    }
    return { ok: true, text: text.trim() }
  } catch (err) {
    return { ok: false, error: errText(err) }
  }
}

/* ---- Text to speech ---- */

/** Split text at paragraph, then sentence, then word breaks so each piece fits one request. Pure. */
export function splitForSpeech(text: string, max = SPEECH_CHUNK_CHARS): string[] {
  const out: string[] = []
  const push = (s: string) => {
    const t = s.trim()
    if (t) out.push(t)
  }
  let cur = ''
  const pieces = (text ?? '').split(/(?<=[.!?])\s+|\n{2,}/)
  for (const piece of pieces) {
    if (piece.length > max) {
      push(cur)
      cur = ''
      let rest = piece
      while (rest.length > max) {
        const cut = rest.lastIndexOf(' ', max)
        const at = cut > 0 ? cut : max
        push(rest.slice(0, at))
        rest = rest.slice(at)
      }
      cur = rest
      continue
    }
    if ((cur ? cur.length + 1 : 0) + piece.length > max) {
      push(cur)
      cur = piece
    } else {
      cur = cur ? `${cur} ${piece}` : piece
    }
  }
  push(cur)
  return out
}

export interface WavParts {
  /** The 16-byte `fmt ` payload. */
  fmt: Uint8Array
  data: Uint8Array
}

function ascii(b: Uint8Array, at: number): string {
  return String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3])
}

/**
 * Read a RIFF/WAVE buffer. Ollama streams WAV with the size fields set to the
 * maximum value (the length isn't known up front), so the data chunk runs to
 * the end of the buffer whenever its stated size is larger than what's there.
 */
export function parseWav(buf: Uint8Array): WavParts | null {
  if (buf.byteLength < 12 || ascii(buf, 0) !== 'RIFF' || ascii(buf, 8) !== 'WAVE') return null
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let at = 12
  let fmt: Uint8Array | null = null
  while (at + 8 <= buf.byteLength) {
    const id = ascii(buf, at)
    const size = view.getUint32(at + 4, true)
    const start = at + 8
    if (id === 'fmt ') fmt = buf.slice(start, start + Math.min(size, 16))
    if (id === 'data') {
      if (!fmt) return null
      const end = Math.min(buf.byteLength, start + size)
      return { fmt, data: buf.slice(start, end - ((end - start) % 2)) }
    }
    at = start + size + (size % 2)
  }
  return null
}

/** One WAV from several with the same format, with correct size fields. Pure. */
export function joinWavs(parts: Uint8Array[]): Uint8Array | null {
  const parsed = parts.map(parseWav)
  if (!parsed.length || parsed.some((p) => !p)) return null
  const fmt = parsed[0]!.fmt
  const dataLen = parsed.reduce((n, p) => n + p!.data.byteLength, 0)
  const out = new Uint8Array(44 + dataLen)
  const view = new DataView(out.buffer)
  const write = (at: number, s: string) => {
    for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i)
  }
  write(0, 'RIFF')
  view.setUint32(4, 36 + dataLen, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  view.setUint32(16, 16, true)
  out.set(fmt.slice(0, 16), 20)
  write(36, 'data')
  view.setUint32(40, dataLen, true)
  let at = 44
  for (const p of parsed) {
    out.set(p!.data, at)
    at += p!.data.byteLength
  }
  return out
}

/**
 * Spoken reply audio (#413, #415). `output: 'piper'` uses only Piper. With
 * `output: 'provider'` the provider's voice comes first; when it can't speak
 * (or fails) and a Piper voice is downloaded, Piper answers instead. An error
 * means the renderer falls back to the computer's own voices.
 */
export async function speak(
  text: string,
  settings: VoiceSettings = getVoiceSettings(),
  deps: VoiceDeps = {}
): Promise<VoiceSpeakResult> {
  const piperVoice = settings.piperVoice ?? ''
  const piperReady = !!piperVoice && piperStatus(piperVoice, deps.piper).ready
  const withPiper = async (why?: string): Promise<VoiceSpeakResult> => {
    const r = await piperSpeak(text, piperVoice, deps.piper)
    if (r.ok) return { ok: true, audio: r.audio, mime: 'audio/wav' }
    return { ok: false, error: why ? `${why}; ${r.error}` : r.error }
  }
  if (settings.output === 'piper') {
    return piperReady ? withPiper() : { ok: false, error: 'The Piper voice isn’t downloaded. Download it in Settings → Voice.' }
  }
  if (piperReady && providerSpeaks.get(speaksKey(settings)) === false) return withPiper()
  const res = await speakWithProvider(text, settings, deps)
  if (!res.ok && piperReady) return withPiper(res.error)
  return res
}

async function speakWithProvider(text: string, settings: VoiceSettings, deps: VoiceDeps): Promise<VoiceSpeakResult> {
  const chunks = splitForSpeech(text)
  if (!chunks.length) return { ok: false, error: 'Nothing to say.' }
  if (isNonCommercialSpeechModel(settings.ttsModel)) {
    return { ok: false, error: 'The 40M speech models are licensed for non-commercial use only. Use phonon.' }
  }
  const target = resolveAudioTarget(speakingProviderId(settings))
  if (!target) return { ok: false, error: 'No speaking provider is set up. Pick one in Settings → Voice.' }
  const wavs: Uint8Array[] = []
  try {
    for (const input of chunks) {
      const res = await timed(
        deps.fetchImpl ?? fetch,
        joinUrl(target.apiBase, '/audio/speech'),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders(target) },
          body: JSON.stringify({
            model: settings.ttsModel,
            input,
            response_format: 'wav',
            ...(settings.voice ? { voice: settings.voice } : {}),
          }),
        },
        deps.timeoutMs ?? AUDIO_TIMEOUT_MS
      )
      if (!res.ok) return { ok: false, error: await readErrorDetail(res, target.label) }
      wavs.push(new Uint8Array(await res.arrayBuffer()))
    }
  } catch (err) {
    return { ok: false, error: errText(err) }
  }
  const audio = joinWavs(wavs)
  if (!audio) return { ok: false, error: `${target.label} didn’t return WAV audio.` }
  return { ok: true, audio, mime: 'audio/wav' }
}

/* ---- Piper download (#415) ---- */

/**
 * Download Piper and a voice after the user pressed the button, then make that
 * voice the Piper voice. Progress goes out as `VoicePullProgress`.
 */
export async function downloadPiperVoice(
  voiceId: string,
  onProgress: (p: VoicePullProgress) => void,
  deps: PiperDeps = {}
): Promise<VoicePullProgress> {
  const end = await installPiper(voiceId, onProgress, deps)
  if (!end.error) setVoiceSettings({ piperVoice: voiceId })
  return end
}

/* ---- Model download (Ollama) ---- */

/**
 * Download a speech model through Ollama's `/api/pull`, reporting progress from
 * its NDJSON stream. Only the configured speech models can be pulled, and never
 * a non-commercial checkpoint.
 */
export async function pullSpeechModel(
  model: string,
  onProgress: (p: VoicePullProgress) => void,
  settings: VoiceSettings = getVoiceSettings(),
  deps: VoiceDeps = {}
): Promise<VoicePullProgress> {
  const name = (model ?? '').trim()
  const fail = (error: string): VoicePullProgress => {
    const p = { model: name, status: 'error', done: true, error }
    onProgress(p)
    return p
  }
  if (name !== settings.sttModel && name !== settings.ttsModel) return fail('Only the speech models in Settings → Voice can be downloaded here.')
  if (isNonCommercialSpeechModel(name)) return fail('The 40M speech models are licensed for non-commercial use only. Use phonon.')
  // The speech model comes from the speaking provider (#455); the speech-to-text model from the listening one.
  const target = resolveAudioTarget(name === settings.sttModel ? settings.providerId : speakingProviderId(settings))
  if (!target?.ollama) return fail('Downloading models works with Ollama only.')
  try {
    const res = await (deps.fetchImpl ?? fetch)(joinUrl(target.baseUrl, '/api/pull'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(target) },
      body: JSON.stringify({ model: name, stream: true }),
    })
    if (!res.ok || !res.body) return fail(await readErrorDetail(res, 'Ollama'))
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    let last: VoicePullProgress = { model: name, status: 'starting' }
    const handle = (line: string): VoicePullProgress | null => {
      if (!line.trim()) return null
      let msg: { status?: unknown; completed?: unknown; total?: unknown; error?: unknown }
      try {
        msg = JSON.parse(line)
      } catch {
        return null
      }
      if (typeof msg.error === 'string') return fail(redactError(msg.error))
      const status = typeof msg.status === 'string' ? msg.status : last.status
      last = {
        model: name,
        status,
        ...(typeof msg.completed === 'number' ? { completed: msg.completed } : {}),
        ...(typeof msg.total === 'number' ? { total: msg.total } : {}),
        ...(status === 'success' ? { done: true } : {}),
      }
      onProgress(last)
      return last.done ? last : null
    }
    for (;;) {
      const { value, done } = await reader.read()
      if (value) buf += decoder.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = done ? '' : (lines.pop() ?? '')
      for (const line of lines) {
        const end = handle(line)
        if (end) return end
      }
      if (done) break
    }
    return fail('The download stopped before it finished.')
  } catch (err) {
    return fail(errText(err))
  }
}
