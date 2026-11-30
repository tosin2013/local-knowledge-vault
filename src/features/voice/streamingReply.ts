/**
 * Speak replies while the model is still writing (#414). The chat turn streams
 * pieces of the reply (`chat:stream` events); Vault shows them as they arrive
 * and starts speaking at the first finished sentence. The finished,
 * citation-checked message from `chat.send` still replaces the preview, and
 * citation ids are never spoken, so the grounding contract holds.
 */
import type { ChatSendInput, ChatSendResult, VoiceSettings, VoiceStatus } from '../../../electron/types'
import { createSpeechQueue, type SpeechQueue, type Utterance } from './audio'
import { createSentenceStream, speakableText, splitSentences, streamingPreview } from './speech'

let seq = 0

/** A unique id for one streamed turn. */
export function newStreamId(): string {
  seq += 1
  return `stream-${Date.now().toString(36)}-${seq}`
}

export interface StreamListener {
  /** A piece of the reply as the model writes it. */
  delta: (text: string) => void
  /** Drop what streamed so far: Auto moved on to another provider. */
  reset: () => void
}

/**
 * Send one chat turn and pass its streamed pieces to `listener`. Resolves with
 * the finished turn. Builds without stream events just send the turn.
 */
export async function sendChatStreaming(input: ChatSendInput, listener: StreamListener): Promise<ChatSendResult> {
  const chat = window.lkv.chat
  if (!chat.onStream) return chat.send(input)
  const streamId = newStreamId()
  const off = chat.onStream((ev) => {
    if (ev.streamId !== streamId) return
    if (ev.type === 'delta') listener.delta(ev.text)
    else listener.reset()
  })
  try {
    return await chat.send({ ...input, streamId })
  } finally {
    off()
  }
}

export interface StreamingSpeakerOptions {
  settings: VoiceSettings
  status: VoiceStatus | null
  /** Spoken replies are on. When false, only the preview updates. */
  speak: boolean
  onFallback?: (reason: string) => void
  /** The reply so far, ready to show (no reasoning, no unchecked citation ids). */
  onPreview?: (text: string) => void
  /** Speech started (the first sentence is queued). */
  onSpeaking?: (u: Utterance) => void
}

/**
 * A `StreamListener` that speaks each sentence as soon as it is finished.
 * Call `finish` with the finished reply: it speaks what's left, or the whole
 * reply when nothing streamed (offline answers, greetings, providers that
 * don't stream). `stop` silences it for good, including sentences still to come.
 */
export function createStreamingSpeaker(opts: StreamingSpeakerOptions) {
  let sentences = createSentenceStream()
  let queue: SpeechQueue | null = null
  let raw = ''
  let stopped = false
  const queueFor = (): SpeechQueue => {
    if (!queue) {
      queue = createSpeechQueue(opts.settings, opts.status, opts.onFallback)
      opts.onSpeaking?.(queue)
    }
    return queue
  }
  return {
    delta(text: string): void {
      raw += text
      opts.onPreview?.(streamingPreview(raw))
      if (!opts.speak || stopped) return
      for (const s of sentences.push(text)) queueFor().push(s)
    },
    reset(): void {
      queue?.stop()
      queue = null
      sentences = createSentenceStream()
      raw = ''
      opts.onPreview?.('')
    },
    /** Speak the rest of the finished reply; null when nothing (more) will be said. */
    finish(finalText: string): Utterance | null {
      if (!opts.speak || stopped) return null
      const rest = queue ? sentences.end() : splitSentences(speakableText(finalText))
      if (!queue && !rest.length) return null
      const q = queueFor()
      for (const s of rest) q.push(s)
      q.end()
      return q
    },
    stop(): void {
      stopped = true
      queue?.stop()
    },
    /** Whether any of the reply has streamed in. */
    get streamed(): boolean {
      return raw.length > 0
    },
  }
}
