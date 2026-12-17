/** Shared types for Local Knowledge Vault IPC and domain models */

export type Para = 'projects' | 'areas' | 'resources' | 'archives'
export type ItemKind = string
export type ItemStatus = string

/** Application-menu actions sent to the renderer (CmdOrCtrl+N / F / K). */
export type MenuAction = 'new-note' | 'find' | 'ask'

export interface Item {
  id: string
  title: string
  summary: string | null
  body: string
  para: Para
  kind: string
  status: string
  project: string | null
  created_at: string
  updated_at: string
}

export interface ItemFilters {
  para?: Para | ''
  kind?: string
  status?: string
  project?: string
}

/** A first-class project name and how many notes carry it. */
export interface ProjectSummary {
  name: string
  count: number
  /** Saved exam date (`YYYY-MM-DD`) for this project, or null (#261). */
  examDate?: string | null
}

/** Per-project settings (#261). Keyed by project name; follows renames. */
export interface ProjectSettings {
  name: string
  examDate: string | null
  /** "Ask multiple-choice questions as multiple choice" (#324); on by default. */
  multipleChoice: boolean
  /** The product the exam runs on, e.g. "OpenShift" (#464). Doc searches from labs default to it. */
  examProduct?: string | null
  /** The product version the exam runs on, e.g. "4.21", entered from the exam page (#464). */
  examVersion?: string | null
  /** The exam's public objectives, one per entry, pasted by the user from the official exam page (#464). */
  examObjectives?: string[]
}

/** Result of a project rename/merge/delete (count of notes affected). */
export interface ProjectResult {
  count: number
}

export interface CreateItemInput {
  title: string
  body?: string
  para?: Para
  kind?: string
  status?: string
  project?: string | null
  summary?: string | null
}

export interface UpdateItemPatch {
  title?: string
  body?: string
  para?: Para
  kind?: string
  status?: string
  project?: string | null
  summary?: string | null
}

export interface SearchHit {
  id: string
  title: string
  snippet: string
  score: number
  para: Para
  kind: string
  project: string | null
  /** Full matching chunk text (when a long note matched at chunk level). */
  passage?: string
}

export interface SearchQueryInput {
  text: string
  filters?: ItemFilters
  limit?: number
  /** When true, transcript (source) chunks sort after the user's own notes. */
  sourcesLast?: boolean
}

export interface SearchQueryResult {
  hits: SearchHit[]
}

export interface Citation {
  id: string
  title: string
  /** Project/source the cited note belongs to (for traceability in chips). */
  project?: string | null
}

export interface AskGroundedInput {
  question: string
  filters?: ItemFilters
  limit?: number
  systemExtra?: string
  /** When true, transcript (source) chunks sort after the user's own notes. */
  sourcesLast?: boolean
}

export interface AskGroundedResult {
  answer: string
  citations: Citation[]
  hits: SearchHit[]
  /** True when the answer has substance but cites nothing (#235): a UI warning, never stored text. */
  uncited?: boolean
  /** Set when a model produced the answer. */
  provider?: AnswerProvider
  offline?: boolean
  error?: string
}

export interface OllamaHealth {
  ok: boolean
  models?: string[]
  /** parameter_size per model when Ollama reports it (e.g. "8.2B"). */
  modelSizes?: Record<string, string>
  error?: string
}

export interface ListItemsInput {
  filters?: ItemFilters
  query?: string
}

/** Long-job progress, streamed from the job worker to the renderer (#298). */
export interface JobProgressEvent {
  job: 'import-markdown' | 'import-book' | 'enroll-project'
  done: number
  total: number
  label: string
}

/* ---- Chat sessions / messages ---- */

export type ChatMode = 'grounded' | 'brainstorm'
export type ChatRole = 'user' | 'assistant' | 'system'

export interface ChatSession {
  id: string
  title: string
  mode: ChatMode
  filters_json: string | null
  created_at: string
  updated_at: string
}

export interface ChatMessage {
  id: string
  session_id: string
  role: ChatRole
  content: string
  citations_json: string | null
  hits_json: string | null
  /** JSON AnswerProvider for model-written assistant messages (#45). */
  provider_json: string | null
  /** True when the answer had substance but cited nothing (#235). Metadata only; never in `content`. */
  uncited: boolean
  created_at: string
}

export interface CreateSessionInput {
  title?: string
  mode?: ChatMode
  filters?: ItemFilters
}

export interface ChatSendInput {
  sessionId: string
  text: string
  /** What gets stored (and titled) as the user message when it differs from `text` (#329). */
  displayContent?: string
  filters?: ItemFilters
  promptId?: string
  systemPrompt?: string
  limit?: number
  /** When true, transcript (source) chunks sort after the user's own notes. */
  sourcesLast?: boolean
  /**
   * Follow playhead (#161): when set, transcript chunks overlapping this
   * window are retrieved first (even if keyword search misses them), so the
   * answer is grounded in the notes around the current moment.
   */
  mediaWindow?: { centerSec: number; windowSec: number }
  /**
   * Several playhead windows at once (#334, "Summarize my bookmarks"): the
   * transcript chunks around each centre are retrieved first, in time order.
   */
  mediaWindows?: Array<{ centerSec: number; windowSec: number }>
  /** Talk it through (#413): the reply is read aloud, so ask for short spoken sentences. */
  spoken?: boolean
  /**
   * Streaming (#414): when set, main sends `chat:stream` events tagged with this
   * id while the model writes, so the reply can be shown and spoken early. The
   * finished, citation-checked message still comes back as the result.
   */
  streamId?: string
}

/** One streaming event for a chat turn (#414). `reset`: drop what was streamed so far. */
export type ChatStreamEvent =
  | { streamId: string; type: 'delta'; text: string }
  | { streamId: string; type: 'reset' }

export interface ChatSendResult {
  assistant: ChatMessage
  messages: ChatMessage[]
  session: ChatSession
  offline?: boolean
  error?: string
}

/* ---- Prompts ---- */

export interface Prompt {
  id: string
  name: string
  body: string
  description: string | null
  created_at: string
  updated_at: string
}

export interface CreatePromptInput {
  name: string
  body: string
  description?: string | null
}

export interface UpdatePromptPatch {
  name?: string
  body?: string
  description?: string | null
}

/** A portable, versioned personality export (#164). Validated on import. */
export interface PersonalityPack {
  kind: 'vault.personality'
  version: number
  name: string
  description: string | null
  body: string
  exportedAt: string
}

export interface PersonalityExportInput {
  id: string
  /** 'file' writes a `.json` via a save dialog; 'clipboard' copies the JSON text. */
  target?: 'file' | 'clipboard'
}

export interface PersonalityExportResult {
  canceled?: boolean
  target?: 'file' | 'clipboard'
  /** Absolute path of the written file (target: 'file' only). */
  path?: string
  name?: string
  error?: string
}

export interface PersonalityImportResult {
  canceled?: boolean
  prompt?: Prompt
  error?: string
}

export interface PersonalityPreviewInput {
  question: string
  /** Draft instructions. Empty means "no personality" (plain grounded answer). */
  body?: string
  filters?: ItemFilters
  /** Also run the answer without the personality and return it for comparison. */
  compare?: boolean
}

export interface PersonalityPreviewResult {
  answer: string
  citations: Citation[]
  offline?: boolean
  error?: string
  defaultAnswer?: string
  defaultCitations?: Citation[]
  defaultOffline?: boolean
}


/* ---- LLM providers (renderer-safe; API keys NEVER cross IPC — only hasKey) ---- */

/** Transport family. 'gemini' uses Google's official OpenAI-compatible endpoint. */
export type ProviderKind = 'ollama' | 'openai-compatible' | 'anthropic' | 'gemini'
export type ProviderSource = 'builtin' | 'user' | 'plugin'
/**
 * 'auto' = local-first resolution, then enabled cloud providers;
 * 'auto-local' = the same, but never a cloud provider (#45);
 * otherwise a provider id.
 */
export type ProviderSelection = 'auto' | 'auto-local' | string

/** Which provider produced an answer, so the UI can flag cloud answers (#45). */
export interface AnswerProvider {
  id: string
  label: string
  model: string
  /** False when the question and note passages left this computer. */
  local: boolean
  /** True when Auto picked a cloud provider (no local model answered). */
  fallback: boolean
}

export interface ProviderHealth {
  ok: boolean
  /** Installed / listed models (local: installed models). */
  models?: string[]
  /** Ollama parameter sizes when reported, keyed by model name (e.g. "1.2B"). */
  modelSizes?: Record<string, string>
  error?: string
  /** True when health was not probed (cloud: we don't ping on every status poll). */
  skipped?: boolean
}

export interface ProviderConfig {
  id: string
  kind: ProviderKind
  label: string
  baseUrl: string
  /** Empty for local providers = auto-pick an installed model. */
  model: string
  hasKey: boolean
  /** Key required to call (cloud) vs optional (local / custom). */
  requiresKey: boolean
  local: boolean
  enabled: boolean
  source: ProviderSource
  /** Preset this came from (openai, groq, lmstudio, custom …). */
  presetId?: string
  /** Plugin id when source === 'plugin'. */
  pluginId?: string
  /** Where the key lives (env var name or 'file'), never the key itself. */
  keySource?: 'env' | 'file' | null
  health?: ProviderHealth
}

export interface ProviderPresetInfo {
  id: string
  kind: ProviderKind
  label: string
  baseUrl: string
  defaultModel: string
  local: boolean
  requiresKey: boolean
  /** GET {baseUrl}/models works (Fetch models button). */
  supportsModelList: boolean
  docsUrl?: string
  keyUrl?: string
  notes?: string
  /** Plugin-contributed presets. */
  pluginId?: string
}

export interface ActiveProviderInfo {
  id: string
  label: string
  kind: ProviderKind
  local: boolean
  model: string
  /** Detected local model looks tiny (<3B params) — show a gentle hint. */
  smallModel?: boolean
}

export interface LlmStatus {
  selected: ProviderSelection
  active: ActiveProviderInfo | null
  message: string
  providers: ProviderConfig[]
  /** Nothing local detected and no cloud provider enabled → show first-run card. */
  needsSetup: boolean
  /** Recommended local model for the first-run card. */
  recommendedLocalModel: { name: string; command: string; why: string }
  /** How API keys and the bridge token are saved on this computer (#237). Set by llm:status. */
  keyStorage?: 'encrypted' | 'plaintext'
}

export interface ProviderDraft {
  /** Existing id when editing; omitted when adding. */
  id?: string
  presetId?: string
  kind: ProviderKind
  label: string
  baseUrl: string
  model: string
  local?: boolean
  enabled?: boolean
  /** undefined = keep existing key; '' or null = clear; string = set. */
  apiKey?: string | null
}

export interface ProviderTestResult {
  ok: boolean
  latencyMs: number
  model?: string
  sample?: string
  error?: string
}

export interface ProviderModelsResult {
  ok: boolean
  models: string[]
  error?: string
}

/* ---- Declarative plugins (plugin.json, no code execution) ---- */

export interface PluginProviderPreset {
  id: string
  label: string
  kind: 'openai-compatible' | 'anthropic' | 'ollama' | 'gemini'
  baseUrl: string
  defaultModel: string
  local?: boolean
  requiresKey?: boolean
  docsUrl?: string
  notes?: string
}

export interface PluginPersona {
  name: string
  /** Voice / style text; Vault wraps it in the fixed grounding rules. */
  prompt: string
  description?: string
}

export interface PluginPromptPack {
  name: string
  prompts: string[]
}

export interface PluginMcpServerPreset {
  name: string
  url: string
  description?: string
}

export interface PluginManifest {
  schemaVersion: 1
  id: string
  name: string
  version: string
  description?: string
  author?: string
  homepage?: string
  contributes: {
    providers?: PluginProviderPreset[]
    personas?: PluginPersona[]
    promptPacks?: PluginPromptPack[]
    mcpServers?: PluginMcpServerPreset[]
  }
}

export interface PluginInfo {
  id: string
  name: string
  version: string
  description: string
  author?: string
  source: 'builtin' | 'installed'
  enabled: boolean
  /** Folder on disk (installed only). */
  dir?: string
  /** Short summary like ["2 providers", "1 persona"]. */
  contributes: string[]
  manifest?: PluginManifest
  /** data: URL of icon.png when shipped (≤ 256 KB). */
  iconDataUrl?: string
}

export interface PluginLoadError {
  /** Folder name under plugins/ */
  folder: string
  dir: string
  errors: string[]
}

export interface PluginListResult {
  /** Installed (declarative) plugins. Built-in panels come from the renderer registry. */
  plugins: PluginInfo[]
  errors: PluginLoadError[]
  pluginsDir: string
  /** Disabled plugin ids (installed or built-in). */
  disabled: string[]
}

export interface PluginInstallResult {
  ok: boolean
  canceled?: boolean
  plugin?: PluginInfo
  errors?: string[]
  /** Non-fatal notes (e.g. skipped non-asset files, replaced older version). */
  warnings?: string[]
}

export interface PluginContributions {
  providers: Array<PluginProviderPreset & { pluginId: string }>
  personas: Array<PluginPersona & { pluginId: string; pluginName: string }>
  promptPacks: Array<PluginPromptPack & { pluginId: string; pluginName: string }>
  mcpServers: Array<PluginMcpServerPreset & { pluginId: string; pluginName: string }>
}

/* ---- Add-on install preview / removed (recoverable) plugins ---- */

export interface PluginCloudProvider {
  label: string
  domain: string
}

/** A pre-install preview of what an add-on contributes, in plain language. */
export interface PluginPreview {
  id: string
  name: string
  version: string
  description: string
  author?: string
  /** Plain-language "what it adds" strings, e.g. ["2 cloud AI providers", "1 voice"]. */
  adds: string[]
  /** Cloud (non-local) providers with their domains — surfaced for install consent. */
  cloudProviders: PluginCloudProvider[]
  /** Local (non-cloud) provider labels, if any. */
  localProviders: string[]
  /** Filesystem path to install from (bundled or user-picked). */
  sourcePath: string
}

export interface PluginPreviewResult {
  canceled?: boolean
  preview?: PluginPreview
  errors?: string[]
}

export interface RemovedPlugin {
  /** Directory name under plugins-removed/ (stable restore key). */
  key: string
  id: string
  name: string
  version: string
}

/* ---- Import from URL ---- */

export interface ImportFromUrlResult {
  item: Item
  tagsSource: 'llm' | 'heuristic'
  warning?: string
}

/* ---- Import Markdown / Obsidian notes from a folder ---- */

export interface MarkdownImportResult {
  /** True when the user cancelled the folder picker. */
  canceled?: boolean
  imported: number
  skipped: number
  /** Ids of the notes that were created (in walk order). */
  itemIds: string[]
  /** Per-file human-readable problems (empty files are silent, not listed). */
  errors: string[]
}

/* ---- Import local books / PDFs (#162) ---- */

export interface BookImportResult {
  canceled?: boolean
  format?: 'epub' | 'pdf'
  project?: string
  imported: number
  skipped: number
  emptyPages?: number
  /** Repeated header/footer/banner lines dropped from the PDF (debug aid). */
  removedLines?: number
  itemIds: string[]
  errors: string[]
}


/* ---- Chat profiles (user-saved Personality + Project) ---- */

export interface ChatProfile {
  id: string
  name: string
  prompt_id: string
  project: string
  created_at: string
  updated_at: string
}

export interface CreateChatProfileInput {
  name: string
  promptId: string
  project?: string
}

export interface UpdateChatProfilePatch {
  name?: string
  promptId?: string
  project?: string
}

/* ---- Citation pack export ---- */

export interface CitationPackExportInput {
  sessionId: string
  /** Optional profile label for manifest.profileHint */
  profileHint?: string
}

export interface CitationPackExportResult {
  canceled?: boolean
  path?: string
  zipPath?: string
  folderPath?: string
  noteCount?: number
  missingCount?: number
}

/* ---- Media chat ingest ---- */

export interface MediaIngestLocalInput {
  mediaPath: string
  captionsPath: string
  project?: string
  replaceExisting?: boolean
}

export interface MediaIngestYoutubeInput {
  url: string
  project?: string
  replaceExisting?: boolean
}

export interface MediaIngestResult {
  project: string
  title: string
  noteCount: number
  itemIds: string[]
  promptId: string
  profileId: string
  sourceType: 'local' | 'youtube'
  mediaPath?: string
  mediaUrl?: string
  mediaProtocolUrl?: string
}

/** Progress event emitted from main → renderer while a media ingest runs (#128). */
export interface MediaIngestProgress {
  stage: string
  noteCount?: number
}

export interface MediaProjectInfo {
  project: string
  noteCount: number
  sourceType: 'local' | 'youtube' | 'unknown'
  mediaPath?: string
  mediaUrl?: string
  mediaProtocolUrl?: string
  updatedAt: string
}

/** Persisted per-video Media chat state (#329), keyed by a stable video key. */
export interface MediaStateRow {
  /** YouTube URL or local file path — never the per-run `lkvmedia://` id. */
  videoKey: string
  project: string
  /** Continuing chat session for this video (null until the first send). */
  sessionId: string | null
  lastPositionSec: number
  voice: string | null
  followPlayhead: boolean
  updatedAt: string
}

/** Partial update: fields left out keep their stored value. */
export interface MediaStateInput {
  videoKey: string
  project?: string
  sessionId?: string | null
  lastPositionSec?: number
  voice?: string | null
  followPlayhead?: boolean
}

/** A video bookmark in Media chat (#334): a labelled moment you can come back to. */
export interface MediaBookmark {
  id: string
  /** Same stable key as Media chat state: YouTube URL or local file path. */
  videoKey: string
  project: string
  videoTitle: string
  sourceType: 'local' | 'youtube'
  positionSec: number
  /** Optional short label ('' when none). */
  label: string
  /** Review, Confused, Exam or a custom tag; null when untagged. */
  tag: string | null
  createdAt: string
  updatedAt: string
  /** The transcript text at that moment (metadata stripped, trimmed), when there is one. */
  transcriptLine: string | null
  /** The Study card made from this bookmark, if any. */
  cardId: string | null
}

export interface MediaBookmarkAddInput {
  videoKey: string
  project: string
  videoTitle?: string
  sourceType?: 'local' | 'youtube'
  positionSec: number
  label?: string
  tag?: string | null
}

/** Partial update: fields left out keep their stored value. */
export interface MediaBookmarkUpdateInput {
  id: string
  label?: string
  tag?: string | null
  positionSec?: number
}

export interface MediaBookmarkCardsInput {
  videoKey: string
  /** The project the cards are filed under (the open media project). */
  project: string
  /** Transcript window around each bookmark, in seconds (default 45). */
  windowSec?: number
  /** Only these bookmarks (default: every bookmark on the video). */
  ids?: string[]
}

export interface MediaBookmarkCardsResult {
  /** Cards made by this call. */
  created: number
  /** Bookmarks that already had a card (left as they are). */
  existing: number
  cards: Array<{ bookmarkId: string; cardId: string; itemId: string; created: boolean }>
}

/* ---- Exam tutor (#364) ---- */

/** How sure the learner was before the reveal — Study's Low / Medium / High scale. */
export type TutorConfidence = 'low' | 'medium' | 'high'

export interface TutorQuizInput {
  videoKey: string
  project: string
  /** Playhead (or bookmark position) the quiz is about. */
  centerSec: number
  /** Half-width of the transcript window (default 45 s). */
  windowSec?: number
  /** Quiz a bookmark's moment instead of the playhead. */
  bookmarkId?: string
  /** 1–3 questions (default 2). */
  count?: number
}

/** An exam-objective tag, only ever from a cited objectives note in the project. */
export interface TutorObjectiveTag {
  label: string
  itemId: string
  title: string
}

/** One tutor question as the renderer sees it: no answer, hint or citation until the reveal. */
export interface TutorQuestion {
  id: string
  quizId: string
  text: string
  index: number
  total: number
  kind: 'generated' | 'cloze'
  objective: TutorObjectiveTag | null
}

export interface TutorQuiz {
  quizId: string
  questions: TutorQuestion[]
  centerSec: number
  windowSec: number
  windowStartSec: number
  windowEndSec: number
  bookmarkId: string | null
  /** Why the questions were made without a model (offline, rate limited, unusable reply). */
  notice?: string
  examDate: string | null
}

export interface TutorHintInput {
  questionId: string
  /** 1 = nudge, 2 = key term, 3 = where to rewatch. */
  level: number
}

export interface TutorHint {
  level: 1 | 2 | 3
  text: string
  /** Level 3 points at the moment to rewatch. */
  seekSec: number | null
  /** No more hints after this one — only "Just show me". */
  last: boolean
}

export interface TutorRevealInput {
  questionId: string
  attempt?: string
  /** "I don't know" — counts as an attempt. */
  dontKnow?: boolean
  /** "Just show me" — the explicit skip; graded Missed. */
  justShowMe?: boolean
  confidence: TutorConfidence
}

export interface TutorReveal {
  questionId: string
  grade: StudySelfGrade
  answer: string
  /** What the learner missed or got wrong (or a short "well done"). */
  feedback: string
  quote: string
  citations: Citation[]
  rewatchSec: number
  /** A correct or partly correct answer is followed by "Why is that? One sentence." */
  askWhy: boolean
  /** Missed, or confident but not right: offer a Confused bookmark / Study card. */
  offerPractice: boolean
  /** Exam-date reminder for the project, when one is set. */
  examNote: string | null
  notice?: string
}

export interface TutorWhyInput {
  questionId: string
  why: string
}

export interface TutorWhyResult {
  verdict: 'supported' | 'partly' | 'unsupported'
  note: string
  citations: Citation[]
}

export interface TutorPracticeInput {
  questionId: string
  /** For the Confused bookmark, like "Bookmark (B)". */
  videoTitle?: string
  sourceType?: 'local' | 'youtube'
  /** Also make a Study card from the Confused bookmark (no duplicates). */
  makeCard?: boolean
}

export interface TutorPracticeResult {
  bookmark: MediaBookmark
  bookmarkCreated: boolean
  cardId: string | null
  cardCreated: boolean
}

/** A tutor miss or confident-but-wrong answer, for review lists (#365). */
export interface TutorMiss {
  questionId: string
  videoKey: string
  project: string
  question: string
  rewatchSec: number
  grade: StudySelfGrade
  confidence: TutorConfidence | null
  confidentWrong: boolean
  createdAt: string
}

/* ---- Study guide / research notes (#365) ---- */

export type GuideMode = 'study' | 'research'

/** What a guide entry is. Study: summary, gap, term. Research: claim, evidence, quote, take, question, connection. */
export type GuideSection = 'summary' | 'gap' | 'term' | 'claim' | 'evidence' | 'quote' | 'take' | 'question' | 'connection'

export interface MediaChapter {
  startSec: number
  endSec: number
  title: string
}

export interface GuideCheckPoint {
  /** The learner's point (covered) or a question to rewatch for (gap) — never a written-out answer. */
  text: string
  sec: number
  itemId: string
}

export interface GuideUnsupported {
  /** Words from the learner's own text that the transcript doesn't support. */
  claim: string
  note: string
}

/** Result of checking a checkpoint summary against its transcript window. */
export interface GuideSummaryCheck {
  startSec: number
  endSec: number
  covered: GuideCheckPoint[]
  gaps: GuideCheckPoint[]
  unsupported: GuideUnsupported[]
  citations: Citation[]
  notice?: string
}

/** Result of checking a key term, claim or evidence against the transcript. */
export interface GuideTextCheck {
  verdict: 'supported' | 'partly' | 'unsupported' | 'not-found'
  note: string
  sec: number | null
  citations: Citation[]
}

export interface GuideEntry {
  id: string
  section: GuideSection
  startSec: number | null
  endSec: number | null
  term: string | null
  text: string
  /** Drafted by Vault on request; not the learner's text until rewritten or confirmed. */
  aiDraft: boolean
  confirmed: boolean
  check: GuideTextCheck | GuideSummaryCheck | null
  itemRef: string | null
  bookmarkId: string | null
  createdAt: string
}

/** A "Review these" line: a bookmark (any tag) or an Exam tutor miss. */
export interface GuideReviewItem {
  kind: 'bookmark' | 'tutor-miss'
  sec: number
  label: string
  tag: string | null
  confidentWrong: boolean
  refId: string
}

export interface MediaGuide {
  id: string
  videoKey: string
  mode: GuideMode
  project: string
  videoTitle: string
  sourceType: 'local' | 'youtube'
  itemId: string | null
  noteTitle: string
  checkpointMin: number
  checkpointsOff: boolean
  snoozedUntilSec: number | null
  lastCheckpointSec: number
  chapters: MediaChapter[]
  entries: GuideEntry[]
  review: GuideReviewItem[]
  /** True while any AI-drafted text is unconfirmed (the note is then `ai-draft`). */
  hasUnconfirmedDraft: boolean
  examDate: string | null
}

export interface GuideStartInput {
  videoKey: string
  project: string
  videoTitle?: string
  sourceType?: 'local' | 'youtube'
  mode: GuideMode
}

export interface GuideSettingsInput {
  guideId: string
  checkpointMin?: number
  checkpointsOff?: boolean
  /** Snooze checkpoints until this playhead second (null clears). */
  snoozedUntilSec?: number | null
  lastCheckpointSec?: number
}

export interface GuideSummaryCheckInput {
  guideId: string
  startSec: number
  endSec: number
  text: string
}

export interface GuideCheckpointSaveInput {
  guideId: string
  startSec: number
  endSec: number
  /** The learner's own summary (kept verbatim). Empty = skip the summary. */
  text: string
  /** The check result the learner saw, if any; only the chosen gaps are kept. */
  check?: GuideSummaryCheck | null
  gapIndexes?: number[]
}

export interface GuideDraftInput {
  guideId: string
  startSec: number
  endSec: number
}

export interface GuideConfirmInput {
  entryId: string
  /** The rewritten text (must differ from the draft) … */
  text?: string
  /** … or a one-line summary in the learner's own words. */
  ownLine?: string
}

export interface GuideAddInput {
  guideId: string
  section: Exclude<GuideSection, 'summary' | 'gap' | 'connection'>
  text: string
  /** Key terms only. */
  term?: string
  /** Where in the video (the playhead). */
  sec?: number
}

export interface GuideConnectInput {
  guideId: string
  itemId: string
}

export interface GuideRelatedNote {
  itemId: string
  title: string
  snippet: string
  project: string | null
}

export interface GuideCardsResult {
  created: number
  existing: number
  /** Suggested next review date (YYYY-MM-DD) from the project's exam date. */
  reviewDate: string
  reviewNote: string
}

/** The video moment a Study card was made from (#334), so the reveal can reopen it. */
export interface StudyMediaMoment {
  bookmarkId: string
  videoKey: string
  project: string
  positionSec: number
  label: string
  tag: string | null
  sourceType: 'local' | 'youtube'
}

export interface MediaFindExistingInput {
  mediaPath?: string
  url?: string
}

export interface MediaExistingProject {
  project: string
  noteCount: number
}

export interface MediaPickLocalResult {
  canceled: boolean
  mediaPath?: string
  captionsPath?: string
  companionCaptionsFound?: boolean
}

export interface MediaNotesNearInput {
  project: string
  centerSec: number
  windowSec?: number
}

/* ---- Media personas ---- */

export interface MediaApplyPersonaInput {
  /** Persona name ("Desk cohost"), id ("desk-cohost"), or custom Easy Add voice-pack name */
  persona: string
  project: string
  displayTitle?: string
}

export interface MediaApplyPersonaResult {
  promptId: string
  profileId: string
  personaName: string
  profileName: string
}

export interface MediaEnsurePersonasResult {
  promptIds: string[]
  names: string[]
  created: string[]
  updated: string[]
}

export interface MediaCreatePersonaInput {
  name: string
  speakingStyle: string
  description?: string | null
}

export interface MediaCreatePersonaResult {
  promptId: string
  name: string
}

export interface MediaVoicePackInfo {
  name: string
  promptId: string
  description: string
  builtin: boolean
  speakingStyle?: string
}

export interface BridgeAskInput {
  text: string
  project?: string
  promptId?: string
}

export interface BridgeAskResult {
  answer: string
  citations: Citation[]
  /** Which provider wrote the answer, so bridge clients can flag cloud answers (#45). */
  provider?: AnswerProvider
}

/* ---- Update notice (#42) ---- */

export interface UpdateSettings {
  /** Ask GitHub for the latest release once per launch. */
  checkOnLaunch: boolean
  /** Running as a snap: the Snap Store updates Vault, so there is nothing to check. */
  snap?: boolean
}

export type UpdateCheckResult =
  | {
      ok: true
      current: string
      updateAvailable: boolean
      /** Latest released version; absent when the check was skipped. */
      latest?: string
      /** Release page for `latest`. */
      url?: string
      /** Why no request was made. */
      skipped?: 'disabled' | 'development' | 'snap'
    }
  | { ok: false; current: string; error: string }

/* ---- MCP connections (in-app MCP client) ---- */

export type McpServerStatus = 'disconnected' | 'connected' | 'needs_auth' | 'authorizing' | 'error'

export interface McpServerSummary {
  id: string
  name: string
  url: string
  status: McpServerStatus
  toolCount?: number
  error?: string
  /** Identity from token response when available */
  workspaceId?: string
  userId?: string
  emailDomain?: string
  preset?: McpPresetId | null
  /** The user allowed Ask and Chat to search this server's docs (#463). Off by default. */
  docsSearch?: boolean
  /** The last Check of this server since Vault started (#475). */
  lastCheck?: McpCheckResult
}

/**
 * Built-in MCP server presets. Context7, Red Hat Documentation (#463) and AWS Knowledge (#475)
 * are documentation servers.
 */
export type McpPresetId = 'notion' | 'context7' | 'redhat-docs' | 'aws-knowledge'

/** Result of a server health check (#475). */
export interface McpCheckResult {
  ok: boolean
  /** How long the check took, in milliseconds. */
  ms: number
  /** ISO time the check finished. */
  checkedAt: string
  toolCount?: number
  /** The server wants a browser sign-in; the check never starts one. */
  needsAuth?: boolean
  error?: string
}

export interface McpToolSummary {
  name: string
  description?: string
  /** The server marked the tool read-only (`annotations.readOnlyHint`). */
  readOnly?: boolean
  /** Argument names from the tool's input schema. */
  inputs?: string[]
}

export interface McpAddServerInput {
  name: string
  url: string
}

export interface McpConnectResult {
  server: McpServerSummary
  tools: McpToolSummary[]
}

export interface McpCallToolInput {
  id: string
  name: string
  args?: Record<string, unknown>
}

export interface McpCallToolResult {
  content: unknown
  isError?: boolean
}

/* ---- Hands-on labs (#464) ---- */

/** One solution step. `sourceId` null means the notes don't cover it ("Not in your notes"). */
export interface LabStep {
  text: string
  sourceId: string | null
  sourceTitle?: string
  /** The version a saved documentation page was for (its "From: … · version X" line), if any. */
  noteVersion?: string | null
}

/** A command the learner runs, and text its output should contain (one line per expected piece). */
export interface LabCheck {
  command: string
  expect: string
}

export type LabTaskStatus = 'todo' | 'done' | 'missed'

export interface LabTask {
  title: string
  hint: string
  steps: LabStep[]
  check: LabCheck | null
  status: LabTaskStatus
  /** The last output the learner pasted for the check. */
  lastOutput?: string
}

export interface Lab {
  id: string
  /** The `lab` note that holds the readable lab. */
  itemId: string
  project: string | null
  topic: string
  scenario: string
  minutes: number
  /** The exam product and version when the lab was made, for doc searches. */
  examProduct?: string | null
  examVersion?: string | null
  tasks: LabTask[]
  createdAt: string
}

export interface LabSummary {
  id: string
  itemId: string
  title: string
  topic: string
  project: string | null
  createdAt: string
  done: number
  total: number
}

export interface LabGenerateInput {
  project: string
  /** Optional topic, e.g. "Services and networking". Empty means the whole project. */
  topic?: string
}

export interface LabGenerateResult {
  lab: Lab | null
  /** No notes to build a lab from. */
  notFound?: boolean
  /** No model answered. */
  offline?: boolean
  notice?: string
}

export interface LabCheckInput {
  labId: string
  taskIndex: number
  /** What the learner's check command printed. */
  output: string
}

export interface LabCheckResult {
  pass: boolean
  /** Plain-language result. */
  say: string
  /** Expected pieces the output didn't contain. */
  missing: string[]
  lab: Lab
}

/** One exam objective and what covers it (#464). */
export interface ObjectiveCoverage {
  objective: string
  labs: Array<{ id: string; title: string }>
  /** Notes in the project that match the objective (labs and practice tests left out). */
  notes: Array<{ id: string; title: string }>
}

/** Labs and saved doc pages made for a version other than the exam's current one (#464). */
export interface VersionLeftovers {
  examVersion: string | null
  labs: Array<{ id: string; title: string; version: string | null }>
  notes: Array<{ id: string; title: string; version: string }>
}

/** A lab Vault suggests practising next, and why (#469). Ranked by fixed rules, no model. */
export interface LabSuggestion {
  /** objective: an exam objective with no lab; docs: an objective with no notes yet;
   *  retry: a lab with tasks the learner couldn't do; weak-note: a Shaky or not-studied note no lab covers. */
  kind: 'objective' | 'docs' | 'retry' | 'weak-note'
  title: string
  /** One plain sentence: the facts behind the suggestion. */
  reason: string
  /** For objective and weak-note: the topic to make a lab for. */
  topic?: string
  /** For retry: the lab to open again. */
  labId?: string
  /** For docs: what to search the docs for. */
  query?: string
  score: number
}

export interface LabSuggestions {
  suggestions: LabSuggestion[]
  /** When there's nothing to suggest: what to add first. */
  notice?: string
}

/* ---- Documentation search over MCP (#463) ---- */

export interface DocsSearchInput {
  /** The MCP server to search; it must have doc search turned on. */
  serverId: string
  /** What to look up. */
  query: string
  /** The product to search, e.g. "kubernetes". Context7 needs it to pick a library. */
  product?: string
  /** A product version, e.g. "v1.33". Sent only to servers that accept one. */
  version?: string
}

export interface DocsSearchResult {
  title: string
  /** Where the text came from, when the server says. */
  url?: string
  /** The documentation text, as the server returned it. */
  text: string
  /** The version the server was asked for, when it accepted one; undefined means "version unknown". */
  version?: string
  /** What was searched, e.g. the Context7 library id "/kubernetes/website". */
  source?: string
}

export interface DocsSearchResponse {
  serverId: string
  serverName: string
  results: DocsSearchResult[]
  /** True when a version was asked for and the server accepted it. */
  versioned: boolean
  /** Plain-language notes, e.g. "This server can't search by version". */
  notes: string[]
}

export interface DocsSaveInput {
  serverId: string
  result: DocsSearchResult
  project?: string | null
}

/* ---- Test to notes (#166) ---- */

/** One parsed practice-test item: the question, what the learner answered, and if it was right. */
export interface TestToNotesItem {
  question: string
  /** What the learner answered ('' when none is recorded); a letter when the test had options. */
  answer: string
  correct: boolean
  /** The test's correct answer, when the results show it (#265). */
  correctAnswer?: string
  /** The test's explanation, when the results show it. */
  explanation?: string
  /** Multiple-choice options as shown, e.g. ["A. chkdsk", "B. sfc /scannow"]. */
  options?: string[]
  /** True when only a number was found ("Q12: B (correct: D)"): the question text has to be typed in. */
  needsText?: boolean
}

export interface TestToNotesAnalyzeInput {
  items: TestToNotesItem[]
  filters?: ItemFilters
  limit?: number
}

export interface TestToNotesParseInput {
  /** Raw pasted practice-test results, in any format. */
  text: string
}

/** The result of AI-parsing pasted test results (heuristic fallback when offline). */
export interface TestToNotesParseResult {
  items: TestToNotesItem[]
  /** True when the AI path failed and the heuristic parser was used instead. */
  offline?: boolean
  /** True when the AI path failed with a rate limit (429). */
  rateLimited?: boolean
  /** Parsed "try again in X" wait, in milliseconds, when rate limited. */
  retryAfterMs?: number
  error?: string
}

/** A grounded corrective note for one wrong answer, ready for the user to review and save. */
export interface TestToNotesSuggestion {
  question: string
  yourAnswer: string
  title: string
  body: string
  citations: Citation[]
  /** True when the corrective note has substance but cites nothing (#235). */
  uncited?: boolean
  /** True when no model could be reached (body is friendly fallback copy). */
  offline?: boolean
  /** True when the model call failed with a rate limit (429). */
  rateLimited?: boolean
  /** Parsed "try again in X" wait, in milliseconds, when rate limited. */
  retryAfterMs?: number
  error?: string
}

/* ---- Practice tests inside Study (#265) ---- */

export interface PracticeTestImportInput {
  /** The Study project the test belongs to ('' / null = no project). */
  project?: string | null
  /** The test's name, e.g. "Core 2 practice exam #3". */
  name: string
  /** YYYY-MM-DD; defaults to today. */
  date?: string | null
  items: TestToNotesItem[]
  /** "Also add the ones I got right" (lower-priority cards). */
  includeCorrect?: boolean
  /** Question text typed in for items that had only a number, by item index. */
  questionTexts?: Record<number, string>
}

export interface PracticeTestSkipped {
  index: number
  question: string
  reason: string
}

export interface PracticeTestImportResult {
  /** The practice-test page that holds the test (kind `practice-test`). */
  testItemId: string
  name: string
  date: string
  /** New cards created by this import. */
  added: number
  /** Cards that already existed from an earlier import of the same test. */
  alreadyAdded: number
  /** Item indexes that still need question text. */
  needText: number[]
  skipped: PracticeTestSkipped[]
  /** Cards linked to an existing note in the project. */
  linked: number
  /** Corrective AI drafts created for questions no note covers. */
  drafts: number
  /** Per-item outcome, by item index: the card id when one exists. */
  cardIds: Record<number, string>
}

export interface PracticeTestFile {
  canceled?: boolean
  name?: string
  text?: string
  truncated?: boolean
  error?: string
}

/* ---- Spaced review scheduling (#216) ---- */

/** How well the learner recalled an item. SM-2-style four-button scale. */
export type ReviewGrade = 'again' | 'hard' | 'good' | 'easy'

/** The mutable scheduling state for one card. */
export interface ReviewState {
  intervalDays: number
  ease: number
  reps: number
  lapses: number
}

/* ---- Study cards (#259 card model, docs/adr/0004-study-cards.md) ---- */

/** Where a card came from. Practice-test (#265) and reverse (#273) arrive in Phase 2. */
export type StudyCardOrigin = 'note' | 'practice-test' | 'reverse'

/** `pending` cards (e.g. linked to an unconfirmed draft) are not scheduled yet. */
export type StudyCardStatus = 'active' | 'pending' | 'suspended' | 'retired'

/** One study card: the unit that is reviewed and scheduled. */
export interface StudyCard {
  id: string
  /** The note the card belongs to; its project is the card's project. */
  itemId: string
  /** null = the whole note; otherwise the `note_chunks` index. */
  chunkIndex: number | null
  /** Fingerprint of the chunk (or whole note) text the card was made from. */
  chunkHash: string | null
  /** Fingerprint of the note body when the card was made. */
  noteHash: string | null
  origin: StudyCardOrigin
  /** Generated or imported question; null until #263 generates one. */
  question: string | null
  answer: string | null
  /** Exact supporting quote from the note. */
  quote: string | null
  /** Practice-test cards: the source test's name and date (#265). */
  sourceTest: string | null
  sourceTestDate: string | null
  /** Unique idempotency key, e.g. `note:itm_…#2`. */
  sourceKey: string
  /** Higher = more important; lower-priority cards come later in a session. */
  priority: number
  status: StudyCardStatus
  createdAt: string
  updatedAt: string
}

/** A card that is due for review: the note's fields plus the card and its schedule. */
export interface ReviewQueueItem extends Item {
  card_id: string
  /** null = whole-note card. */
  chunk_index: number | null
  /** How many chunks the note has (for "part 2 of 5"). */
  chunk_count: number
  /** The text revealed for this card: the chunk, or the whole note body. */
  card_text: string
  origin: StudyCardOrigin
  question: string | null
  answer: string | null
  quote: string | null
  due_at: string
  interval_days: number
  ease: number
  reps: number
  lapses: number
  last_grade: ReviewGrade | null
  last_reviewed_at: string | null
}

/** One stored card schedule row, without the note body. */
export interface ReviewScheduleRow extends ReviewState {
  cardId: string
  itemId: string
  chunkIndex: number | null
  dueAt: string
  lastGrade: ReviewGrade | null
  lastReviewedAt: string | null
}

export interface ReviewRateInput {
  /** The card being graded. */
  cardId?: string
  /** Legacy: grade the note's first card when no cardId is given. */
  itemId?: string
  /**
   * The UI sends the three-level scale (#264): Missed / Partly / Got it as
   * `again` / `hard` / `good` (or `missed` / `partial` / `got`). `easy` is
   * still accepted from older callers.
   */
  grade: ReviewGrade | StudySelfGrade
}

export interface ReviewEnqueueInput {
  itemId: string
  /** Make two-way cards when the note is a list (#273). Default true. */
  pairs?: boolean
}

/** What "Study this project" did (#262). */
export interface StudyEnrollResult {
  project: string
  /** Notes enrolled by this call. */
  notes: number
  /** Cards created by this call. */
  cards: number
  /** Notes that already had cards (left untouched). */
  alreadyScheduled: number
  /** Notes left out, each with a reason. */
  skipped: Array<{ itemId: string; title: string; reason: string }>
  /** List-like notes that got two-way list cards (#273). */
  pairNotes: number
  /** Two-way list cards created (included in `cards`). */
  pairCards: number
}

/** Options for enrolling notes (#273). */
export interface StudyEnrollOptions {
  /** Make two-way cards for list-like notes (acronyms, ports, terms). Default true. */
  pairs?: boolean
}

/** The last study session's grades (#262). A session is a run of reviews with gaps under 30 minutes. */
export interface StudySessionSummary {
  reviewed: number
  got: number
  partial: number
  missed: number
  /** Share recalled: got / reviewed (0–1). */
  score: number
  startedAt: string
  endedAt: string
}

/** Study home numbers for one project, or every project when `project` is null (#262). */
export interface StudyStats {
  project: string | null
  examDate: string | null
  /** Cards in today's session queue: due reviews plus today's new cards within budget (#264). */
  due: number
  /** Active cards on live notes. */
  totalCards: number
  /** Cards never reviewed yet. */
  newCards: number
  /** Live (not trashed or archived) notes. */
  liveNotes: number
  /** Live notes with at least one card. */
  enrolledNotes: number
  lastSession: StudySessionSummary | null
  /** New cards a day for this scope (#264): remaining ÷ (days left − 2), at most 25. */
  newPerDay: number
  /** New cards still allowed today. */
  newLeftToday: number
  /** New cards the daily maximum can't reach before the exam (0 = all reachable). */
  unreachable: number
  /** "Answers you keep picking" (#324): wrong options picked more than once. */
  repeatedPicks?: RepeatedPick[]
}

/* ---- Exam readiness (#420) ---- */

/** Strong / Shaky / Not studied, from existing review and confidence data. */
export type ReadinessGroup = 'strong' | 'shaky' | 'unstudied'

export interface ReadinessNote {
  itemId: string
  title: string
  group: ReadinessGroup
  /** Why the note is in this group: facts only, never a verdict. */
  reasons: string[]
  cards: number
  lastGrade: ReviewGrade | null
  lapses: number
  openConfidentMisses: number
  dueBeforeExam: number
  lastReviewedAt: string | null
}

export interface ReadinessWeekCounts {
  got: number
  partial: number
  missed: number
}

/** Review grades in the last 7 days vs the 7 days before that. */
export interface ReadinessTrend {
  thisWeek: ReadinessWeekCounts
  lastWeek: ReadinessWeekCounts
}

export interface ProjectReadiness {
  project: string
  examDate: string | null
  /** Whole local calendar days until the exam; negative once it has passed. */
  daysToExam: number | null
  /** Cards in the project due at or before the exam (or now, when there is no date). */
  dueBeforeExam: number
  strong: ReadinessNote[]
  shaky: ReadinessNote[]
  unstudied: ReadinessNote[]
  /** null when both weeks are empty. */
  trend: ReadinessTrend | null
  /** Shaky notes first, then not-studied: the Work on weak spots queue. */
  weakItemIds: string[]
}

export interface PrepareWeakSpotsResult {
  itemIds: string[]
  /** Notes that had no cards and were enrolled now. */
  enrolled: number
}

/** What enrolling a note produced. */
export interface ReviewEnqueueResult {
  /** Cards created now (0 when the note was already enrolled). */
  created: number
  /** Cards the note has in total after the call. */
  cards: number
  alreadyEnrolled: boolean
  /** Two-way list cards among `created` (#273). */
  pairCards?: number
}

export interface ReviewListInput {
  before?: string
  limit?: number
  /** Optional project filter (exact match). */
  project?: string
}

/* ---- Study mode: recall before reveal (#215) ---- */

/** The learner's own verdict after the answer is revealed. */
export type StudySelfGrade = 'missed' | 'partial' | 'got'

/** What the panel sends when the learner saves an attempt. */
export interface StudyAttemptInput {
  question: string
  /** What the learner recalled before the answer was revealed. */
  attempt?: string
  /** Self-reported confidence, 0–100 (clamped). */
  confidence?: number
  selfGrade: StudySelfGrade
  /** Optional one-line "explain it in your own words". */
  selfExplanation?: string | null
  /** Ids of the cited notes shown as feedback. */
  citedIds?: string[]
  /** The grounded answer text (or fallback copy when offline). */
  answer?: string | null
  /** Session loop (#263): the card, its note, the session and the SM-2 grade. */
  cardId?: string | null
  itemId?: string | null
  sessionId?: string | null
  grade?: ReviewGrade | null
}

/** One persisted recall attempt plus the feedback it was graded against. */
export interface StudyAttempt {
  id: string
  question: string
  attempt: string
  confidence: number
  self_grade: StudySelfGrade
  self_explanation: string | null
  /** Comma-joined cited note ids. */
  cited_ids: string
  answer: string | null
  created_at: string
}

/**
 * Calibration over a set of attempts: how well confidence tracked accuracy.
 * `bias` = mean confidence − mean accuracy; `brier` is the mean squared error
 * of the confidence (0..1) against the grade score (0..1).
 */
export interface StudyCalibration {
  count: number
  meanConfidence: number
  meanScore: number
  bias: number
  brier: number
}

/* ---- Study mode: generated sample questions ---- */

export interface StudyQuestionsInput {
  /** Optional project to draw questions from. */
  project?: string
  /** How many questions to generate (clamped 1..10). */
  count?: number
}

export interface StudyQuestionsResult {
  questions: string[]
}

/* ---- Study session loop (#263) ---- */

/**
 * How a card's prompt was made: `generated` by the model from the card's
 * section, a `cloze` (fill the gap) or `explain` prompt when no model is
 * available or the generated card failed a drop rule, the practice test's
 * own question (`test`, #265), or a list pair (`pair`, #273).
 */
export type StudyQuestionKind = 'generated' | 'cloze' | 'explain' | 'test' | 'pair'

/** One card's prompt and its stored answer key, ready for a session. */
export interface StudyCardQuestion {
  cardId: string
  itemId: string
  /** The note's title (shown with the citation, never as the prompt). */
  title: string
  project: string | null
  origin: StudyCardOrigin
  kind: StudyQuestionKind
  question: string
  /** The stored short answer; null for an `explain` prompt (the section is the answer). */
  answer: string | null
  /** An exact quote from the note that supports the answer. */
  quote: string | null
  /** The section the card covers (revealed as feedback). */
  sectionText: string
  /** null = the whole note. */
  chunkIndex: number | null
  chunkCount: number
  /** The note the answer is grounded in (validated: only the card's own note). */
  citations: Citation[]
  /** Why Vault fell back from a generated question, in plain words (never provider content). */
  notice?: string
  /** The model found nothing study-worthy (a contents page, say): the card is suspended; skip it. */
  skipped?: boolean
  /** True when no model could be reached. */
  offline?: boolean
  rateLimited?: boolean
  /** The model that wrote a `generated` question. */
  model?: string | null
  /** Practice-test cards (#265): the test's explanation, shown on reveal. */
  explanation?: string | null
  /** Practice-test cards: where the question came from. */
  sourceTest?: { itemId: string; name: string; date: string | null } | null
  /**
   * Practice-test cards: the learner's note that covers the question. Shown on
   * reveal only once it is confirmed (an AI draft waits for the own-words edit).
   */
  linkedNote?: { id: string; title: string; confirmed: boolean } | null
  /** Diagram / graph items: recall or sketch, then open the test to check. */
  openSource?: boolean
  /** Cards made from a Media chat bookmark (#334): the moment to reopen on reveal. */
  mediaMoment?: StudyMediaMoment | null
  /**
   * Multiple-choice practice-test cards (#324): `mc` = asked with its options,
   * `recall` = promoted to free recall (options hidden). Absent for every
   * other card.
   */
  mode?: 'mc' | 'recall'
  /** The options in the order to show them (shuffled on each review); only when `mode` is `mc`. */
  options?: McOption[]
  /** The correct option's key; only when `mode` is `mc`. */
  answerKey?: string
  /** One line from the cited source on why each wrong option is wrong, by key, when one exists. */
  whyWrong?: Record<string, string>
  /** The last wrong pick on this card; `latest` = it was the last multiple-choice attempt. */
  lastPick?: { key: string; text: string; latest: boolean } | null
  /** Correct multiple-choice answers in a row (2 = asked as free recall next). */
  streak?: number
}

/** One multiple-choice option (#324): the test's own label and its text. */
export interface McOption {
  key: string
  text: string
}

/** A wrong answer picked more than once on the same card (#324). */
export interface RepeatedPick {
  cardId: string
  /** The practice test the card came from. */
  itemId: string
  question: string
  picked: string
  answer: string
  times: number
}

export interface StudySessionStartInput {
  /** '' / undefined = every project. */
  project?: string
  /** Most cards in one session (default 20). */
  limit?: number
  /**
   * Focus the session on these notes (Work on weak spots, #420). Includes
   * cards that are not due yet, in the given note order.
   */
  itemIds?: string[]
  /**
   * Enroll unstudied notes and start a session on the shaky and not-studied
   * notes of `project` (Work on weak spots).
   */
  weakSpots?: boolean
  /** When `weakSpots` is set, make two-way list cards for newly enrolled notes. */
  pairs?: boolean
}

export interface StudySessionStart {
  sessionId: string
  /** The session queue: missed first, then Partly, then due, then today's new cards (#264). */
  cards: ReviewQueueItem[]
  /** Notes included when this was a weak-spots session. */
  itemIds?: string[]
  /** Notes enrolled to start a weak-spots session. */
  enrolled?: number
}

export interface StudyAnswerInput {
  sessionId: string
  cardId: string
  /** The prompt the learner saw. */
  question: string
  /** What the learner typed before the answer was revealed. */
  attempt?: string
  dontKnow?: boolean
  /** Confidence before reveal, 0–100. */
  confidence?: number
  /** Missed / Partly / Got it (either scale). */
  grade: ReviewGrade | StudySelfGrade
  /** The answer key shown on reveal. */
  answer?: string | null
  /** How a multiple-choice card was asked (#324). */
  mode?: 'mc' | 'recall'
  /** The option key picked, when it was asked as multiple choice. A wrong pick is graded Missed. */
  chosenOption?: string
}

export interface StudyAnswerResult {
  state: ReviewState
  /** When the card is due again. */
  dueAt: string
  /** The grade that was applied (a wrong multiple-choice pick is always Missed). */
  grade?: ReviewGrade
  /** Multiple choice: whether the pick was right. */
  correct?: boolean
  /** Multiple choice: correct answers in a row after this one. */
  streak?: number
}

/** One card in the session summary. */
export interface StudySessionCardResult {
  cardId: string
  itemId: string
  title: string
  question: string
  confidence: number
  grade: StudySelfGrade
}

/** End-of-session summary (#263). Grades count each card's first try. */
export interface StudySessionReport {
  sessionId: string
  /** Distinct cards answered. */
  cards: number
  got: number
  partial: number
  missed: number
  /** Cards that came back after a miss and were answered again. */
  retried: number
  /** Share of first tries graded Got it (Partly counts half), 0–1. */
  accuracy: number
  calibration: StudyCalibration
  /** Confident (≥ 70) first tries graded Missed or Partly: the illusions of knowing. */
  confidentMisses: StudySessionCardResult[]
  /** Notes behind the cards that weren't Got it on the first try. */
  revisit: Array<{ itemId: string; title: string }>
  /** The next card due after now in this scope, if any. */
  nextDueAt: string | null
  /** Cards due by the end of tomorrow in this scope. */
  dueByTomorrow: number
  /** "Answers you keep picking" among this session's cards (#324). */
  repeatedPicks?: RepeatedPick[]
}

/* ---- Voice study (#413) ---- */

/**
 * Where spoken replies come from: the speech provider (Ollama `phonon`, …, then
 * Piper when it's downloaded), a local Piper voice only (#415), or the OS voices
 * (Web Speech API).
 */
export type VoiceOutputEngine = 'provider' | 'piper' | 'system'

export interface VoiceSettings {
  /** Show the Talk controls in Study and Ask. Off by default. */
  enabled: boolean
  /** Read questions, hints and answers aloud (the text always stays on screen). */
  spokenReplies: boolean
  /** Provider whose OpenAI-compatible audio routes are used (default `ollama`); for listening, and for speaking unless `speechProviderId` is set. */
  providerId: string
  /** Provider for spoken replies (#455); '' or absent = the same as `providerId`. */
  speechProviderId?: string
  /** Speech-to-text model for `/v1/audio/transcriptions`. */
  sttModel: string
  /** Text-to-speech model for `/v1/audio/speech`. */
  ttsModel: string
  output: VoiceOutputEngine
  /** Provider voice name, or the system voice's name when `output` is `system`. Empty = default voice. */
  voice: string
  /**
   * Piper voice id (#415), e.g. `en_US-ljspeech-medium`; '' until one is
   * downloaded. Used when `output` is `piper`, and after the provider's voice
   * when `output` is `provider`.
   */
  piperVoice?: string
}

/** One Piper voice Vault offers (#415). */
export interface PiperVoiceInfo {
  id: string
  label: string
  language: string
  quality: 'medium' | 'high'
  sizeBytes: number
  /** The voice's dataset license, in plain words. */
  license: string
  licenseUrl: string
  installed: boolean
}

/** The optional local Piper voice (#415). */
export interface PiperStatus {
  /** Piper has a build for this computer (Linux x64/arm64, Windows x64). */
  supported: boolean
  /** Why it isn't offered here. */
  note?: string
  engineInstalled: boolean
  /** Download size of the Piper program for this computer. */
  engineBytes: number
  engineLicense: string
  /** The chosen voice id ('' = none). */
  voice: string
  voices: PiperVoiceInfo[]
  /** Piper and the chosen voice are downloaded. */
  ready: boolean
}

export interface VoiceProviderOption {
  id: string
  label: string
  local: boolean
  /** Ollama uses its own speech models (`lfm3-audio`, `phonon`); others need theirs chosen (#453). */
  ollama?: boolean
}

export interface VoiceStatus {
  providerId: string
  providerLabel: string
  /** False for a cloud provider: audio would leave this computer. */
  local: boolean
  /** The provider is Ollama, so missing models can be downloaded from Settings. */
  ollama: boolean
  /** The provider answered. */
  reachable: boolean
  canTranscribe: boolean
  canSpeak: boolean
  sttModel: string
  ttsModel: string
  /** Voices the speech model offers (Ollama `/api/show`); empty when unknown. */
  voices: string[]
  /** Plain-language notes, e.g. how to get the speech-to-text model. */
  sttHint?: string
  ttsHint?: string
  /** Running as a snap (the microphone needs the audio-record plug). */
  snap: boolean
  providers: VoiceProviderOption[]
  /** Models a non-Ollama provider lists for this key (#453); absent when it lists none. For listening. */
  models?: string[]
  /**
   * The provider for spoken replies (#455). The fields above without `speech`
   * describe the listening provider; `canSpeak`, `ttsHint` and `voices` describe
   * this one. Equal to the listening provider unless the user picked another.
   */
  speechProviderId?: string
  speechProviderLabel?: string
  speechLocal?: boolean
  speechOllama?: boolean
  speechReachable?: boolean
  /** Models the speaking provider lists (#455); absent when it lists none. */
  speechModels?: string[]
  /** Likely speech models among `models`, for when the chosen ones aren't offered (#453). */
  suggested?: { sttModel?: string; ttsModel?: string }
  /** The optional local Piper voice (#415). */
  piper?: PiperStatus
}

export type VoiceTranscribeResult = { ok: true; text: string } | { ok: false; error: string }

export type VoiceSpeakResult = { ok: true; audio: Uint8Array; mime: 'audio/wav' } | { ok: false; error: string }

export interface VoicePullProgress {
  model: string
  status: string
  completed?: number
  total?: number
  done?: boolean
  error?: string
}

export interface VoiceMicAccess {
  granted: boolean
  snap: boolean
}

/* ---- Teach mode (#418) ---- */

export interface TeachConcept {
  id: string
  title: string
  /** Plain-language explanation from the note (citation markers allowed). */
  explain: string
  /** An example taken from the note, or null when the note has none. */
  example: string | null
  /** A quick check question. */
  check: string
  /** The short answer the check expects (from the note). */
  answer: string
  /** Exact words from the note that support the concept. */
  quote: string | null
  /** The note the concept comes from. */
  sourceId: string
  sourceTitle: string
}

export interface TeachPlanInput {
  itemIds?: string[]
  project?: string
}

export interface TeachPlan {
  concepts: TeachConcept[]
  /** The notes the plan was built from. */
  citations: Citation[]
  /** Plain-language note, e.g. that no model answered and the steps come straight from the note. */
  notice?: string
  offline?: boolean
  /** No notes to teach from ("I couldn't find that in your notes"). */
  notFound?: boolean
}

export interface TeachCheckInput {
  concept: TeachConcept
  /** The check question being answered (the concept's, or a follow-up). */
  question: string
  attempt: string
  /** Hints already given for this question. */
  hintsGiven: number
  /** Ask a "why" question after a right answer. */
  askWhy?: boolean
}

export type TeachVerdict = 'right' | 'partial' | 'wrong'

export interface TeachFeedback {
  verdict: TeachVerdict
  /** What Vault says next. */
  say: string
  /** A hint was given instead of the answer: the learner should try the same question again. */
  retry: boolean
  /** The learner needed the re-explanation: the concept counts as missed. */
  missed: boolean
  /** The next check question, when Vault asks a follow-up (or a "why"). */
  followUp?: string
  citations: Citation[]
  offline?: boolean
}

/** "Explain it back" (#416): the learner explains a note in their own words. */
export interface ExplainBackInput {
  /** The note the learner is explaining. */
  itemId: string
  attempt: string
  /** Optional focus within the note, e.g. the Study card's question. */
  focus?: string
}

export interface ExplainBackFeedback {
  /** Points from the note the learner covered (plain text, no citation ids). */
  covered: string[]
  /** Points from the note the learner left out. */
  missing: string[]
  /** What the learner said that the note contradicts, with what the note says. */
  wrong: string[]
  /** What Vault says (and reads aloud). */
  say: string
  /** The note the feedback is grounded in. */
  citations: Citation[]
  /** Plain-language note, e.g. that no model answered so only coverage was checked. */
  notice?: string
  offline?: boolean
  /** The note is gone or empty ("I couldn't find that in your notes"). */
  notFound?: boolean
  /** Nothing to grade: the learner should try again. */
  retry?: boolean
}

export interface TeachMissedResult {
  /** Notes that got Study cards for the first time. */
  enrolled: number
  /** Notes whose existing cards were made due now. */
  madeDue: number
  /** Cards now due. */
  cards: number
}
