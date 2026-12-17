/**
 * Preload — contextBridge API for renderer.
 */
import { contextBridge, ipcRenderer } from 'electron'
import type {
  AskGroundedInput,
  LabSuggestions,
  ObjectiveCoverage,
  VersionLeftovers,
  Lab,
  LabCheckInput,
  LabCheckResult,
  LabGenerateInput,
  LabGenerateResult,
  LabSummary,
  AskGroundedResult,
  BookImportResult,
  ChatMessage,
  ChatProfile,
  ChatSendInput,
  ChatStreamEvent,
  ChatSendResult,
  ChatSession,
  CitationPackExportInput,
  CitationPackExportResult,
  CreateChatProfileInput,
  CreateItemInput,
  MediaIngestLocalInput,
  MediaIngestProgress,
  JobProgressEvent,
  MediaIngestResult,
  MediaIngestYoutubeInput,
  MediaNotesNearInput,
  MediaPickLocalResult,
  MediaProjectInfo,
  MediaStateInput,
  MediaStateRow,
  MediaBookmark,
  MediaBookmarkAddInput,
  MediaBookmarkCardsInput,
  MediaBookmarkCardsResult,
  TutorHint,
  TutorHintInput,
  TutorMiss,
  TutorPracticeInput,
  TutorPracticeResult,
  TutorQuiz,
  TutorQuizInput,
  GuideAddInput,
  GuideCardsResult,
  GuideCheckpointSaveInput,
  GuideConfirmInput,
  GuideConnectInput,
  GuideDraftInput,
  GuideRelatedNote,
  GuideSettingsInput,
  GuideStartInput,
  GuideSummaryCheck,
  GuideSummaryCheckInput,
  MediaGuide,
  TutorReveal,
  TutorRevealInput,
  TutorWhyInput,
  TutorWhyResult,
  MediaBookmarkUpdateInput,
  MediaApplyPersonaInput,
  MediaApplyPersonaResult,
  MediaEnsurePersonasResult,
  MediaCreatePersonaInput,
  MediaCreatePersonaResult,
  MediaVoicePackInfo,
  MediaFindExistingInput,
  MediaExistingProject,
  McpAddServerInput,
  McpCallToolInput,
  McpCallToolResult,
  McpCheckResult,
  McpConnectResult,
  McpPresetId,
  McpServerSummary,
  McpToolSummary,
  DocsSaveInput,
  DocsSearchInput,
  DocsSearchResponse,
  MenuAction,
  UpdateCheckResult,
  UpdateSettings,
  VoiceMicAccess,
  TeachCheckInput,
  TeachFeedback,
  TeachMissedResult,
  ExplainBackFeedback,
  ExplainBackInput,
  TeachPlan,
  TeachPlanInput,
  VoicePullProgress,
  VoiceSettings,
  VoiceSpeakResult,
  VoiceStatus,
  VoiceTranscribeResult,
  CreatePromptInput,
  CreateSessionInput,
  ImportFromUrlResult,
  Item,
  ListItemsInput,
  LlmStatus,
  MarkdownImportResult,
  PluginContributions,
  PluginInstallResult,
  PluginListResult,
  PluginPreview,
  PluginPreviewResult,
  ProviderConfig,
  ProviderDraft,
  ProviderModelsResult,
  ProviderPresetInfo,
  ProviderSelection,
  ProviderTestResult,
  ProjectResult,
  ProjectSettings,
  StudyEnrollResult,
  StudyEnrollOptions,
  StudyStats,
  ProjectReadiness,
  ProjectSummary,
  RemovedPlugin,
  OllamaHealth,
  PersonalityExportInput,
  PersonalityExportResult,
  PersonalityImportResult,
  PersonalityPreviewInput,
  PersonalityPreviewResult,
  Prompt,
  ReviewEnqueueInput,
  ReviewEnqueueResult,
  ReviewListInput,
  ReviewQueueItem,
  ReviewRateInput,
  ReviewState,
  SearchQueryInput,
  SearchQueryResult,
  StudyAttempt,
  StudyAttemptInput,
  StudyCalibration,
  StudyQuestionsInput,
  StudyQuestionsResult,
  StudyAnswerInput,
  StudyAnswerResult,
  StudyCardQuestion,
  StudySessionReport,
  StudySessionStart,
  StudySessionStartInput,
  TestToNotesAnalyzeInput,
  TestToNotesParseInput,
  PracticeTestImportInput,
  PracticeTestImportResult,
  PracticeTestFile,
  TestToNotesParseResult,
  TestToNotesSuggestion,
  UpdateChatProfilePatch,
  UpdateItemPatch,
  UpdatePromptPatch,
} from './types'

const api = {
  items: {
    list: (input?: ListItemsInput): Promise<Item[]> =>
      ipcRenderer.invoke('items:list', input),
    create: (input: CreateItemInput): Promise<Item> =>
      ipcRenderer.invoke('items:create', input),
    get: (id: string): Promise<Item | null> => ipcRenderer.invoke('items:get', id),
    update: (id: string, patch: UpdateItemPatch): Promise<Item | null> =>
      ipcRenderer.invoke('items:update', id, patch),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('items:delete', id),
    trash: (id: string): Promise<boolean> => ipcRenderer.invoke('items:trash', id),
    restore: (id: string): Promise<boolean> => ipcRenderer.invoke('items:restore', id),
    listTrashed: (): Promise<Item[]> => ipcRenderer.invoke('items:listTrashed'),
    emptyTrash: (): Promise<number> => ipcRenderer.invoke('items:emptyTrash'),
    listSamples: (): Promise<Item[]> => ipcRenderer.invoke('items:listSamples'),
    removeSamples: (): Promise<number> => ipcRenderer.invoke('items:removeSamples'),
    count: (): Promise<number> => ipcRenderer.invoke('items:count'),
  },
  search: {
    query: (input: SearchQueryInput): Promise<SearchQueryResult> =>
      ipcRenderer.invoke('search:query', input),
  },
  ask: {
    grounded: (input: AskGroundedInput): Promise<AskGroundedResult> =>
      ipcRenderer.invoke('ask:grounded', input),
  },
  testToNotes: {
    analyze: (input: TestToNotesAnalyzeInput): Promise<TestToNotesSuggestion[]> =>
      ipcRenderer.invoke('testToNotes:analyze', input),
    parse: (input: TestToNotesParseInput): Promise<TestToNotesParseResult> =>
      ipcRenderer.invoke('testToNotes:parse', input),
  },
  practiceTest: {
    /** Turn parsed practice-test items into Study cards (#265). */
    import: (input: PracticeTestImportInput): Promise<PracticeTestImportResult> =>
      ipcRenderer.invoke('practiceTest:import', input),
    /** Link a practice-test card to a note (e.g. a saved corrective draft). */
    link: (cardId: string, noteId: string): Promise<boolean> => ipcRenderer.invoke('practiceTest:link', cardId, noteId),
    /** Pick a PDF / TXT / CSV and read its text (main shows the dialog). */
    openFile: (): Promise<PracticeTestFile> => ipcRenderer.invoke('practiceTest:openFile'),
  },
  review: {
    listDue: (input?: ReviewListInput): Promise<ReviewQueueItem[]> =>
      ipcRenderer.invoke('review:listDue', input),
    count: (input?: ReviewListInput): Promise<number> =>
      ipcRenderer.invoke('review:count', input),
    rate: (input: ReviewRateInput): Promise<ReviewState> =>
      ipcRenderer.invoke('review:rate', input),
    enqueue: (input: ReviewEnqueueInput): Promise<ReviewEnqueueResult> =>
      ipcRenderer.invoke('review:enqueue', input),
    remove: (itemId: string): Promise<boolean> => ipcRenderer.invoke('review:remove', itemId),
    /** "Study this project" (#262): enroll every live note, idempotently. */
    enqueueProject: (project: string, options?: StudyEnrollOptions): Promise<StudyEnrollResult> =>
      ipcRenderer.invoke('review:enqueueProject', project, options),
    /** Study home numbers for a project ('' = all projects). */
    stats: (project?: string): Promise<StudyStats> => ipcRenderer.invoke('review:stats', project),
    /** Exam readiness for a project: Strong / Shaky / Not studied (#420). */
    readiness: (project: string): Promise<ProjectReadiness> => ipcRenderer.invoke('review:readiness', project),
    /** Which of these notes already have cards in Study ("Already in Study"). */
    enrolled: (itemIds: string[]): Promise<string[]> => ipcRenderer.invoke('review:enrolled', itemIds),
  },
  study: {
    record: (input: StudyAttemptInput): Promise<StudyAttempt> =>
      ipcRenderer.invoke('study:record', input),
    listRecent: (limit?: number): Promise<StudyAttempt[]> =>
      ipcRenderer.invoke('study:listRecent', limit),
    calibration: (): Promise<StudyCalibration> =>
      ipcRenderer.invoke('study:calibration'),
    questions: (input: StudyQuestionsInput): Promise<StudyQuestionsResult> =>
      ipcRenderer.invoke('study:questions', input),
    /** Session loop (#263): start a session for a project ('' = all). Pass weakSpots or itemIds for #420. */
    startSession: (input?: StudySessionStartInput): Promise<StudySessionStart> =>
      ipcRenderer.invoke('study:startSession', input),
    /** One card's prompt and answer key (written once per section, then cached). */
    cardQuestion: (cardId: string): Promise<StudyCardQuestion> => ipcRenderer.invoke('study:cardQuestion', cardId),
    /** Grade a card after reveal and record the attempt. */
    answer: (input: StudyAnswerInput): Promise<StudyAnswerResult> => ipcRenderer.invoke('study:answer', input),
    sessionSummary: (sessionId: string, project?: string): Promise<StudySessionReport> =>
      ipcRenderer.invoke('study:sessionSummary', sessionId, project),
  },
  ollama: {
    health: (): Promise<OllamaHealth> => ipcRenderer.invoke('ollama:health'),
  },
  llm: {
    status: (): Promise<LlmStatus> => ipcRenderer.invoke('llm:status'),
  },
  providers: {
    list: (): Promise<{
      providers: ProviderConfig[]
      selected: ProviderSelection
      presets: ProviderPresetInfo[]
    }> => ipcRenderer.invoke('providers:list'),
    setSelected: (sel: ProviderSelection): Promise<ProviderSelection> =>
      ipcRenderer.invoke('providers:setSelected', sel),
    setEnabled: (id: string, enabled: boolean): Promise<ProviderConfig[]> =>
      ipcRenderer.invoke('providers:setEnabled', id, enabled),
    /** apiKey is write-only: sent to main, stored locally, never returned. */
    save: (draft: ProviderDraft): Promise<ProviderConfig> => ipcRenderer.invoke('providers:save', draft),
    remove: (id: string): Promise<boolean> => ipcRenderer.invoke('providers:remove', id),
    test: (draft: ProviderDraft): Promise<ProviderTestResult> => ipcRenderer.invoke('providers:test', draft),
    fetchModels: (draft: ProviderDraft): Promise<ProviderModelsResult> =>
      ipcRenderer.invoke('providers:fetchModels', draft),
  },
  plugins: {
    list: (): Promise<PluginListResult> => ipcRenderer.invoke('plugins:list'),
    reload: (): Promise<PluginListResult> => ipcRenderer.invoke('plugins:reload'),
    setEnabled: (id: string, enabled: boolean): Promise<PluginListResult> =>
      ipcRenderer.invoke('plugins:setEnabled', id, enabled),
    remove: (id: string): Promise<PluginListResult> => ipcRenderer.invoke('plugins:remove', id),
    install: (kind?: 'folder' | 'zip'): Promise<PluginInstallResult> =>
      ipcRenderer.invoke('plugins:install', kind),
    preview: (kind?: 'folder' | 'zip'): Promise<PluginPreviewResult> =>
      ipcRenderer.invoke('plugins:preview', kind),
    installFromPath: (srcPath: string): Promise<PluginInstallResult> =>
      ipcRenderer.invoke('plugins:installFromPath', srcPath),
    listRemoved: (): Promise<RemovedPlugin[]> => ipcRenderer.invoke('plugins:listRemoved'),
    restore: (key: string): Promise<PluginListResult> => ipcRenderer.invoke('plugins:restore', key),
    listBundled: (): Promise<PluginPreview[]> => ipcRenderer.invoke('plugins:listBundled'),
    openFolder: (): Promise<{ path: string; error?: string }> => ipcRenderer.invoke('plugins:openFolder'),
    contributions: (): Promise<PluginContributions> => ipcRenderer.invoke('plugins:contributions'),
  },
  app: {
    openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke('app:openExternal', url),
    onMenuAction: (callback: (action: MenuAction) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, action: MenuAction) => callback(action)
      ipcRenderer.on('menu:action', listener)
      return () => ipcRenderer.removeListener('menu:action', listener)
    },
  },
  chat: {
    listSessions: (): Promise<ChatSession[]> => ipcRenderer.invoke('chat:listSessions'),
    createSession: (input?: CreateSessionInput): Promise<ChatSession> =>
      ipcRenderer.invoke('chat:createSession', input),
    getSession: (id: string): Promise<ChatSession | null> =>
      ipcRenderer.invoke('chat:getSession', id),
    deleteSession: (id: string): Promise<boolean> =>
      ipcRenderer.invoke('chat:deleteSession', id),
    updateSessionTitle: (id: string, title: string): Promise<ChatSession | null> =>
      ipcRenderer.invoke('chat:updateSessionTitle', id, title),
    listMessages: (sessionId: string): Promise<ChatMessage[]> =>
      ipcRenderer.invoke('chat:listMessages', sessionId),
    send: (input: ChatSendInput): Promise<ChatSendResult> =>
      ipcRenderer.invoke('chat:send', input),
    /** Streaming (#414): pieces of replies for turns sent with a `streamId`. */
    onStream: (cb: (ev: ChatStreamEvent) => void): (() => void) => {
      const listener = (_e: unknown, ev: ChatStreamEvent) => cb(ev)
      ipcRenderer.on('chat:stream', listener)
      return () => ipcRenderer.removeListener('chat:stream', listener)
    },
  },
  import: {
    // #276: `project`, when given, pins the import to that project; omit (or
    // null) for the pre-#276 behaviour of deriving it from the source.
    fromUrl: (url: string, project?: string | null): Promise<ImportFromUrlResult> =>
      ipcRenderer.invoke('import:fromUrl', url, project ?? null),
    fromMarkdown: (project?: string | null): Promise<MarkdownImportResult> =>
      ipcRenderer.invoke('import:markdown', project ?? null),
    fromBook: (project?: string | null): Promise<BookImportResult> =>
      ipcRenderer.invoke('import:book', project ?? null),
  },
  prompts: {
    list: (): Promise<Prompt[]> => ipcRenderer.invoke('prompts:list'),
    get: (id: string): Promise<Prompt | null> => ipcRenderer.invoke('prompts:get', id),
    create: (input: CreatePromptInput): Promise<Prompt> =>
      ipcRenderer.invoke('prompts:create', input),
    update: (id: string, patch: UpdatePromptPatch): Promise<Prompt | null> =>
      ipcRenderer.invoke('prompts:update', id, patch),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('prompts:delete', id),
    export: (input: PersonalityExportInput): Promise<PersonalityExportResult> =>
      ipcRenderer.invoke('prompts:export', input),
    import: (): Promise<PersonalityImportResult> => ipcRenderer.invoke('prompts:import'),
    preview: (input: PersonalityPreviewInput): Promise<PersonalityPreviewResult> =>
      ipcRenderer.invoke('prompts:preview', input),
  },
  profiles: {
    list: (): Promise<ChatProfile[]> => ipcRenderer.invoke('profiles:list'),
    get: (id: string): Promise<ChatProfile | null> =>
      ipcRenderer.invoke('profiles:get', id),
    create: (input: CreateChatProfileInput): Promise<ChatProfile> =>
      ipcRenderer.invoke('profiles:create', input),
    update: (id: string, patch: UpdateChatProfilePatch): Promise<ChatProfile | null> =>
      ipcRenderer.invoke('profiles:update', id, patch),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('profiles:delete', id),
  },
  projects: {
    list: (): Promise<ProjectSummary[]> => ipcRenderer.invoke('projects:list'),
    rename: (from: string, to: string): Promise<ProjectResult> =>
      ipcRenderer.invoke('projects:rename', from, to),
    merge: (from: string, into: string): Promise<ProjectResult> =>
      ipcRenderer.invoke('projects:merge', from, into),
    delete: (name: string): Promise<ProjectResult> =>
      ipcRenderer.invoke('projects:delete', name),
    getSettings: (name: string): Promise<ProjectSettings> =>
      ipcRenderer.invoke('projects:getSettings', name),
    /** Set or clear (null / '') a project's exam date (`YYYY-MM-DD`). */
    setExamDate: (name: string, examDate: string | null): Promise<ProjectSettings> =>
      ipcRenderer.invoke('projects:setExamDate', name, examDate),
    /** "Ask multiple-choice questions as multiple choice" for a project (#324). */
    setMultipleChoice: (name: string, on: boolean): Promise<ProjectSettings> =>
      ipcRenderer.invoke('projects:setMultipleChoice', name, on),
    /** What the project's exam runs on, e.g. "OpenShift" "4.21" (#464); empty clears. */
    setExamVersion: (name: string, product: string | null, version: string | null): Promise<ProjectSettings> =>
      ipcRenderer.invoke('projects:setExamVersion', name, product, version),
    /** The exam's public objectives, pasted one per line (#464); empty clears. */
    setExamObjectives: (name: string, text: string | null): Promise<ProjectSettings> =>
      ipcRenderer.invoke('projects:setExamObjectives', name, text),
  },
  citationPack: {
    export: (input: CitationPackExportInput): Promise<CitationPackExportResult> =>
      ipcRenderer.invoke('citationPack:export', input),
  },
  media: {
    pickLocal: (): Promise<MediaPickLocalResult> =>
      ipcRenderer.invoke('media:pickLocal'),
    ingestLocal: (input: MediaIngestLocalInput): Promise<MediaIngestResult> =>
      ipcRenderer.invoke('media:ingestLocal', input),
    ingestYoutube: (input: MediaIngestYoutubeInput): Promise<MediaIngestResult> =>
      ipcRenderer.invoke('media:ingestYoutube', input),
    listProjects: (): Promise<MediaProjectInfo[]> =>
      ipcRenderer.invoke('media:listProjects'),
    /** Per-video Media chat state (#329): restore conversation/voice/playhead. */
    getMediaState: (videoKey: string): Promise<MediaStateRow | null> =>
      ipcRenderer.invoke('media:getMediaState', videoKey),
    /** Most recently studied video — Media chat reopens it on mount (#329). */
    getLatestMediaState: (): Promise<MediaStateRow | null> =>
      ipcRenderer.invoke('media:getLatestMediaState'),
    /** Throttled save (~5 s) of the open video's state (#329). */
    setMediaState: (input: MediaStateInput): Promise<MediaStateRow> =>
      ipcRenderer.invoke('media:setMediaState', input),
    /** Video bookmarks (#334): sorted by time, kept per video across sessions. */
    listBookmarks: (videoKey: string): Promise<MediaBookmark[]> =>
      ipcRenderer.invoke('media:listBookmarks', videoKey),
    addBookmark: (input: MediaBookmarkAddInput): Promise<MediaBookmark> =>
      ipcRenderer.invoke('media:addBookmark', input),
    updateBookmark: (input: MediaBookmarkUpdateInput): Promise<MediaBookmark | null> =>
      ipcRenderer.invoke('media:updateBookmark', input),
    deleteBookmark: (id: string): Promise<boolean> =>
      ipcRenderer.invoke('media:deleteBookmark', id),
    /** "Make cards from bookmarks": one Study card per bookmark, no duplicates. */
    bookmarkCards: (input: MediaBookmarkCardsInput): Promise<MediaBookmarkCardsResult> =>
      ipcRenderer.invoke('media:bookmarkCards', input),
    /** Bookmarks as Markdown with timestamp links (by video, or a whole project). */
    bookmarksMarkdown: (input: { videoKey?: string; project?: string }): Promise<string> =>
      ipcRenderer.invoke('media:bookmarksMarkdown', input),
    // #364: Exam tutor.
    tutorQuiz: (input: TutorQuizInput): Promise<TutorQuiz> => ipcRenderer.invoke('media:tutorQuiz', input),
    tutorHint: (input: TutorHintInput): Promise<TutorHint> => ipcRenderer.invoke('media:tutorHint', input),
    tutorReveal: (input: TutorRevealInput): Promise<TutorReveal> => ipcRenderer.invoke('media:tutorReveal', input),
    tutorWhy: (input: TutorWhyInput): Promise<TutorWhyResult> => ipcRenderer.invoke('media:tutorWhy', input),
    tutorPractice: (input: TutorPracticeInput): Promise<TutorPracticeResult> =>
      ipcRenderer.invoke('media:tutorPractice', input),
    tutorMisses: (videoKey: string): Promise<TutorMiss[]> => ipcRenderer.invoke('media:tutorMisses', videoKey),
    // #365: Study guide / research notes.
    guideList: (videoKey: string): Promise<MediaGuide[]> => ipcRenderer.invoke('media:guideList', videoKey),
    guideGet: (guideId: string): Promise<MediaGuide> => ipcRenderer.invoke('media:guideGet', guideId),
    guideStart: (input: GuideStartInput): Promise<MediaGuide> => ipcRenderer.invoke('media:guideStart', input),
    guideSettings: (input: GuideSettingsInput): Promise<MediaGuide> => ipcRenderer.invoke('media:guideSettings', input),
    guideCheckSummary: (input: GuideSummaryCheckInput): Promise<GuideSummaryCheck> =>
      ipcRenderer.invoke('media:guideCheckSummary', input),
    guideSaveCheckpoint: (input: GuideCheckpointSaveInput): Promise<MediaGuide> =>
      ipcRenderer.invoke('media:guideSaveCheckpoint', input),
    guideDraft: (input: GuideDraftInput): Promise<MediaGuide> => ipcRenderer.invoke('media:guideDraft', input),
    guideConfirm: (input: GuideConfirmInput): Promise<MediaGuide> => ipcRenderer.invoke('media:guideConfirm', input),
    guideAdd: (input: GuideAddInput): Promise<MediaGuide> => ipcRenderer.invoke('media:guideAdd', input),
    guideDeleteEntry: (entryId: string): Promise<MediaGuide> => ipcRenderer.invoke('media:guideDeleteEntry', entryId),
    guideRelated: (guideId: string, query?: string): Promise<GuideRelatedNote[]> =>
      ipcRenderer.invoke('media:guideRelated', guideId, query),
    guideConnect: (input: GuideConnectInput): Promise<MediaGuide> => ipcRenderer.invoke('media:guideConnect', input),
    guideCards: (guideId: string): Promise<GuideCardsResult> => ipcRenderer.invoke('media:guideCards', guideId),
    findExistingProject: (input: MediaFindExistingInput): Promise<MediaExistingProject | null> =>
      ipcRenderer.invoke('media:findExistingProject', input),
    notesNear: (input: MediaNotesNearInput): Promise<Item[]> =>
      ipcRenderer.invoke('media:notesNear', input),
    youtubeEmbedUrl: (url: string): Promise<string | null> =>
      ipcRenderer.invoke('media:youtubeEmbedUrl', url),
    ensurePersonas: (): Promise<MediaEnsurePersonasResult> =>
      ipcRenderer.invoke('media:ensurePersonas'),
    applyPersona: (input: MediaApplyPersonaInput): Promise<MediaApplyPersonaResult> =>
      ipcRenderer.invoke('media:applyPersona', input),
    createPersona: (input: MediaCreatePersonaInput): Promise<MediaCreatePersonaResult> =>
      ipcRenderer.invoke('media:createPersona', input),
    listVoicePacks: (): Promise<MediaVoicePackInfo[]> =>
      ipcRenderer.invoke('media:listVoicePacks'),
    onIngestProgress: (callback: (progress: MediaIngestProgress) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, progress: MediaIngestProgress) =>
        callback(progress)
      ipcRenderer.on('media:ingestProgress', listener)
      return () => ipcRenderer.removeListener('media:ingestProgress', listener)
    },
    cancelIngest: (): Promise<boolean> => ipcRenderer.invoke('media:cancelIngest'),
  },
  jobs: {
    /** Long-job progress streamed from the worker via main (#298). */
    onJobProgress: (callback: (progress: JobProgressEvent) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, progress: JobProgressEvent) =>
        callback(progress)
      ipcRenderer.on('jobs:progress', listener)
      return () => ipcRenderer.removeListener('jobs:progress', listener)
    },
  },
  updates: {
    /** Launch check: honors the setting and skips dev builds and the snap. */
    checkOnLaunch: (): Promise<UpdateCheckResult> => ipcRenderer.invoke('updates:checkOnLaunch'),
    /** Manual "Check now": always asks GitHub. */
    check: (): Promise<UpdateCheckResult> => ipcRenderer.invoke('updates:check'),
    getSettings: (): Promise<UpdateSettings> => ipcRenderer.invoke('updates:getSettings'),
    setSettings: (patch: Partial<UpdateSettings>): Promise<UpdateSettings> =>
      ipcRenderer.invoke('updates:setSettings', patch),
  },
  teach: {
    plan: (input: TeachPlanInput): Promise<TeachPlan> => ipcRenderer.invoke('teach:plan', input),
    check: (input: TeachCheckInput): Promise<TeachFeedback> => ipcRenderer.invoke('teach:check', input),
    /** "Explain it back" (#416): grounded feedback on the learner's own explanation of a note. */
    explain: (input: ExplainBackInput): Promise<ExplainBackFeedback> => ipcRenderer.invoke('teach:explain', input),
    /** Notes behind missed concepts → Study cards due now (after the learner confirms). */
    missed: (itemIds: string[]): Promise<TeachMissedResult> => ipcRenderer.invoke('teach:missed', itemIds),
  },
  voice: {
    getSettings: (): Promise<VoiceSettings> => ipcRenderer.invoke('voice:getSettings'),
    setSettings: (patch: Partial<VoiceSettings>): Promise<VoiceSettings> => ipcRenderer.invoke('voice:setSettings', patch),
    status: (): Promise<VoiceStatus> => ipcRenderer.invoke('voice:status'),
    /** A 16 kHz mono WAV recording → text. */
    transcribe: (wav: Uint8Array): Promise<VoiceTranscribeResult> => ipcRenderer.invoke('voice:transcribe', wav),
    /** Text → WAV from the speech provider. */
    speak: (text: string): Promise<VoiceSpeakResult> => ipcRenderer.invoke('voice:speak', text),
    pull: (model: string): Promise<VoicePullProgress> => ipcRenderer.invoke('voice:pull', model),
    /** Download Piper and one of its voices (#415); progress arrives on onPullProgress as `piper:<voice id>`. */
    piperDownload: (voiceId: string): Promise<VoicePullProgress> => ipcRenderer.invoke('voice:piperDownload', voiceId),
    onPullProgress: (cb: (p: VoicePullProgress) => void): (() => void) => {
      const listener = (_e: unknown, p: VoicePullProgress) => cb(p)
      ipcRenderer.on('voice:pullProgress', listener)
      return () => ipcRenderer.removeListener('voice:pullProgress', listener)
    },
    micAccess: (): Promise<VoiceMicAccess> => ipcRenderer.invoke('voice:micAccess'),
  },
  bridge: {
    status: (): Promise<{ running: boolean; host: string; port: number; version: string; error?: string }> =>
      ipcRenderer.invoke('bridge:status'),
    getToken: (): Promise<string> => ipcRenderer.invoke('bridge:getToken'),
    rotateToken: (): Promise<string> => ipcRenderer.invoke('bridge:rotateToken'),
  },
  mcp: {
    listServers: (): Promise<McpServerSummary[]> => ipcRenderer.invoke('mcp:listServers'),
    addServer: (input: McpAddServerInput): Promise<McpServerSummary> =>
      ipcRenderer.invoke('mcp:addServer', input),
    ensureNotion: (): Promise<McpServerSummary> => ipcRenderer.invoke('mcp:ensureNotion'),
    removeServer: (id: string): Promise<boolean> => ipcRenderer.invoke('mcp:removeServer', id),
    connect: (id: string): Promise<McpConnectResult> => ipcRenderer.invoke('mcp:connect', id),
    disconnect: (id: string): Promise<McpServerSummary> =>
      ipcRenderer.invoke('mcp:disconnect', id),
    cancelAuth: (id: string): Promise<McpServerSummary | null> =>
      ipcRenderer.invoke('mcp:cancelAuth', id),
    listTools: (id: string): Promise<McpToolSummary[]> =>
      ipcRenderer.invoke('mcp:listTools', id),
    callTool: (input: McpCallToolInput): Promise<McpCallToolResult> =>
      ipcRenderer.invoke('mcp:callTool', input),
    /** Add a documentation preset (Context7, Red Hat Documentation, AWS Knowledge) or return the existing one (#463). */
    addPreset: (presetId: McpPresetId): Promise<McpServerSummary> =>
      ipcRenderer.invoke('mcp:addPreset', presetId),
    /** Allow or stop doc search on one server (#463). */
    setDocsSearch: (id: string, on: boolean): Promise<McpServerSummary> =>
      ipcRenderer.invoke('mcp:setDocsSearch', id, on),
    check: (id: string): Promise<McpCheckResult> => ipcRenderer.invoke('mcp:check', id),
  },
  /** Search documentation MCP servers and save results as notes (#463). */
  docs: {
    search: (input: DocsSearchInput): Promise<DocsSearchResponse> => ipcRenderer.invoke('docs:search', input),
    save: (input: DocsSaveInput): Promise<Item> => ipcRenderer.invoke('docs:save', input),
  },
  /** Hands-on labs from a project's notes (#464). Vault never runs the commands. */
  labs: {
    generate: (input: LabGenerateInput): Promise<LabGenerateResult> => ipcRenderer.invoke('labs:generate', input),
    list: (project?: string | null): Promise<LabSummary[]> => ipcRenderer.invoke('labs:list', project ?? null),
    get: (id: string): Promise<Lab | null> => ipcRenderer.invoke('labs:get', id),
    check: (input: LabCheckInput): Promise<LabCheckResult> => ipcRenderer.invoke('labs:check', input),
    /** What to practise next, with reasons (#469). Fixed rules, no model. */
    suggest: (project: string): Promise<LabSuggestions> => ipcRenderer.invoke('labs:suggest', project),
    /** Each exam objective with the labs and notes that cover it. */
    coverage: (project: string): Promise<ObjectiveCoverage[]> => ipcRenderer.invoke('labs:coverage', project),
    /** Labs and saved doc pages made for a version other than the exam's. */
    versionLeftovers: (project: string): Promise<VersionLeftovers> => ipcRenderer.invoke('labs:versionLeftovers', project),
    miss: (id: string, taskIndex: number): Promise<{ lab: Lab; cards: number }> => ipcRenderer.invoke('labs:miss', id, taskIndex),
  },
}

contextBridge.exposeInMainWorld('lkv', api)

export type LkvApi = typeof api
/** Named export so smokes can exercise the API object directly. */
export { api }
