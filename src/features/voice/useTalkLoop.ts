import { useCallback, useEffect, useRef, useState } from 'react'
import { speakSentences, type Utterance } from './audio'
import { speakableText, splitSentences } from './speech'
import { useMic, type MicPhase } from './useMic'
import { useVoice } from './useVoice'

export type TalkBusy = 'idle' | 'thinking' | 'speaking'

/** How long to wait for the learner once Vault has finished speaking. */
const WAIT_MS = 30000
/** A pause this long ends the learner's turn; long enough to think mid-sentence (#437). */
const TURN_PAUSE_MS = 2000
/** Speech-to-text failures in a row before the conversation stops. */
const MAX_FAILURES = 3

export interface UseTalkLoopOptions {
  /** The button that starts the conversation, named when it pauses. */
  startLabel?: string
}

/**
 * The live status line for a Talk conversation: listening, transcribing,
 * thinking, speaking, or ready while the loop is still on.
 */
export function talkStatusText(phase: MicPhase, busy: TalkBusy, running: boolean): string {
  if (phase === 'listening') return busy === 'speaking' ? 'Speaking… talk to interrupt' : 'Listening…'
  if (phase === 'transcribing') return 'Writing down what you said…'
  if (busy === 'thinking') return 'Checking your notes…'
  if (busy === 'speaking') return 'Speaking…'
  return running ? 'Ready' : ''
}

/**
 * Shared hands-free Talk loop (#413, #426): listen → pause ends the turn →
 * `onTurn` → speak the reply → listen again, until Stop or the turn handler
 * ends the loop. Talking while Vault is speaking interrupts it.
 */
export function useTalkLoop(opts: UseTalkLoopOptions = {}) {
  const voice = useVoice()
  const mic = useMic()
  const [busy, setBusy] = useState<TalkBusy>('idle')
  const [running, setRunning] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const utter = useRef<Utterance | null>(null)
  const runningRef = useRef(false)
  const speakingRef = useRef(false)
  const onTurnRef = useRef<(text: string) => Promise<void>>(async () => undefined)
  const settingsRef = useRef(voice)
  settingsRef.current = voice
  const carryOn = `Press ${opts.startLabel ?? 'Start talking'} to carry on.`

  const stopSpeaking = useCallback(() => {
    utter.current?.stop()
    utter.current = null
    speakingRef.current = false
    setBusy((b) => (b === 'speaking' ? 'idle' : b))
  }, [])

  useEffect(
    () => () => {
      runningRef.current = false
      utter.current?.stop()
    },
    []
  )

  /** Make `u` the speech in progress, so Stop and interrupting silence it; resolves when it ends. */
  const trackSpeech = useCallback((u: Utterance): Promise<void> => {
    utter.current = u
    speakingRef.current = true
    setBusy('speaking')
    return u.done.then(() => {
      if (utter.current === u) {
        utter.current = null
        speakingRef.current = false
        setBusy((b) => (b === 'speaking' ? 'idle' : b))
      }
    })
  }, [])

  /** Let Stop or a new turn silence a reply that hasn't started speaking yet (#414). */
  const holdSpeech = useCallback((stopReply: () => void) => {
    utter.current = { done: Promise.resolve(), stop: stopReply }
  }, [])

  /** Speak a reply when spoken replies are on; resolves when the speech ends. */
  const speak = useCallback((text: string, rate = 1): Promise<void> => {
    const v = settingsRef.current
    if (!v.enabled || !v.settings.spokenReplies) return Promise.resolve()
    utter.current?.stop()
    const u = speakSentences(splitSentences(speakableText(text)), v.settings, v.status, (why) =>
      setNotice(`The speech provider didn’t answer (${why}); using this computer’s voice.`),
      rate
    )
    return trackSpeech(u)
  }, [trackSpeech])

  const setOnTurn = useCallback((fn: (text: string) => Promise<void>) => {
    onTurnRef.current = fn
  }, [])

  const loop = useCallback(async () => {
    let failures = 0
    let failureNotice: string | null = null
    while (runningRef.current) {
      const r = await mic.listen({
        handsFree: true,
        onSpeechStart: () => {
          if (speakingRef.current) stopSpeaking()
        },
        // Vault's own voice shouldn't count as the learner talking; echo
        // cancellation helps, and a higher bar while it speaks does the rest.
        detector: {
          threshold: () => (speakingRef.current ? 0.08 : 0.02),
          silenceMs: TURN_PAUSE_MS,
          maxWaitMs: WAIT_MS,
          // The learner's time to answer starts when Vault stops talking (#437).
          holdWait: () => speakingRef.current,
        },
      })
      if (!runningRef.current || 'cancelled' in r) break
      if ('timeout' in r) {
        setNotice(`Paused: I didn’t hear anything for a while. ${carryOn}`)
        break
      }
      if ('error' in r) {
        // A microphone error won't fix itself; the mic shows why.
        if (!r.retry) break
        failures++
        if (failures >= MAX_FAILURES) {
          setNotice(`Stopped: I couldn’t write down what you said ${MAX_FAILURES} times in a row (${r.error}). ${carryOn}`)
          break
        }
        failureNotice = `I couldn’t write down what you said (${r.error}). I’m still listening, so please say it again.`
        setNotice(failureNotice)
        continue
      }
      failures = 0
      if (failureNotice) {
        const old = failureNotice
        failureNotice = null
        setNotice((n) => (n === old ? null : n))
      }
      await onTurnRef.current(r.text)
    }
    runningRef.current = false
    setRunning(false)
  }, [mic, stopSpeaking, carryOn])

  const start = useCallback(() => {
    setNotice(null)
    runningRef.current = true
    setRunning(true)
    void loop()
  }, [loop])

  const stop = useCallback(() => {
    runningRef.current = false
    setRunning(false)
    mic.cancel()
    stopSpeaking()
  }, [mic, stopSpeaking])

  const canHear = voice.enabled && voice.status?.canTranscribe === true
  const status = talkStatusText(mic.phase, busy, running)

  return {
    voice,
    mic,
    busy,
    setBusy,
    running,
    runningRef,
    speakingRef,
    notice,
    setNotice,
    stopSpeaking,
    speak,
    settingsRef,
    trackSpeech,
    holdSpeech,
    setOnTurn,
    start,
    stop,
    canHear,
    status,
  }
}

