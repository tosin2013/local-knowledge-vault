import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ExplainBackFeedback } from '../../electron/types'
import { VOICE_SETTINGS, lkvMock, makeMessage, makeReviewItem, makeSession, makeVoiceStatus } from './lkv'

// Speakers and microphone are faked (no audio device in tests).
const spoken: string[] = []
vi.mock('../../src/features/voice/audio', async (orig) => {
  const real = await orig<typeof import('../../src/features/voice/audio')>()
  const utter = (text: string) => {
    spoken.push(text)
    return { done: Promise.resolve(), stop: vi.fn() }
  }
  return {
    ...real,
    startMic: vi.fn(async () => ({ stop: vi.fn().mockResolvedValue(new Uint8Array([82, 73, 70, 70])), cancel: vi.fn(), keepLast: vi.fn() })),
    speakText: vi.fn((text: string) => utter(text)),
    speakSentences: vi.fn((s: string[]) => utter(s.join(' '))),
  }
})

import { ExplainBack, ExplainBackResult, explainPromptText } from '../../src/features/voice/ExplainBack'
import { TalkView } from '../../src/features/voice/TalkView'
import { StudySession } from '../../src/features/study/StudySession'

const CELLS = { id: 'itm_1', title: 'Cells' }
const feedback = (over: Partial<ExplainBackFeedback> = {}): ExplainBackFeedback => ({
  covered: ['Mitochondria make ATP'],
  missing: ['Respiration happens in the matrix'],
  wrong: ['You said the nucleus makes ATP; your note says mitochondria do'],
  say: 'You covered: Mitochondria make ATP. One thing to fix: … You left out: Respiration happens in the matrix.',
  citations: [CELLS],
  ...over,
})

function voiceOn() {
  const lkv = lkvMock()
  lkv.voice.getSettings.mockResolvedValue({ ...VOICE_SETTINGS, enabled: true })
  lkv.voice.status.mockResolvedValue(makeVoiceStatus())
  return lkv
}

beforeEach(() => {
  spoken.length = 0
})

describe('Explain it back in Study (#416)', () => {
  it('asks for an explanation, takes typed and spoken words, and shows covered, to fix and missing with the source', async () => {
    const lkv = voiceOn()
    lkv.teach.explain.mockResolvedValue(feedback())
    const talk = vi.fn()
    const onOpenNote = vi.fn()
    render(<ExplainBack itemId="itm_1" title="Cells" focus="What makes ATP?" onOpenNote={onOpenNote} talk={talk} />)
    fireEvent.click(screen.getByRole('button', { name: 'Explain it back' }))
    expect(screen.getByText(explainPromptText('Cells'))).toBeInTheDocument()
    expect(talk).toHaveBeenCalledWith('Explain “Cells” in your own words. I’ll tell you what you covered, what’s missing and anything that’s off.')
    const check = screen.getByRole('button', { name: 'Check my explanation' })
    expect(check).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Your explanation'), { target: { value: 'The nucleus makes ATP.' } })
    const mic = await screen.findByRole('button', { name: 'Hold to explain out loud' })
    await waitFor(() => expect(mic).toBeEnabled())
    await act(async () => fireEvent.pointerDown(mic))
    await act(async () => fireEvent.pointerUp(mic))
    await waitFor(() => expect(screen.getByLabelText('Your explanation')).toHaveValue('The nucleus makes ATP. spoken answer'))
    fireEvent.click(check)
    expect(await screen.findByTestId('explain-back-result')).toBeInTheDocument()
    expect(lkv.teach.explain).toHaveBeenCalledWith({ itemId: 'itm_1', attempt: 'The nucleus makes ATP. spoken answer', focus: 'What makes ATP?' })
    expect(screen.getByTestId('explain-covered')).toHaveTextContent('You coveredMitochondria make ATP')
    expect(screen.getByTestId('explain-wrong')).toHaveTextContent('your note says mitochondria do')
    expect(screen.getByTestId('explain-missing')).toHaveTextContent('Respiration happens in the matrix')
    expect(talk).toHaveBeenLastCalledWith(feedback().say)
    fireEvent.click(screen.getByRole('button', { name: 'Open note Cells' }))
    expect(onOpenNote).toHaveBeenCalledWith('itm_1')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByTestId('explain-back')).toBeNull()
  })

  it('starts the mic transcript fresh, reports a failed check, and hides without the API', async () => {
    const lkv = voiceOn()
    lkv.teach.explain.mockRejectedValueOnce(new Error('No model')).mockRejectedValueOnce('down')
    render(<ExplainBack itemId="itm_1" title="Cells" focus="" talk={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Explain it back' }))
    const mic = await screen.findByRole('button', { name: 'Hold to explain out loud' })
    await waitFor(() => expect(mic).toBeEnabled())
    await act(async () => fireEvent.pointerDown(mic))
    await act(async () => fireEvent.pointerUp(mic))
    await waitFor(() => expect(screen.getByLabelText('Your explanation')).toHaveValue('spoken answer'))
    fireEvent.click(screen.getByRole('button', { name: 'Check my explanation' }))
    expect(await screen.findByText('No model')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Check my explanation' }))
    expect(await screen.findByText('down')).toBeInTheDocument()
    ;(window.lkv as unknown as { teach: Record<string, unknown> }).teach.explain = undefined
    const { container } = render(<ExplainBack itemId="itm_1" title="Cells" focus="" talk={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the notice, a retry or not-found line, and an empty result', () => {
    const { rerender } = render(<ExplainBackResult feedback={feedback({ notice: 'No AI model answered, so Vault only checked coverage.', wrong: [] })} />)
    expect(screen.getByText(/only checked coverage/)).toBeInTheDocument()
    expect(screen.queryByTestId('explain-wrong')).toBeNull()
    expect(screen.getByText('Source: Cells')).toBeInTheDocument()
    rerender(<ExplainBackResult feedback={feedback({ retry: true, say: 'I didn’t catch an explanation. Try again in your own words.' })} />)
    expect(screen.getByText(/Try again in your own words/)).toBeInTheDocument()
    expect(screen.queryByTestId('explain-covered')).toBeNull()
    rerender(<ExplainBackResult feedback={{ covered: [], missing: [], wrong: [], say: 'I couldn’t find that in your notes.', citations: [], notFound: true }} />)
    expect(screen.getByText('I couldn’t find that in your notes.')).toBeInTheDocument()
    rerender(<ExplainBackResult feedback={{ covered: [], missing: [], wrong: [], say: 'You didn’t cover the main points of your note yet.', citations: [] }} />)
    expect(screen.getByText('You didn’t cover the main points of your note yet.')).toBeInTheDocument()
  })

  it('is offered on a revealed Study card, about that card’s note, and read aloud', async () => {
    const lkv = voiceOn()
    lkv.review.count.mockResolvedValue(1)
    lkv.study.startSession.mockResolvedValue({ sessionId: 'ses_1', cards: [makeReviewItem('itm_1')] })
    render(<StudySession project="" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start session' }))
    await screen.findByTestId('session-question')
    expect(screen.queryByRole('button', { name: 'Explain it back' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'ATP' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reveal answer' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Explain it back' }))
    await waitFor(() => expect(spoken.at(-1)).toMatch(/^Explain “Photosynthesis” in your own words/))
    fireEvent.change(screen.getByLabelText('Your explanation'), { target: { value: 'It fixes carbon.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check my explanation' }))
    await waitFor(() =>
      expect(lkv.teach.explain).toHaveBeenCalledWith({ itemId: 'itm_1', attempt: 'It fixes carbon.', focus: 'What does the Calvin cycle use to fix carbon dioxide?' })
    )
    await waitFor(() => expect(spoken.at(-1)).toMatch(/^You covered/))
  })
})

describe('Explain it back in Talk it through (#416)', () => {
  const cited = () => ({
    assistant: makeMessage({ content: 'Mitochondria make ATP [itm_1].', citations_json: JSON.stringify([CELLS]) }),
    messages: [],
    session: makeSession('s_1'),
  })
  const type = (text: string) => {
    fireEvent.change(screen.getByLabelText('Type a message'), { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  }

  it('asks to explain the last cited note, then gives grounded feedback with its source', async () => {
    const lkv = lkvMock()
    lkv.chat.send.mockResolvedValue(cited())
    lkv.teach.explain.mockResolvedValue(feedback({ notice: 'No AI model answered, so Vault only checked which parts of your note you mentioned.' }))
    render(<TalkView project="Biology" onProjectChange={vi.fn()} />)
    const btn = await screen.findByRole('button', { name: 'Explain it back' })
    expect(btn).toBeDisabled()
    type('What do mitochondria do?')
    await waitFor(() => expect(btn).toBeEnabled())
    fireEvent.click(btn)
    expect(await screen.findByTestId('talk-explain')).toHaveTextContent('Cells')
    expect(screen.getByText(/^Explain “Cells” in your own words/)).toBeInTheDocument()
    expect(screen.getByLabelText('Type a message')).toHaveAttribute('placeholder', 'Type your explanation')
    expect(btn).toBeDisabled()
    type('They make energy for the cell.')
    await waitFor(() => expect(lkv.teach.explain).toHaveBeenCalledWith({ itemId: 'itm_1', attempt: 'They make energy for the cell.' }))
    expect(await screen.findByText(/^You covered: Mitochondria make ATP/)).toBeInTheDocument()
    expect(screen.getByText(/only checked which parts/)).toBeInTheDocument()
    expect(screen.queryByTestId('talk-explain')).toBeNull()
    expect(lkv.chat.send).toHaveBeenCalledTimes(1)
  })

  it('keeps waiting after an empty explanation, can be cancelled, and reports errors', async () => {
    const lkv = lkvMock()
    lkv.chat.send.mockResolvedValue(cited())
    lkv.teach.explain.mockResolvedValueOnce(feedback({ retry: true, covered: [], missing: [], wrong: [], say: 'I didn’t catch an explanation. Try again in your own words.' }))
    render(<TalkView project="" onProjectChange={vi.fn()} />)
    type('What do mitochondria do?')
    await screen.findByText(/Mitochondria make ATP/)
    type('explain it back')
    await screen.findByTestId('talk-explain')
    type('um')
    expect(await screen.findByText(/Try again in your own words/)).toBeInTheDocument()
    expect(screen.getByTestId('talk-explain')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Okay, we’ll leave that one.')).toBeInTheDocument()
    expect(screen.queryByTestId('talk-explain')).toBeNull()
    type('Let me explain that.')
    await screen.findByTestId('talk-explain')
    type('stop')
    await waitFor(() => expect(screen.queryByTestId('talk-explain')).toBeNull())
    lkv.teach.explain.mockRejectedValueOnce(new Error('Check failed')).mockRejectedValueOnce('down')
    type('explain it back')
    await screen.findByTestId('talk-explain')
    type('An attempt.')
    expect(await screen.findByText('Check failed')).toBeInTheDocument()
    expect(screen.queryByTestId('talk-explain')).toBeNull()
    type('explain it back')
    await screen.findByTestId('talk-explain')
    type('Another attempt.')
    expect(await screen.findByText('down')).toBeInTheDocument()
  })

  it('needs a cited reply first (or the API), and a new project forgets the note', async () => {
    const lkv = lkvMock()
    lkv.chat.send.mockResolvedValue(cited())
    const { rerender } = render(<TalkView project="A" onProjectChange={vi.fn()} />)
    type('explain it back')
    expect(await screen.findByText(/^Ask me about something in your notes first/)).toBeInTheDocument()
    type('What do mitochondria do?')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Explain it back' })).toBeEnabled())
    rerender(<TalkView project="B" onProjectChange={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Explain it back' })).toBeDisabled())
    type('What do mitochondria do?')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Explain it back' })).toBeEnabled())
    ;(window.lkv as unknown as { teach: Record<string, unknown> }).teach.explain = undefined
    type('explain it back')
    expect(await screen.findAllByText(/^Ask me about something in your notes first/)).toHaveLength(1)
    expect(screen.queryByTestId('talk-explain')).toBeNull()
  })
})
