import { vi, type Mock } from 'vitest'
import type { LkvApi } from '../../electron/preload'
import type {
  AskGroundedResult,
  ChatMessage,
  ChatProfile,
  ChatSendResult,
  ChatSession,
  CitationPackExportResult,
  ImportFromUrlResult,
  Item,
  LlmStatus,
  MarkdownImportResult,
  McpServerSummary,
  McpToolSummary,
  MediaBookmark,
  TutorQuiz,
  MediaGuide,
  GuideSummaryCheck,
  TutorReveal,
  MediaBookmarkAddInput,
  MediaBookmarkUpdateInput,
  MediaIngestResult,
  MediaProjectInfo,
  MediaVoicePackInfo,
  PluginInfo,
  PluginListResult,
  ProviderConfig,
  ProviderPresetInfo,
  Prompt,
  ReviewQueueItem,
  ReviewState,
  SearchHit,
  StudyAttempt,
  StudyAttemptInput,
  StudyCalibration,
  StudyCardQuestion,
  StudySessionReport,
  PiperStatus,
  VoiceStatus,
} from '../../electron/types'

export const VOICE_SETTINGS = {
  enabled: false,
  spokenReplies: true,
  providerId: 'ollama',
  sttModel: 'lfm3-audio',
  ttsModel: 'phonon',
  output: 'provider' as const,
  voice: '',
}

export function makeVoiceStatus(overrides: Partial<VoiceStatus> = {}): VoiceStatus {
  return {
    providerId: 'ollama',
    providerLabel: 'Ollama',
    local: true,
    ollama: true,
    reachable: true,
    canTranscribe: true,
    canSpeak: false,
    sttModel: 'lfm3-audio',
    ttsModel: 'phonon',
    voices: [],
    snap: false,
    providers: [{ id: 'ollama', label: 'Ollama', local: true }],
    ...overrides,
  }
}

/** Piper status (#415): supported, nothing downloaded yet, unless overridden. */
export function makePiperStatus(overrides: Partial<PiperStatus> = {}): PiperStatus {
  return {
    supported: true,
    engineInstalled: false,
    engineBytes: 26_460_462,
    engineLicense: 'Piper is MIT-licensed.',
    voice: '',
    ready: false,
    voices: [
      { id: 'en_US-ljspeech-medium', label: 'LJ Speech (US English)', language: 'en_US', quality: 'medium', sizeBytes: 63_536_351, license: 'Public domain', licenseUrl: 'https://keithito.com/LJ-Speech-Dataset/', installed: false },
      { id: 'en_US-ljspeech-high', label: 'LJ Speech (US English, higher quality)', language: 'en_US', quality: 'high', sizeBytes: 114_203_981, license: 'Public domain', licenseUrl: 'https://keithito.com/LJ-Speech-Dataset/', installed: false },
    ],
    ...overrides,
  }
}

export function makeItem(id: string, overrides: Partial<Item> = {}): Item {
  return {
    id,
    title: 'Note title',
    summary: null,
    body: 'Note body',
    para: 'resources',
    kind: 'note',
    status: 'active',
    project: null,
    created_at: '2026-09-28T00:00:00.000Z',
    updated_at: '2026-09-28T00:00:00.000Z',
    ...overrides,
  }
}

export function makeHit(id: string, overrides: Partial<SearchHit> = {}): SearchHit {
  return {
    id,
    title: 'Hit title',
    snippet: 'A snippet',
    score: 0.9,
    para: 'resources',
    kind: 'note',
    project: null,
    ...overrides,
  }
}

export function makeCardQuestion(cardId: string, overrides: Partial<StudyCardQuestion> = {}): StudyCardQuestion {
  const itemId = cardId.replace(/^crd_/, '')
  return {
    cardId,
    itemId,
    title: 'Photosynthesis',
    project: null,
    origin: 'note',
    kind: 'generated',
    question: 'What does the Calvin cycle use to fix carbon dioxide?',
    answer: 'ATP and NADPH',
    quote: 'The Calvin cycle uses ATP and NADPH to fix carbon dioxide into sugar.',
    sectionText: 'The Calvin cycle uses ATP and NADPH to fix carbon dioxide into sugar. It runs in the stroma.',
    chunkIndex: null,
    chunkCount: 1,
    citations: [{ id: itemId, title: 'Photosynthesis' }],
    ...overrides,
  }
}

export function makeSessionReport(overrides: Partial<StudySessionReport> = {}): StudySessionReport {
  return {
    sessionId: 'ses_1',
    cards: 1,
    got: 1,
    partial: 0,
    missed: 0,
    retried: 0,
    accuracy: 1,
    calibration: { count: 1, meanConfidence: 0.7, meanScore: 1, bias: -0.3, brier: 0.09 },
    confidentMisses: [],
    revisit: [],
    nextDueAt: null,
    dueByTomorrow: 0,
    ...overrides,
  }
}

export function makeReviewItem(id: string, overrides: Partial<ReviewQueueItem> = {}): ReviewQueueItem {
  const base: ReviewQueueItem = {
    ...makeItem(id),
    card_id: `crd_${id}`,
    chunk_index: null,
    chunk_count: 1,
    card_text: '',
    origin: 'note',
    question: null,
    answer: null,
    quote: null,
    due_at: '2026-09-28T00:00:00.000Z',
    interval_days: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    last_grade: null,
    last_reviewed_at: null,
    ...overrides,
  }
  // A whole-note card reveals the note body unless a test sets card_text.
  return { ...base, card_text: overrides.card_text ?? base.body }
}

export function makeReviewState(overrides: Partial<ReviewState> = {}): ReviewState {
  return { intervalDays: 1, ease: 2.5, reps: 1, lapses: 0, ...overrides }
}

export function makeSession(id: string, title = 'New chat', overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id,
    title,
    mode: 'grounded',
    filters_json: null,
    created_at: '2026-09-28T00:00:00.000Z',
    updated_at: '2026-09-28T00:00:00.000Z',
    ...overrides,
  }
}

export function makeMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg_1',
    session_id: 's_1',
    role: 'assistant',
    content: 'Hello [itm_1]',
    citations_json: JSON.stringify([{ id: 'itm_1', title: 'Note title' }]),
    provider_json: null,
    hits_json: null,
    uncited: false,
    created_at: '2026-09-28T00:00:00.000Z',
    ...overrides,
  }
}

export function makePrompt(id: string, name = 'Grounded default', body = 'Be grounded'): Prompt {
  return {
    id,
    name,
    body,
    description: null,
    created_at: '2026-09-28T00:00:00.000Z',
    updated_at: '2026-09-28T00:00:00.000Z',
  }
}

export function makeProfile(id: string, overrides: Partial<ChatProfile> = {}): ChatProfile {
  return {
    id,
    name: 'My profile',
    prompt_id: 'prm_1',
    project: 'Work',
    created_at: '2026-09-28T00:00:00.000Z',
    updated_at: '2026-09-28T00:00:00.000Z',
    ...overrides,
  }
}

export function makeProvider(id: string, overrides: Partial<ProviderConfig> = {}): ProviderConfig {
  return {
    id,
    kind: 'ollama',
    label: 'Ollama',
    baseUrl: 'http://localhost:11434',
    model: '',
    hasKey: false,
    requiresKey: false,
    local: true,
    enabled: true,
    source: 'builtin',
    ...overrides,
  }
}

export function makePreset(id: string, overrides: Partial<ProviderPresetInfo> = {}): ProviderPresetInfo {
  return {
    id,
    kind: 'openai-compatible',
    label: id === 'custom' ? 'Custom (OpenAI-compatible)' : 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: '',
    local: false,
    requiresKey: true,
    supportsModelList: false,
    ...overrides,
  }
}

export function makeLlmStatus(overrides: Partial<LlmStatus> = {}): LlmStatus {
  return {
    selected: 'auto',
    active: null,
    message: 'AI offline — search still works',
    providers: [],
    needsSetup: false,
    recommendedLocalModel: {
      name: 'qwen3:8b',
      command: 'ollama pull qwen3:8b',
      why: 'Small (~5 GB) and good at following citation rules.',
    },
    ...overrides,
  }
}

export function makeAskResult(overrides: Partial<AskGroundedResult> = {}): AskGroundedResult {
  return {
    answer: 'An answer',
    citations: [{ id: 'itm_1', title: 'Note title' }],
    hits: [makeHit('itm_1')],
    ...overrides,
  }
}

export function makeStudyAttempt(overrides: Partial<StudyAttempt> = {}): StudyAttempt {
  return {
    id: 'att_1',
    question: 'What is PARA?',
    attempt: 'Projects, Areas, Resources, Archives',
    confidence: 70,
    self_grade: 'got',
    self_explanation: 'Four groups for notes',
    cited_ids: 'itm_1',
    answer: 'PARA is Projects, Areas, Resources, Archives [itm_1]',
    created_at: '2026-09-28T00:00:00.000Z',
    ...overrides,
  }
}

export function makeStudyCalibration(overrides: Partial<StudyCalibration> = {}): StudyCalibration {
  return {
    count: 0,
    meanConfidence: 0,
    meanScore: 0,
    bias: 0,
    brier: 0,
    ...overrides,
  }
}

export function makeImportResult(overrides: Partial<ImportFromUrlResult> = {}): ImportFromUrlResult {
  return {
    item: makeItem('itm_imported', { title: 'Imported note', para: 'resources', kind: 'article' }),
    tagsSource: 'heuristic',
    ...overrides,
  }
}

export function makeMarkdownImportResult(overrides: Partial<MarkdownImportResult> = {}): MarkdownImportResult {
  return {
    imported: 2,
    skipped: 0,
    itemIds: ['itm_1', 'itm_2'],
    errors: [],
    ...overrides,
  }
}

export function makeCitationPackResult(overrides: Partial<CitationPackExportResult> = {}): CitationPackExportResult {
  return {
    path: '/tmp/pack',
    noteCount: 2,
    missingCount: 0,
    ...overrides,
  }
}

export function makeMediaProject(project = 'My podcast', overrides: Partial<MediaProjectInfo> = {}): MediaProjectInfo {
  return {
    project,
    noteCount: 10,
    sourceType: 'local',
    mediaProtocolUrl: `lkvmedia://${project}`,
    updatedAt: '2026-09-28T00:00:00.000Z',
    ...overrides,
  }
}

export function makeVoicePack(promptId: string, name = 'Desk cohost', overrides: Partial<MediaVoicePackInfo> = {}): MediaVoicePackInfo {
  return {
    name,
    promptId,
    description: 'Media voice pack',
    builtin: true,
    ...overrides,
  }
}

/** A Media chat bookmark (#334) with sensible defaults. */
export function makeBookmark(overrides: Partial<MediaBookmark> = {}): MediaBookmark {
  return {
    id: 'bmk_1',
    videoKey: '/videos/lecture.mp4',
    project: 'Lecture',
    videoTitle: 'Lecture',
    sourceType: 'local',
    positionSec: 6300,
    label: '',
    tag: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    transcriptLine: null,
    cardId: null,
    ...overrides,
  }
}

export function makeTutorQuiz(overrides: Partial<TutorQuiz> = {}): TutorQuiz {
  return {
    quizId: 'tqz_1',
    questions: [
      { id: 'tq_1', quizId: 'tqz_1', text: 'Which port does HTTPS use by default?', index: 0, total: 2, kind: 'generated', objective: null },
      { id: 'tq_2', quizId: 'tqz_1', text: 'What does DHCP hand out to clients?', index: 1, total: 2, kind: 'generated', objective: null },
    ],
    centerSec: 630,
    windowSec: 45,
    windowStartSec: 585,
    windowEndSec: 675,
    bookmarkId: null,
    examDate: null,
    ...overrides,
  }
}

export function makeTutorReveal(overrides: Partial<TutorReveal> = {}): TutorReveal {
  return {
    questionId: 'tq_1',
    grade: 'got',
    answer: 'Port 443',
    feedback: 'That matches the transcript.',
    quote: 'HTTPS uses port 443 by default.',
    citations: [{ id: 'itm_t1', title: '10:00–10:30', project: 'A+' }],
    rewatchSec: 600,
    askWhy: true,
    offerPractice: false,
    examNote: null,
    ...overrides,
  }
}

export function makeGuide(overrides: Partial<MediaGuide> = {}): MediaGuide {
  return {
    id: 'gde_1',
    videoKey: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    mode: 'study',
    project: 'A+',
    videoTitle: 'A+ Core 1',
    sourceType: 'youtube',
    itemId: 'itm_guide',
    noteTitle: 'Study guide: A+ Core 1',
    checkpointMin: 10,
    checkpointsOff: false,
    snoozedUntilSec: null,
    lastCheckpointSec: 0,
    chapters: [],
    entries: [],
    review: [],
    hasUnconfirmedDraft: false,
    examDate: null,
    ...overrides,
  }
}

export function makeGuideCheck(overrides: Partial<GuideSummaryCheck> = {}): GuideSummaryCheck {
  return {
    startSec: 0,
    endSec: 600,
    covered: [{ text: 'DHCP hands out addresses', sec: 570, itemId: 'itm_t1' }],
    gaps: [
      { text: 'Which port does secure web traffic use?', sec: 600, itemId: 'itm_t2' },
      { text: 'What does DNS translate?', sec: 630, itemId: 'itm_t3' },
    ],
    unsupported: [{ claim: 'DNS uses port 80', note: 'The transcript here doesn’t say this.' }],
    citations: [{ id: 'itm_t1', title: '09:30', project: 'A+' }],
    ...overrides,
  }
}

export function makeIngestResult(overrides: Partial<MediaIngestResult> = {}): MediaIngestResult {
  return {
    project: 'My podcast',
    title: 'My podcast',
    noteCount: 10,
    itemIds: ['itm_1'],
    promptId: 'prm_media_reader',
    profileId: 'prf_1',
    sourceType: 'local',
    mediaPath: '/tmp/audio.mp3',
    mediaProtocolUrl: 'lkvmedia://audio',
    ...overrides,
  }
}

export function makeMcpServer(id: string, overrides: Partial<McpServerSummary> = {}): McpServerSummary {
  return {
    id,
    name: 'Mock MCP',
    url: 'https://example.com/mcp',
    status: 'disconnected',
    preset: null,
    ...overrides,
  }
}

export function makeMcpTool(name: string, overrides: Partial<McpToolSummary> = {}): McpToolSummary {
  return { name, description: 'A tool', ...overrides }
}

export function makePluginInfo(id: string, overrides: Partial<PluginInfo> = {}): PluginInfo {
  return {
    id,
    name: id,
    version: '1.0.0',
    description: 'A declarative plugin',
    source: 'installed',
    enabled: true,
    contributes: ['2 providers'],
    ...overrides,
  }
}

export function makePluginListResult(overrides: Partial<PluginListResult> = {}): PluginListResult {
  return {
    plugins: [],
    errors: [],
    pluginsDir: '/tmp/plugins',
    disabled: [],
    ...overrides,
  }
}

/** A chat.send result; `assistant` defaults to the last assistant message in the thread. */
export function makeSendResult(
  input: Pick<ChatSendResult, 'messages' | 'session'> & Partial<ChatSendResult>,
): ChatSendResult {
  const assistant = [...input.messages].reverse().find((m) => m.role === 'assistant') ?? makeMessage()
  return { assistant, ...input }
}

/**
 * `window.lkv` with every method replaced by a vitest mock of the same signature.
 * It is derived from the preload's `LkvApi`, so a method that is renamed, removed
 * or added there fails `npm run typecheck` until this mock matches (#95).
 */
export type LkvMock = {
  [NS in keyof LkvApi]: {
    [M in keyof LkvApi[NS]]: LkvApi[NS][M] extends (...args: infer A) => infer R ? Mock<(...args: A) => R> : never
  }
}

/** A full window.lkv stub. Every method resolves to a benign default; override per-test. */
export function createLkvMock(): LkvMock {
  let voiceSaved: Record<string, unknown> = { ...VOICE_SETTINGS }
  return {
    items: {
      list: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockImplementation((input: { title: string }) =>
        Promise.resolve(makeItem('itm_new', { title: input.title })),
      ),
      get: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockImplementation((id: string) => Promise.resolve(makeItem(id))),
      delete: vi.fn().mockResolvedValue(true),
      trash: vi.fn().mockResolvedValue(true),
      restore: vi.fn().mockResolvedValue(true),
      listTrashed: vi.fn().mockResolvedValue([]),
      emptyTrash: vi.fn().mockResolvedValue(0),
      listSamples: vi.fn().mockResolvedValue([]),
      removeSamples: vi.fn().mockResolvedValue(0),
      count: vi.fn().mockResolvedValue(0),
    },
    search: {
      query: vi.fn().mockResolvedValue({ hits: [] }),
    },
    ask: {
      grounded: vi.fn().mockResolvedValue(makeAskResult()),
    },
    testToNotes: {
      analyze: vi.fn().mockResolvedValue([]),
      parse: vi.fn().mockResolvedValue({ items: [] }),
    },
    practiceTest: {
      import: vi.fn().mockImplementation((input: { name: string; date?: string | null }) =>
        Promise.resolve({
          testItemId: 'itm_test',
          name: input.name,
          date: input.date ?? '2026-10-08',
          added: 1,
          alreadyAdded: 0,
          needText: [],
          skipped: [],
          linked: 0,
          drafts: 1,
          cardIds: { 1: 'crd_test_2' },
        }),
      ),
      link: vi.fn().mockResolvedValue(true),
      openFile: vi.fn().mockResolvedValue({ canceled: true }),
    },
    review: {
      listDue: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      rate: vi.fn().mockImplementation(() => Promise.resolve(makeReviewState({ reps: 1 }))),
      enqueue: vi.fn().mockResolvedValue({ created: 1, cards: 1, alreadyEnrolled: false }),
      enqueueProject: vi.fn().mockImplementation((project: string) =>
        Promise.resolve({ project, notes: 0, cards: 0, alreadyScheduled: 0, skipped: [], pairNotes: 0, pairCards: 0 }),
      ),
      stats: vi.fn().mockImplementation((project?: string) =>
        Promise.resolve({
          project: project ?? null,
          examDate: null,
          due: 0,
          totalCards: 0,
          newCards: 0,
          liveNotes: 0,
          enrolledNotes: 0,
          lastSession: null,
          newPerDay: 0,
          newLeftToday: 0,
          unreachable: 0,
        }),
      ),
      readiness: vi.fn().mockImplementation((project: string) =>
        Promise.resolve({
          project,
          examDate: null,
          daysToExam: null,
          dueBeforeExam: 0,
          strong: [],
          shaky: [],
          unstudied: [],
          trend: null,
          weakItemIds: [],
        }),
      ),
      remove: vi.fn().mockResolvedValue(true),
      enrolled: vi.fn().mockResolvedValue([]),
    },
    study: {
      record: vi.fn().mockImplementation((input: StudyAttemptInput) =>
        Promise.resolve(
          makeStudyAttempt({
            question: input.question,
            attempt: input.attempt ?? '',
            confidence: input.confidence ?? 0,
            self_grade: input.selfGrade,
            self_explanation: input.selfExplanation ?? null,
            cited_ids: (input.citedIds ?? []).join(','),
            answer: input.answer ?? null,
          }),
        ),
      ),
      listRecent: vi.fn().mockResolvedValue([]),
      calibration: vi.fn().mockResolvedValue(makeStudyCalibration()),
      questions: vi.fn().mockResolvedValue({ questions: [] }),
      startSession: vi.fn().mockResolvedValue({ sessionId: 'ses_1', cards: [] }),
      cardQuestion: vi.fn().mockImplementation((cardId: string) => Promise.resolve(makeCardQuestion(cardId))),
      answer: vi.fn().mockResolvedValue({ state: makeReviewState({ reps: 1 }), dueAt: '2026-10-09T13:00:00.000Z' }),
      sessionSummary: vi.fn().mockImplementation((sessionId: string) => Promise.resolve(makeSessionReport({ sessionId }))),
    },
    ollama: {
      health: vi.fn().mockResolvedValue({ ok: true, models: [] }),
    },
    llm: {
      status: vi.fn().mockResolvedValue(makeLlmStatus()),
    },
    providers: {
      list: vi.fn().mockResolvedValue({ providers: [], selected: 'auto', presets: [] }),
      setSelected: vi.fn().mockResolvedValue('auto'),
      setEnabled: vi.fn().mockResolvedValue([]),
      save: vi.fn().mockResolvedValue(makeProvider('ollama')),
      remove: vi.fn().mockResolvedValue(true),
      test: vi.fn().mockResolvedValue({ ok: true }),
      fetchModels: vi.fn().mockResolvedValue({ models: [] }),
    },
    plugins: {
      list: vi.fn().mockResolvedValue({ plugins: [], errors: [], pluginsDir: '', disabled: [] }),
      reload: vi.fn().mockResolvedValue({ plugins: [], errors: [], pluginsDir: '', disabled: [] }),
      setEnabled: vi.fn().mockResolvedValue({ plugins: [], errors: [], pluginsDir: '', disabled: [] }),
      remove: vi.fn().mockResolvedValue({ plugins: [], errors: [], pluginsDir: '', disabled: [] }),
      install: vi.fn().mockResolvedValue({ ok: true }),
      preview: vi.fn().mockResolvedValue({ canceled: true }),
      installFromPath: vi.fn().mockResolvedValue({ ok: true }),
      listRemoved: vi.fn().mockResolvedValue([]),
      restore: vi.fn().mockResolvedValue({ plugins: [], errors: [], pluginsDir: '', disabled: [] }),
      listBundled: vi.fn().mockResolvedValue([]),
      openFolder: vi.fn().mockResolvedValue({ path: '' }),
      contributions: vi
        .fn()
        .mockResolvedValue({ providers: [], personas: [], promptPacks: [], mcpServers: [] }),
    },
    app: {
      openExternal: vi.fn().mockResolvedValue(true),
      onMenuAction: vi.fn().mockReturnValue(() => {}),
    },
    chat: {
      listSessions: vi.fn().mockResolvedValue([]),
      createSession: vi.fn().mockResolvedValue(makeSession('s_1')),
      getSession: vi.fn().mockResolvedValue(null),
      deleteSession: vi.fn().mockResolvedValue(true),
      updateSessionTitle: vi.fn().mockResolvedValue(null),
      listMessages: vi.fn().mockResolvedValue([]),
      send: vi.fn().mockResolvedValue({
        assistant: makeMessage(),
        messages: [makeMessage()],
        session: makeSession('s_1'),
        offline: false,
      }),
      onStream: vi.fn().mockReturnValue(() => {}),
    },
    import: {
      fromUrl: vi.fn().mockResolvedValue(makeImportResult()),
      fromMarkdown: vi.fn().mockResolvedValue(makeMarkdownImportResult()),
      fromBook: vi.fn().mockResolvedValue({ imported: 0, skipped: 0, itemIds: [], errors: [] }),
    },
    prompts: {
      list: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation((input: { name: string; body: string }) =>
        Promise.resolve(makePrompt('prm_new', input.name, input.body)),
      ),
      update: vi.fn().mockImplementation((id: string, patch: { name?: string; body?: string }) =>
        Promise.resolve(makePrompt(id, patch.name ?? 'n', patch.body ?? 'b')),
      ),
      delete: vi.fn().mockResolvedValue(true),
      export: vi.fn().mockResolvedValue({ target: 'clipboard', name: 'Grounded default' }),
      import: vi.fn().mockResolvedValue({
        prompt: makePrompt('prm_imported', 'Imported personality', 'Be grounded'),
      }),
      preview: vi.fn().mockResolvedValue({
        answer: 'Preview answer [itm_1]',
        citations: [{ id: 'itm_1', title: 'Note title' }],
      }),
    },
    profiles: {
      list: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation((input: { name: string; promptId: string; project?: string }) =>
        Promise.resolve(makeProfile('prf_new', { name: input.name, prompt_id: input.promptId, project: input.project ?? '' })),
      ),
      update: vi.fn().mockImplementation((id: string, patch: { name?: string }) =>
        Promise.resolve(makeProfile(id, patch)),
      ),
      delete: vi.fn().mockResolvedValue(true),
    },
    projects: {
      list: vi.fn().mockResolvedValue([]),
      rename: vi.fn().mockResolvedValue({ count: 0 }),
      merge: vi.fn().mockResolvedValue({ count: 0 }),
      delete: vi.fn().mockResolvedValue({ count: 0 }),
      getSettings: vi
        .fn()
        .mockImplementation((name: string) =>
          Promise.resolve({ name, examDate: null, multipleChoice: true, examProduct: null, examVersion: null }),
        ),
      setExamDate: vi
        .fn()
        .mockImplementation((name: string, examDate: string | null) =>
          Promise.resolve({ name, examDate: examDate || null, multipleChoice: true, examProduct: null, examVersion: null }),
        ),
      setMultipleChoice: vi
        .fn()
        .mockImplementation((name: string, on: boolean) =>
          Promise.resolve({ name, examDate: null, multipleChoice: on, examProduct: null, examVersion: null }),
        ),
      setExamObjectives: vi
        .fn()
        .mockImplementation((name: string, text: string | null) =>
          Promise.resolve({
            name,
            examDate: null,
            multipleChoice: true,
            examObjectives: (text ?? '').split('\n').map((x) => x.trim()).filter(Boolean),
          }),
        ),
      setExamVersion: vi
        .fn()
        .mockImplementation((name: string, product: string | null, version: string | null) =>
          Promise.resolve({ name, examDate: null, multipleChoice: true, examProduct: product || null, examVersion: version || null }),
        ),
    },
    citationPack: {
      export: vi.fn().mockResolvedValue(makeCitationPackResult()),
    },
    updates: {
      checkOnLaunch: vi.fn().mockResolvedValue({ ok: true, current: '0.3.0', updateAvailable: false, skipped: 'development' }),
      check: vi.fn().mockResolvedValue({ ok: true, current: '0.3.0', latest: '0.3.0', updateAvailable: false }),
      getSettings: vi.fn().mockResolvedValue({ checkOnLaunch: true }),
      setSettings: vi.fn().mockImplementation(async (p: { checkOnLaunch?: boolean }) => ({ checkOnLaunch: p.checkOnLaunch !== false })),
    },
    teach: {
      plan: vi.fn().mockResolvedValue({ concepts: [], citations: [], notFound: true, notice: 'I couldn’t find that in your notes.' }),
      check: vi.fn().mockResolvedValue({ verdict: 'right', say: 'Yes, that’s right.', retry: false, missed: false, citations: [] }),
      explain: vi.fn().mockResolvedValue({ covered: ['Mitochondria make ATP'], missing: [], wrong: [], say: 'You covered: Mitochondria make ATP. Nothing important is missing.', citations: [{ id: 'itm_1', title: 'Cells' }] }),
      missed: vi.fn().mockResolvedValue({ enrolled: 1, madeDue: 0, cards: 2 }),
    },
    voice: {
      getSettings: vi.fn().mockImplementation(async () => voiceSaved),
      setSettings: vi.fn().mockImplementation(async (p: Record<string, unknown>) => {
        voiceSaved = { ...voiceSaved, ...p }
        return voiceSaved
      }),
      status: vi.fn().mockResolvedValue(makeVoiceStatus()),
      transcribe: vi.fn().mockResolvedValue({ ok: true, text: 'spoken answer' }),
      speak: vi.fn().mockResolvedValue({ ok: false, error: 'no speech model' }),
      pull: vi.fn().mockResolvedValue({ model: 'lfm3-audio', status: 'success', done: true }),
      piperDownload: vi.fn().mockResolvedValue({ model: 'piper:en_US-ljspeech-medium', status: 'success', done: true }),
      onPullProgress: vi.fn().mockReturnValue(() => undefined),
      micAccess: vi.fn().mockResolvedValue({ granted: true, snap: false }),
    },
    bridge: {
      status: vi.fn().mockResolvedValue({ running: true, host: '127.0.0.1', port: 8765, version: '1.0.0' }),
      getToken: vi.fn().mockResolvedValue('test-token'),
      rotateToken: vi.fn().mockResolvedValue('test-token'),
    },
    media: {
      pickLocal: vi.fn().mockResolvedValue({ canceled: true }),
      ingestLocal: vi.fn().mockResolvedValue(makeIngestResult()),
      ingestYoutube: vi.fn().mockResolvedValue(makeIngestResult({ sourceType: 'youtube' })),
      listProjects: vi.fn().mockResolvedValue([]),
      getMediaState: vi.fn().mockResolvedValue(null),
      getLatestMediaState: vi.fn().mockResolvedValue(null),
      setMediaState: vi.fn().mockResolvedValue(undefined),
      findExistingProject: vi.fn().mockResolvedValue(null),
      listBookmarks: vi.fn().mockResolvedValue([]),
      addBookmark: vi.fn().mockImplementation((input: MediaBookmarkAddInput) =>
        Promise.resolve(makeBookmark({ videoKey: input.videoKey, project: input.project, positionSec: input.positionSec, label: input.label ?? '', tag: input.tag ?? null })),
      ),
      updateBookmark: vi.fn().mockImplementation((input: MediaBookmarkUpdateInput) =>
        Promise.resolve(makeBookmark({ id: input.id, label: input.label ?? '', tag: input.tag ?? null })),
      ),
      deleteBookmark: vi.fn().mockResolvedValue(true),
      bookmarkCards: vi.fn().mockResolvedValue({ created: 0, existing: 0, cards: [] }),
      bookmarksMarkdown: vi.fn().mockResolvedValue(''),
      tutorQuiz: vi.fn().mockResolvedValue(makeTutorQuiz()),
      tutorHint: vi.fn().mockImplementation((input: { level: number }) =>
        Promise.resolve({ level: input.level, text: `hint ${input.level}`, seekSec: input.level === 3 ? 600 : null, last: input.level === 3 }),
      ),
      tutorReveal: vi.fn().mockResolvedValue(makeTutorReveal()),
      tutorWhy: vi.fn().mockResolvedValue({ verdict: 'supported', note: 'Your reason uses what the speaker says here.', citations: [] }),
      tutorPractice: vi.fn().mockResolvedValue({ bookmark: makeBookmark({ id: 'bmk_t', tag: 'Confused', positionSec: 600 }), bookmarkCreated: true, cardId: null, cardCreated: false }),
      tutorMisses: vi.fn().mockResolvedValue([]),
      guideList: vi.fn().mockResolvedValue([]),
      guideGet: vi.fn().mockResolvedValue(makeGuide()),
      guideStart: vi.fn().mockImplementation((input: { mode: 'study' | 'research' }) =>
        Promise.resolve(makeGuide(input.mode === 'research' ? { id: 'gde_r', mode: 'research', noteTitle: 'Research notes: A+ Core 1' } : {})),
      ),
      guideSettings: vi.fn().mockImplementation((input: Partial<MediaGuide>) => Promise.resolve(makeGuide({ ...input }))),
      guideCheckSummary: vi.fn().mockResolvedValue(makeGuideCheck()),
      guideSaveCheckpoint: vi.fn().mockResolvedValue(makeGuide({ lastCheckpointSec: 600 })),
      guideDraft: vi.fn().mockResolvedValue(makeGuide()),
      guideConfirm: vi.fn().mockResolvedValue(makeGuide()),
      guideAdd: vi.fn().mockResolvedValue(makeGuide()),
      guideDeleteEntry: vi.fn().mockResolvedValue(makeGuide()),
      guideRelated: vi.fn().mockResolvedValue([]),
      guideConnect: vi.fn().mockResolvedValue(makeGuide({ mode: 'research' })),
      guideCards: vi.fn().mockResolvedValue({ created: 2, existing: 0, reviewDate: '2026-10-25', reviewNote: 'No exam date set — review these tomorrow; Study spaces them out after that.' }),
      notesNear: vi.fn().mockResolvedValue([]),
      youtubeEmbedUrl: vi.fn().mockResolvedValue(null),
      ensurePersonas: vi.fn().mockResolvedValue({ promptIds: [], names: [], created: [], updated: [] }),
      applyPersona: vi.fn().mockResolvedValue({
        promptId: 'prm_1',
        profileId: 'prf_1',
        personaName: 'Desk cohost',
        profileName: 'Desk cohost · My podcast',
      }),
      createPersona: vi.fn().mockImplementation((input: { name: string }) =>
        Promise.resolve({ promptId: 'prm_new', name: input.name }),
      ),
      listVoicePacks: vi.fn().mockResolvedValue([]),
      onIngestProgress: vi.fn().mockReturnValue(() => {}),
      cancelIngest: vi.fn().mockResolvedValue(true),
    },
    jobs: {
      onJobProgress: vi.fn().mockReturnValue(() => {}),
    },
    mcp: {
      listServers: vi.fn().mockResolvedValue([]),
      addServer: vi.fn().mockImplementation((input: { name: string; url: string }) =>
        Promise.resolve(makeMcpServer('mcp_1', { name: input.name, url: input.url })),
      ),
      ensureNotion: vi.fn().mockResolvedValue(makeMcpServer('notion', { preset: 'notion', name: 'Notion' })),
      removeServer: vi.fn().mockResolvedValue(true),
      connect: vi.fn().mockResolvedValue({ server: makeMcpServer('mcp_1', { status: 'connected' }), tools: [] }),
      disconnect: vi.fn().mockResolvedValue(makeMcpServer('mcp_1', { status: 'disconnected' })),
      cancelAuth: vi.fn().mockResolvedValue(null),
      listTools: vi.fn().mockResolvedValue([]),
      callTool: vi.fn().mockResolvedValue({ content: [] }),
      addPreset: vi.fn().mockImplementation((presetId: string) =>
        Promise.resolve(makeMcpServer(presetId, { preset: presetId as 'context7', name: presetId })),
      ),
      setDocsSearch: vi.fn().mockImplementation((id: string, on: boolean) =>
        Promise.resolve(makeMcpServer(id, { docsSearch: on })),
      ),
      check: vi.fn().mockResolvedValue({ ok: true, ms: 120, checkedAt: '2026-12-17T12:00:00.000Z', toolCount: 2 }),
    },
    docs: {
      search: vi.fn().mockResolvedValue({ serverId: 'context7', serverName: 'Context7', results: [], versioned: false, notes: [] }),
      save: vi.fn().mockImplementation(() => Promise.resolve(makeItem('itm_doc', { title: 'Saved doc' }))),
    },
    labs: {
      generate: vi.fn().mockResolvedValue({ lab: null, notFound: true, notice: 'No notes' }),
      list: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue(null),
      check: vi.fn().mockRejectedValue(new Error('no lab')),
      miss: vi.fn().mockRejectedValue(new Error('no lab')),
      coverage: vi.fn().mockResolvedValue([]),
      suggest: vi.fn().mockResolvedValue({ suggestions: [], notice: 'Nothing stands out yet.' }),
      versionLeftovers: vi.fn().mockResolvedValue({ examVersion: null, labs: [], notes: [] }),
    },
  }
}

/** The mock currently installed on `window.lkv` (setup.ts installs a fresh one per test). */
export function lkvMock(): LkvMock {
  return window.lkv as unknown as LkvMock
}

/** Installs the given (or a fresh) lkv mock onto window and returns it. */
export function installLkv(mock?: LkvMock): LkvMock {
  const lkv = mock ?? createLkvMock()
  Object.defineProperty(window, 'lkv', { value: lkv, configurable: true, writable: true })
  return lkv
}
