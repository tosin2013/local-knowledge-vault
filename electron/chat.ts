/**
 * Grounded multi-turn chat: persist sessions/messages, retrieve → LLM → cite.
 */
import type { AnswerProvider, ChatMessage, ChatSendInput, ChatSendResult, ChatStreamEvent, Citation, Item, SearchHit } from './types'
import {
  appendMessage,
  getPrompt,
  getSession,
  listMessages,
  updateSessionTitle,
} from './db'
import { searchQuery } from './search'
import { itemToMediaHit, notesNearPlayhead, parseTStartFromBody } from './media-ingest'
import { llmGenerate } from './llm'
import {
  buildGroundedMessages,
  answerProvider,
  citationsFromIds,
  offlineCopy,
  extractCitedIds,
  validateCitations,
  finalizeAnswer,
} from './generate'

const HISTORY_TURNS = 6 // last N user+assistant messages (pairs ≈ 3 rounds)
/** Max chars for the FTS retrieval query built from multi-turn user text */
const SEARCH_QUERY_MAX_CHARS = 700
/** Latest user text shorter than this pulls prior user turns more heavily into search */
const SHORT_FOLLOWUP_CHARS = 20
/** How many prior user messages to fold into the search query */
const PRIOR_USER_SEARCH_TURNS = 3

function titleFromUserText(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'New chat'
  // Prefer first sentence-ish chunk; keep titles readable in the session list.
  const cut = cleaned.split(/[?!.\n]/)[0]?.trim() || cleaned
  const base = cut.length >= 12 ? cut : cleaned
  return base.length > 48 ? base.slice(0, 45).trimEnd() + '…' : base
}

function isUntitledSessionTitle(title: string): boolean {
  const t = (title ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  return !t || t === 'new chat' || t === 'untitled' || t === 'untitled chat'
}

function parseCitations(json: string | null): Citation[] {
  if (!json) return []
  try {
    const parsed = JSON.parse(json) as Citation[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * Build an FTS search string from the latest user message plus recent prior
 * user turns. Pure string merge (no LLM rewrite) so short follow-ups like
 * "both" / "why" still retrieve the substantive topic from earlier turns.
 *
 * - Short latest (< ~20 chars): prior user texts first (weighted), then latest.
 * - Longer latest: latest first (dominant), then priors for light continuity.
 * - Cap total length (~700 chars), keeping the front (weighted) side.
 */
export function buildChatSearchQuery(latest: string, priorUserTexts: string[]): string {
  const latestTrim = (latest ?? '').replace(/\s+/g, ' ').trim()
  const priors = (priorUserTexts ?? [])
    .map((t) => (t ?? '').replace(/\s+/g, ' ').trim())
    .filter((t) => t.length > 0)
    .slice(-PRIOR_USER_SEARCH_TURNS)

  if (!latestTrim && priors.length === 0) return ''
  if (!latestTrim) {
    return clampSearchQuery(priors.join(' '))
  }
  if (priors.length === 0) {
    return clampSearchQuery(latestTrim)
  }

  const short = latestTrim.length < SHORT_FOLLOWUP_CHARS
  const merged = short
    ? [...priors, latestTrim].join(' ')
    : [latestTrim, ...priors].join(' ')

  return clampSearchQuery(merged.replace(/\s+/g, ' ').trim())
}

function clampSearchQuery(q: string): string {
  if (q.length <= SEARCH_QUERY_MAX_CHARS) return q
  return q.slice(0, SEARCH_QUERY_MAX_CHARS).trim()
}

/**
 * Pure social / orienting openers — not real note questions.
 * Keep short so "hello what does Callicles say" still retrieves.
 */
export function isGreetingOrSocial(text: string): boolean {
  const t = (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!t || t.length > 80) return false
  const patterns: RegExp[] = [
    /^(hi|hello|hey|yo|hiya|howdy)([!.]*)$/,
    /^(hi|hello|hey)\s+there([!.]*)$/,
    /^good\s+(morning|afternoon|evening|night)([!.]*)$/,
    /^(thanks|thank\s+you|thx)([!.]*)$/,
    /^(what\s+can\s+you\s+do|how\s+does\s+this\s+work|help)([?.!]*)$/,
  ]
  return patterns.some((p) => p.test(t))
}

function greetingReply(text: string, opts: { project?: string; promptName?: string }): string {
  const t = text.replace(/\s+/g, ' ').trim().toLowerCase()
  const project = (opts.project ?? '').trim()
  const promptName = (opts.promptName ?? '').trim()
  const scope = project
    ? `You're in ${project} notes.`
    : `You're chatting with your vault notes.`
  const voice = promptName ? ` Personality: ${promptName}.` : ''

  if (/^(thanks|thank\s+you|thx)/.test(t)) {
    return `You're welcome. Ask whenever you're ready — I'll answer from your notes when I can.`
  }
  if (/what\s+can\s+you\s+do|how\s+does\s+this\s+work|^help/.test(t)) {
    return (
      `I answer from your notes and cite them when I can.${voice}\n\n` +
      `${scope} Try a topic, a name, or something you wrote — for example a person, idea, or section you care about.`
    )
  }
  // hi / hello / hey / good morning…
  if (project) {
    return (
      `Hi — ${scope}${voice}\n\n` +
      `Ask about something in those notes, or try a concrete question (a name, argument, or section). ` +
      `I look things up in your vault rather than guessing.`
    )
  }
  return (
    `Hi — ${scope}${voice}\n\n` +
    `Ask about something you've saved, or switch Profile if you want to focus on one project. ` +
    `I'll use your notes when I answer.`
  )
}

/**
 * Talk it through (#413): the style for a spoken conversation. It sits inside the
 * same grounding rules as every other style (composeGroundedSystem), so it only
 * changes length and format: short spoken sentences, no markdown, a check question.
 */
export const VOICE_CONVERSATION_STYLE = [
  'This is a spoken conversation: your reply is read aloud, and the full text with citations stays on screen.',
  'Answer in two to four short, plain spoken sentences. No markdown, headings, bullet points, tables or code.',
  'Talk like a patient tutor: explain simply, then often end with one short question that checks the learner understood.',
  'When the learner asks to be quizzed, ask the question first and wait for their answer; if they are stuck, give a small hint before the answer.',
].join('\n')

/** The chat style for one turn: the chosen personality, plus the spoken style when the turn is spoken. Pure. */
export function composeChatStyle(systemExtra: string | undefined, spoken: boolean): string | undefined {
  if (!spoken) return systemExtra
  return systemExtra ? `${systemExtra}\n\n${VOICE_CONVERSATION_STYLE}` : VOICE_CONVERSATION_STYLE
}

/** Exported for tests that want to inspect citation parsing */
export { parseCitations }

/** Streaming listeners for one chat turn (#414); main forwards them to the renderer. */
export interface ChatStreamHooks {
  /** A piece of the reply as the model writes it (raw: citations not yet validated). */
  onDelta: (text: string) => void
  /** Discard what was streamed so far (Auto fell through to another provider). */
  onReset?: () => void
}

/** Where a turn's stream goes: the asking window's webContents (or a test double). */
export interface ChatStreamTarget {
  isDestroyed: () => boolean
  send: (channel: 'chat:stream', ev: ChatStreamEvent) => void
}

/**
 * Hooks that forward a turn's stream to the window that asked, as
 * `chat:stream` events tagged with its `streamId` (#414). No id → no streaming.
 * A window closed mid-reply is skipped.
 */
export function chatStreamHooks(streamId: string | undefined, target: ChatStreamTarget): ChatStreamHooks | undefined {
  if (typeof streamId !== 'string' || !streamId) return undefined
  const send = (ev: ChatStreamEvent) => {
    if (!target.isDestroyed()) target.send('chat:stream', ev)
  }
  return {
    onDelta: (text) => send({ streamId, type: 'delta', text }),
    onReset: () => send({ streamId, type: 'reset' }),
  }
}

export async function sendChatTurn(input: ChatSendInput, stream?: ChatStreamHooks): Promise<ChatSendResult> {
  const session = getSession(input.sessionId)
  if (!session) {
    throw new Error(`Session not found: ${input.sessionId}`)
  }

  const text = input.text.trim()
  if (!text) {
    throw new Error('Message text is empty')
  }
  // Media chat sends the playhead-prefixed question as `text` but stores the raw
  // question, so restored histories read like the user wrote them (#329, #161).
  const displayContent = input.displayContent?.trim() || text

  // Prior user turns for retrieval (before appending the current message)
  const priorUserTexts = listMessages(session.id)
    .filter((m) => m.role === 'user')
    .map((m) => m.content)

  // Append user message first so offline path still persists it
  appendMessage({
    session_id: session.id,
    role: 'user',
    content: displayContent,
  })

  // Auto-title from first user message on untitled sessions
  let currentSession = session
  const isFirstUserTurn = priorUserTexts.length === 0
  if (isFirstUserTurn && isUntitledSessionTitle(session.title)) {
    const titled = updateSessionTitle(session.id, titleFromUserText(displayContent))
    if (titled) currentSession = titled
  }

  // Resolve optional prompt body
  let systemExtra = input.systemPrompt?.trim() || undefined
  if (!systemExtra && input.promptId) {
    const prompt = getPrompt(input.promptId)
    if (prompt?.body?.trim()) {
      systemExtra = prompt.body.trim()
    }
  }
  systemExtra = composeChatStyle(systemExtra, input.spoken === true)

  const finish = (
    content: string,
    citations: Citation[],
    hitList: SearchHit[],
    extra?: { offline?: boolean; error?: string; provider?: AnswerProvider; uncited?: boolean }
  ): ChatSendResult => {
    // The session can be deleted while the model is composing (Manage chats,
    // or a second window on the same profile). Re-check before appending so
    // the learner sees the recognizable stale-session error instead of a raw
    // FOREIGN KEY constraint failure (#315).
    if (!getSession(session.id)) {
      throw new Error('Session not found: this chat was deleted while the answer was being composed')
    }
    const assistant = appendMessage({
      session_id: session.id,
      role: 'assistant',
      content,
      citations_json: citations.length ? JSON.stringify(citations) : null,
      hits_json: hitList.length ? JSON.stringify(hitList) : null,
      provider_json: extra?.provider ? JSON.stringify(extra.provider) : null,
      uncited: extra?.uncited ?? false,
    })
    const messages = listMessages(session.id)
    const updated = getSession(session.id) ?? currentSession
    return {
      assistant,
      messages,
      session: updated,
      offline: extra?.offline,
      error: extra?.error,
    }
  }

  // Greetings / social openers: orient the user — never "no matching notes"
  if (isGreetingOrSocial(text)) {
    let promptName: string | undefined
    if (input.promptId) {
      const p = getPrompt(input.promptId)
      promptName = p?.name
    }
    return finish(
      greetingReply(text, {
        project: input.filters?.project,
        promptName,
      }),
      [],
      []
    )
  }

  const limit = Math.min(Math.max(input.limit ?? 8, 1), 20)
  const searchText = buildChatSearchQuery(text, priorUserTexts)
  const { hits } = searchQuery({
    text: searchText,
    filters: input.filters,
    limit,
    sourcesLast: input.sourcesLast ?? true,
  })

  // #161: Follow playhead scopes retrieval. Transcript chunks overlapping the
  // playhead window ground the answer even when keyword search misses them, and
  // rank ahead of the keyword hits (itemToMediaHit scores them above BM25).
  let retrieval = hits
  // #334: "Summarize my bookmarks" sends one window per bookmark; the chunks
  // around each are retrieved first, in time order, without duplicates.
  const windows = [
    ...(input.mediaWindow ? [input.mediaWindow] : []),
    ...(Array.isArray(input.mediaWindows) ? input.mediaWindows : []),
  ].filter((w) => w && Number.isFinite(Number(w.centerSec)) && Number.isFinite(Number(w.windowSec)))
  if (windows.length > 0 && input.filters?.project) {
    const seen = new Set<string>()
    const nearItems: { item: Item; start: number }[] = []
    for (const w of windows) {
      for (const it of notesNearPlayhead(input.filters.project, Number(w.centerSec), Number(w.windowSec))) {
        if (seen.has(it.id)) continue
        seen.add(it.id)
        // notesNearPlayhead only returns notes that carry t_start.
        nearItems.push({ item: it, start: parseTStartFromBody(it.body) as number })
      }
    }
    nearItems.sort((a, b) => a.start - b.start)
    // Several windows may need more than the keyword limit; never more than 20.
    const cap = windows.length > 1 ? Math.max(limit, 20) : limit
    const near = nearItems.map((n) => itemToMediaHit(n.item)).slice(0, cap)
    if (near.length > 0) {
      const nearIds = new Set(near.map((h) => h.id))
      retrieval = [...near, ...hits.filter((h) => !nearIds.has(h.id))].slice(0, Math.max(limit, near.length))
    }
  }

  if (retrieval.length === 0) {
    const project = (input.filters?.project ?? '').trim()
    const soft = project
      ? `I couldn't find that in your ${project} notes. Try a name or topic from those notes, or switch Profile to search more broadly.`
      : `I couldn't find that in your notes. Try different words, or clear Project / Profile scope if you're narrowed to one project.`
    return finish(soft, [], [])
  }

  // Prior messages excluding the user msg we just appended (and any system)
  const prior = listMessages(session.id).filter((m) => m.id !== undefined)
  // Drop the last message (current user turn) from history for the prompt
  const beforeCurrent = prior.slice(0, -1)
  const recent = beforeCurrent
    .filter((m: ChatMessage) => m.role === 'user' || m.role === 'assistant')
    .slice(-HISTORY_TURNS)

  const grounded = buildGroundedMessages(text, retrieval, {
    systemExtra,
    history: recent.map((m) => ({ role: m.role, content: m.content })),
  })

  // The streamed pieces are only a preview: citations are validated and the
  // answer finalized below, and the finished message replaces the preview (#414).
  const gen = await llmGenerate(stream ? { ...grounded, onDelta: stream.onDelta, onReset: stream.onReset } : grounded)
  if (!gen.ok) {
    const content = offlineCopy(gen, 'Your message was saved — showing search context only')
    return finish(content, [], retrieval, { offline: true, error: gen.error })
  }

  const allowed = new Set(retrieval.map((h) => h.id))
  const rawCited = extractCitedIds(gen.text)
  const validIds = validateCitations(rawCited, allowed)
  const citations = citationsFromIds(validIds)
  const finalized = finalizeAnswer(gen.text, allowed)

  return finish(finalized.answer, citations, retrieval, {
    provider: answerProvider(gen),
    uncited: finalized.uncited,
  })
}
