/**
 * Browser audio for voice study (#413): the microphone (raw samples plus a level
 * per frame for turn detection) and spoken replies (the speech provider's WAV,
 * or the operating system's voices through the Web Speech API).
 */
import type { VoiceSettings, VoiceStatus } from '../../../electron/types'
import { downsample, encodeWav, rms } from './speech'

/** Why the microphone couldn't start, in plain words. */
export function micErrorMessage(err: unknown, snap: boolean): string {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : ''
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return snap
      ? 'Vault can’t use the microphone. In a terminal, run: sudo snap connect local-knowledge-vault:audio-record, then try again. You can keep typing.'
      : 'Vault can’t use the microphone. Allow microphone access for Vault in your system settings, then try again. You can keep typing.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. Plug one in, or keep typing.'
  return `The microphone didn’t start${err instanceof Error && err.message ? `: ${err.message}` : ''}. You can keep typing.`
}

export interface MicCapture {
  /** Stop listening and return the recording as a 16 kHz mono WAV (null when nothing was captured). */
  stop: () => Promise<Uint8Array | null>
  /** Drop everything but the last `ms` of audio, e.g. silence before the learner speaks (#437). */
  keepLast: (ms: number) => void
  /** Stop without keeping the audio. */
  cancel: () => void
}

/** Start the microphone. `onLevel` gets the RMS level of each ~85 ms frame. */
export async function startMic(onLevel?: (level: number, now: number) => void): Promise<MicCapture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  })
  const Ctx = window.AudioContext
  const ctx = new Ctx()
  const source = ctx.createMediaStreamSource(stream)
  // ScriptProcessor is deprecated but synchronous and dependency-free; an
  // AudioWorklet would need a separate module file in the build.
  const node = ctx.createScriptProcessor(4096, 1, 1)
  const chunks: Float32Array[] = []
  let open = true
  node.onaudioprocess = (e: AudioProcessingEvent) => {
    if (!open) return
    const frame = new Float32Array(e.inputBuffer.getChannelData(0))
    chunks.push(frame)
    onLevel?.(rms(frame), performance.now())
  }
  source.connect(node)
  node.connect(ctx.destination)
  const close = () => {
    open = false
    try {
      node.disconnect()
      source.disconnect()
    } catch {
      /* already disconnected */
    }
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close().catch(() => undefined)
  }
  return {
    stop: async () => {
      const rate = ctx.sampleRate
      close()
      const total = chunks.reduce((n, c) => n + c.length, 0)
      if (!total) return null
      const all = new Float32Array(total)
      let at = 0
      for (const c of chunks) {
        all.set(c, at)
        at += c.length
      }
      return encodeWav(downsample(all, rate, 16000), Math.min(rate, 16000))
    },
    keepLast: (ms) => {
      const want = (ms / 1000) * ctx.sampleRate
      let kept = chunks.reduce((n, c) => n + c.length, 0)
      while (chunks.length && kept - chunks[0].length >= want) kept -= chunks.shift()!.length
    },
    cancel: close,
  }
}

export interface Utterance {
  /** Resolves when the speech ends, is stopped, or fails. */
  done: Promise<void>
  stop: () => void
}

const noop: Utterance = { done: Promise.resolve(), stop: () => undefined }

/** OS voices through the Web Speech API, matched by name when one is chosen. */
export function speakWithSystem(text: string, voiceName = '', rate = 1): Utterance {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined' || !text.trim()) return noop
  const u = new SpeechSynthesisUtterance(text)
  const voice = voiceName ? synth.getVoices().find((v) => v.name === voiceName) : undefined
  if (voice) u.voice = voice
  if (rate !== 1) u.rate = rate
  const done = new Promise<void>((resolve) => {
    u.onend = () => resolve()
    u.onerror = () => resolve()
  })
  synth.speak(u)
  return { done, stop: () => synth.cancel() }
}

/** Play WAV bytes from the speech provider. */
export function playWav(bytes: Uint8Array): Utterance {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'audio/wav' }))
  const audio = new Audio(url)
  let finish: () => void = () => undefined
  const done = new Promise<void>((resolve) => {
    finish = () => {
      URL.revokeObjectURL(url)
      resolve()
    }
  })
  audio.onended = finish
  audio.onerror = finish
  audio.play().catch(finish)
  return {
    done,
    stop: () => {
      audio.pause()
      finish()
    },
  }
}

/**
 * Whether replies should come from Vault's main process (the speech provider's
 * voice, or the local Piper voice, #415) rather than the OS voices.
 */
export function providerVoiceReady(settings: VoiceSettings, status: VoiceStatus | null): boolean {
  const piper = !!status?.piper?.ready
  if (settings.output === 'piper') return piper
  return settings.output === 'provider' && (!!status?.canSpeak || piper)
}

/**
 * One spoken reply: the provider voice when it's available, otherwise (or when
 * the provider call fails) the system voice. `onFallback` hears why.
 */
export function speakText(
  text: string,
  settings: VoiceSettings,
  status: VoiceStatus | null,
  onFallback?: (reason: string) => void
): Utterance {
  if (!text.trim()) return noop
  if (!providerVoiceReady(settings, status) || !window.lkv?.voice?.speak) {
    return speakWithSystem(text, settings.output === 'system' ? settings.voice : '')
  }
  let stopped = false
  let inner: Utterance | null = null
  const done = (async () => {
    const res = await window.lkv.voice.speak(text)
    if (stopped) return
    if (res.ok) inner = playWav(res.audio)
    else {
      onFallback?.(res.error)
      inner = speakWithSystem(text)
    }
    await inner.done
  })()
  return {
    done,
    stop: () => {
      stopped = true
      inner?.stop()
    },
  }
}

/** Spoken sentences that can keep arriving while earlier ones play (#414). */
export interface SpeechQueue extends Utterance {
  /** Add a sentence to say after the ones already queued. */
  push: (sentence: string) => void
  /** No more sentences are coming; `done` resolves after the last one. */
  end: () => void
}

/**
 * Say sentences in order as they arrive, fetching the next sentence's audio
 * from the speech provider while the current one plays (#413, #414). Provider
 * failures fall back to the system voice for that sentence.
 */
export function createSpeechQueue(
  settings: VoiceSettings,
  status: VoiceStatus | null,
  onFallback?: (reason: string) => void,
  /** System voices only: below 1 is slower ("slower" in Teach mode). Provider voices have no speed setting. */
  rate = 1
): SpeechQueue {
  const pending: string[] = []
  let ended = false
  let stopped = false
  let current: Utterance | null = null
  let wake: (() => void) | null = null
  const nudge = () => {
    const w = wake
    wake = null
    w?.()
  }
  const next = async (): Promise<string | null> => {
    while (!pending.length && !ended && !stopped) await new Promise<void>((r) => (wake = r))
    return stopped ? null : (pending.shift() ?? null)
  }
  const provider = providerVoiceReady(settings, status) && !!window.lkv?.voice?.speak
  const systemVoice = settings.output === 'system' ? settings.voice : ''
  const done = (async () => {
    if (!provider) {
      for (let s = await next(); s !== null; s = await next()) {
        current = speakWithSystem(s, systemVoice, rate)
        await current.done
      }
      return
    }
    let sentence = await next()
    let audio = sentence !== null ? window.lkv.voice.speak(sentence) : null
    while (sentence !== null && audio) {
      const res = await audio
      // Prefetch the next sentence, if it's here already, while this one plays.
      let upcoming: string | null | undefined = pending.length ? pending.shift()! : undefined
      let upcomingAudio = upcoming ? window.lkv.voice.speak(upcoming) : null
      if (stopped) return
      if (res.ok) current = playWav(res.audio)
      else {
        onFallback?.(res.error)
        current = speakWithSystem(sentence)
      }
      await current.done
      if (upcoming === undefined) {
        upcoming = await next()
        upcomingAudio = upcoming !== null ? window.lkv.voice.speak(upcoming) : null
      }
      sentence = upcoming
      audio = upcomingAudio
    }
  })()
  return {
    done,
    push: (sentence) => {
      if (ended || stopped || !sentence.trim()) return
      pending.push(sentence)
      nudge()
    },
    end: () => {
      ended = true
      nudge()
    },
    stop: () => {
      stopped = true
      current?.stop()
      nudge()
    },
  }
}

/**
 * Speak sentences one after another, fetching the next sentence's audio while
 * the current one plays, so a long reply starts talking after its first sentence.
 */
export function speakSentences(
  sentences: string[],
  settings: VoiceSettings,
  status: VoiceStatus | null,
  onFallback?: (reason: string) => void,
  /** System voices only: below 1 is slower ("slower" in Teach mode). Provider voices have no speed setting. */
  rate = 1
): Utterance {
  const q = createSpeechQueue(settings, status, onFallback, rate)
  for (const s of sentences) q.push(s)
  q.end()
  return q
}

/** OS voice names (they load asynchronously in Chromium). */
export function systemVoiceNames(): string[] {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
  if (!synth) return []
  return [...new Set(synth.getVoices().map((v) => v.name).filter(Boolean))]
}
