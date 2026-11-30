import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatStreamEvent } from '../../electron/types'
import { VOICE_SETTINGS, lkvMock, makeMessage, makeSession, makeVoiceStatus } from './lkv'

const queues: Array<{ pushed: string[]; ended: boolean; stop: ReturnType<typeof vi.fn> }> = []
vi.mock('../../src/features/voice/audio', async (orig) => {
  const real = await orig<typeof import('../../src/features/voice/audio')>()
  return {
    ...real,
    createSpeechQueue: vi.fn(() => {
      const q = { pushed: [] as string[], ended: false, stop: vi.fn() }
      queues.push(q)
      return { done: Promise.resolve(), push: (s: string) => q.pushed.push(s), end: () => (q.ended = true), stop: q.stop }
    }),
  }
})

import { createStreamingSpeaker, newStreamId, sendChatStreaming } from '../../src/features/voice/streamingReply'

const result = { assistant: makeMessage({ content: 'Done.' }), messages: [], session: makeSession('s_1') }

beforeEach(() => {
  queues.length = 0
})

describe('streaming replies (#414)', () => {
  it('makes unique stream ids', () => {
    expect(newStreamId()).not.toBe(newStreamId())
  })

  it('sends the turn with a stream id and routes only its own events', async () => {
    const lkv = lkvMock()
    let emit: (ev: ChatStreamEvent) => void = () => undefined
    const off = vi.fn()
    lkv.chat.onStream.mockImplementation((cb: typeof emit) => {
      emit = cb
      return off
    })
    lkv.chat.send.mockImplementation(async (input: { streamId?: string }) => {
      emit({ streamId: 'other', type: 'delta', text: 'no' })
      emit({ streamId: input.streamId!, type: 'delta', text: 'yes' })
      emit({ streamId: input.streamId!, type: 'reset' })
      return result
    })
    const listener = { delta: vi.fn(), reset: vi.fn() }
    expect(await sendChatStreaming({ sessionId: 's_1', text: 'q' }, listener)).toBe(result)
    expect(listener.delta).toHaveBeenCalledWith('yes')
    expect(listener.delta).toHaveBeenCalledTimes(1)
    expect(listener.reset).toHaveBeenCalledTimes(1)
    expect(off).toHaveBeenCalled()

    // A failed send still unsubscribes.
    lkv.chat.send.mockRejectedValueOnce(new Error('down'))
    await expect(sendChatStreaming({ sessionId: 's_1', text: 'q' }, listener)).rejects.toThrow('down')
    expect(off).toHaveBeenCalledTimes(2)
  })

  it('just sends the turn on builds without stream events', async () => {
    const lkv = lkvMock()
    ;(lkv.chat as unknown as Record<string, unknown>).onStream = undefined
    lkv.chat.send.mockResolvedValue(result)
    expect(await sendChatStreaming({ sessionId: 's_1', text: 'q' }, { delta: vi.fn(), reset: vi.fn() })).toBe(result)
    expect(lkv.chat.send).toHaveBeenCalledWith({ sessionId: 's_1', text: 'q' })
  })

  it('speaks whole sentences as they stream, then the rest', () => {
    lkvMock()
    const onPreview = vi.fn()
    const onSpeaking = vi.fn()
    const sp = createStreamingSpeaker({ settings: VOICE_SETTINGS, status: makeVoiceStatus(), speak: true, onPreview, onSpeaking })
    expect(sp.streamed).toBe(false)
    sp.delta('Hello there')
    expect(queues).toHaveLength(0)
    sp.delta('. Next')
    expect(sp.streamed).toBe(true)
    expect(onPreview).toHaveBeenLastCalledWith('Hello there. Next')
    expect(onSpeaking).toHaveBeenCalledTimes(1)
    expect(queues[0].pushed).toEqual(['Hello there.'])
    const u = sp.finish('Hello there. Next one.')
    expect(u).not.toBeNull()
    expect(queues[0].pushed).toEqual(['Hello there.', 'Next'])
    expect(queues[0].ended).toBe(true)
  })

  it('drops what streamed on reset, and speaks the whole reply when nothing streamed', () => {
    lkvMock()
    const onPreview = vi.fn()
    const sp = createStreamingSpeaker({ settings: VOICE_SETTINGS, status: null, speak: true, onPreview })
    sp.delta('Wrong one. And')
    sp.reset()
    expect(queues[0].stop).toHaveBeenCalled()
    expect(onPreview).toHaveBeenLastCalledWith('')
    expect(sp.streamed).toBe(false)
    sp.finish('Offline answer [itm_1]. Second.')
    expect(queues[1].pushed).toEqual(['Offline answer.', 'Second.'])
    // Nothing to say at all.
    const quiet = createStreamingSpeaker({ settings: VOICE_SETTINGS, status: null, speak: true })
    expect(quiet.finish('  ')).toBeNull()
    quiet.reset()
  })

  it('stays silent when spoken replies are off or after stop', () => {
    lkvMock()
    const off = createStreamingSpeaker({ settings: VOICE_SETTINGS, status: null, speak: false })
    off.delta('One. Two')
    expect(off.finish('One. Two.')).toBeNull()
    const stopped = createStreamingSpeaker({ settings: VOICE_SETTINGS, status: null, speak: true })
    stopped.delta('One. Two')
    stopped.stop()
    expect(queues[0].stop).toHaveBeenCalled()
    stopped.delta('. Three. Four')
    expect(stopped.finish('x')).toBeNull()
    expect(queues).toHaveLength(1)
    expect(queues[0].pushed).toEqual(['One.'])
  })
})
