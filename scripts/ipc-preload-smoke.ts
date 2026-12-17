/**
 * Offline smoke tests for Electron main process (IPC handlers) and preload surface.
 * Stubs Electron modules via Module._load so no native Electron is needed.
 * Runs under Electron-as-Node.
 *
 *   npm run test:ipc-preload
 */

// --- Module._load hook to mock Electron MUST BE FIRST ---
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Module = require('module') as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown
}
const origLoad = Module._load

// Mutable state for mocks
const ipcHandlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
const appListeners: Record<string, (() => void)[]> = {}
let userDataDir = ''

// We need fs, os, path for the mocks
const fs = require('fs')
const os = require('os')
const path = require('path')

userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-ipc-'))

// Single-instance lock state for the mocked app (#42).
let holdsInstanceLock = true
let quitCalls = 0

const mockApp = {
  whenReady: async () => {},
  getPath: (name: string) => {
    if (name === 'userData') return userDataDir
    if (name === 'downloads') return fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-downloads-'))
    if (name === 'home') return os.homedir()
    return fs.mkdtempSync(path.join(os.tmpdir(), `lkv-${name}-`))
  },
  setPath: (_name: string, p: string) => { userDataDir = p },
  isPackaged: false,
  isReady: () => true,
  getVersion: () => '9.9.9',
  requestSingleInstanceLock: () => holdsInstanceLock,
  quit: () => { quitCalls++ },
  on: (event: string, listener: () => void) => {
    ;(appListeners[event] ||= []).push(listener)
  },
  onBeforeQuit: (listener: () => void) => {
    ;(appListeners['before-quit'] ||= []).push(listener)
  },
}

// Records what a second launch does to the existing window (#42).
const windowCalls: string[] = []
let windowMinimized = false
let windowsCreated = 0
let closeWindow: (() => void) | null = null

function MockBrowserWindow(opts?: Record<string, unknown>) {
  windowsCreated++
  const instance = {
    isDestroyed: () => false,
    isMinimized: () => windowMinimized,
    restore: () => { windowCalls.push('restore'); windowMinimized = false },
    show: () => { windowCalls.push('show') },
    focus: () => { windowCalls.push('focus') },
    webContents: {
      setWindowOpenHandler: (h: (d: { url: string }) => { action: 'deny' }) => {},
      on: (event: string, listener: (e: unknown, url: string) => void) => {},
      loadURL: (url: string) => {},
      loadFile: (file: string) => {},
      executeJavaScript: async () => 1,
      openDevTools: (opts?: unknown) => {},
      /** Captures jobs:progress forwarding (#298). */
      send: (channel: string, payload?: unknown) => {
        webContentsSent.push({ channel, payload })
      },
    },
    on: (event: string, listener: () => void) => {
      if (event === 'closed') closeWindow = listener
    },
    loadURL: (url: string) => {},
    loadFile: (file: string) => {},
    openDevTools: (opts?: unknown) => {},
  }
  return instance
}
MockBrowserWindow.getAllWindows = () => []
const mockBrowserWindow = MockBrowserWindow
/** Everything the (single) window's webContents sent — jobs:progress lands here (#298). */
const webContentsSent: Array<{ channel: string; payload: unknown }> = []

// Mutable dialog results so tests can exercise the post-dialog (bless/install/export) paths.
const dialogState = {
  open: { canceled: true as boolean, filePaths: [] as string[] },
  save: { canceled: true as boolean, filePath: undefined as string | undefined },
}

const mockDialog = {
  showMessageBox: async (opts: unknown) => ({ response: 0 }),
  showOpenDialog: async (opts: unknown) => ({ ...dialogState.open }),
  showSaveDialog: async (opts: unknown) => ({ ...dialogState.save }),
}

const ipcRendererSent: Array<{ channel: string; listener: (...args: unknown[]) => void }> = []
/** macOS microphone prompt (#413): answers per test. */
let micAnswer: boolean | 'throw' = true
const mockSystemPreferences = {
  askForMediaAccess: async (_kind: string) => {
    if (micAnswer === 'throw') throw new Error('no prompt')
    return micAnswer
  },
}

const ipcRendererMock = {
  invoke: async (channel: string, ...args: unknown[]) => {
    const handler = ipcHandlers.get(channel)
    if (!handler) return { error: `No handler for ${channel}` }
    return handler({} as Electron.IpcMainInvokeEvent, ...args)
  },
  /** jobs:progress and media:ingestProgress subscribe here (#295/#298). */
  on: (channel: string, listener: (...args: unknown[]) => void) => {
    ipcRendererSent.push({ channel, listener })
    return () => {}
  },
  removeListener: (channel: string, listener: (...args: unknown[]) => void) => {
    const i = ipcRendererSent.findIndex((s) => s.listener === listener)
    if (i >= 0) ipcRendererSent.splice(i, 1)
  },
}

const exposedApi: Record<string, unknown> = {}
const mockContextBridge = {
  exposeInMainWorld: (name: string, api: unknown) => {
    if (name === 'lkv') {
      Object.assign(exposedApi, api as Record<string, unknown>)
    }
  },
}

const mockSession = {
  defaultSession: {
    webRequest: {
      onBeforeSendHeaders: (
        filter: unknown,
        listener: (details: unknown, callback: (response: unknown) => void) => void
      ) => {
        try {
          listener(
            {
              url: 'https://www.youtube-nocookie.com/embed/test',
              referrer: 'file:///app/index.html',
              requestHeaders: {},
            },
            () => {}
          )
        } catch {
          /* ignore */
        }
      },
    },
  },
}

const mockProtocol = {
  registerSchemesAsPrivileged: (schemes: unknown[]) => {},
  handle: (scheme: string, handler: (request: unknown) => Promise<unknown>) => {
    if (scheme === 'lkvmedia') {
      handler({ url: 'lkvmedia://media/test-id', headers: { get: () => null } }).catch(() => {})
    }
  },
}

const mockNet = {
  fetch: async (url: string) => ({
    status: 200,
    headers: { get: () => null },
    body: new ReadableStream(),
  }),
}

const mockShell = {
  openExternal: async (url: string) => {},
  openPath: async (p: string) => '',
}

const clipboardCalls: string[] = []
const mockClipboard = {
  writeText: (text: string) => {
    clipboardCalls.push(text)
  },
}

const mockMenu = {
  buildFromTemplate: (template: unknown[]) => ({ template }),
  setApplicationMenu: () => {},
}

// Install mock BEFORE any require() calls
Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === 'electron') {
    return {
      app: mockApp,
      BrowserWindow: mockBrowserWindow,
      dialog: mockDialog,
      ipcMain: {
        handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => {
          ipcHandlers.set(channel, handler)
        },
        removeHandler: (channel: string) => {
          ipcHandlers.delete(channel)
        },
      },
      ipcRenderer: ipcRendererMock,
      contextBridge: mockContextBridge,
      session: mockSession,
      protocol: mockProtocol,
      net: mockNet,
      shell: mockShell,
      clipboard: mockClipboard,
      Menu: mockMenu,
      systemPreferences: mockSystemPreferences,
    }
  }
  return origLoad.call(this, request, parent, isMain)
}

// --- NOW require electron modules (they will get mocked electron) ---
const { initDb, closeDb } = require('../electron/db')
require('../electron/main')
require('../electron/preload')

let passed = 0
let failed = 0
function assert(cond: boolean, msg: string): void {
  if (cond) {
    passed++
    console.log(`  ✓ ${msg}`)
  } else {
    failed++
    console.error(`  ✗ ${msg}`)
  }
}

async function main(): Promise<void> {
  console.log('\n=== Local Knowledge Vault — IPC + Preload smoke ===\n')

  // 1) Initialize DB
  const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-ipc-db-')), 'test.sqlite')
  initDb(dbFile)
  mockApp.setPath('userData', path.dirname(dbFile))

  // 2) Wait for app.whenReady().then(...) to run (registers IPC)
  await new Promise(r => setTimeout(r, 200))

  // Single-instance lock (#42): a second launch focuses the existing window.
  console.log('Single instance (main.ts)')
  const secondInstance = appListeners['second-instance'] ?? []
  assert(secondInstance.length === 1, 'registers a second-instance listener when it holds the lock')
  windowMinimized = true
  windowCalls.length = 0
  secondInstance[0]?.()
  assert(windowCalls.join(',') === 'restore,show,focus', `second launch restores and focuses the window (${windowCalls.join(',')})`)
  windowCalls.length = 0
  secondInstance[0]?.()
  assert(windowCalls.join(',') === 'show,focus', 'second launch does not restore a window that is not minimized')
  // macOS keeps the app alive with no window; a second launch then opens one.
  const windowsBefore = windowsCreated
  closeWindow?.()
  windowCalls.length = 0
  secondInstance[0]?.()
  assert(windowsCreated === windowsBefore + 1 && windowCalls.length === 0, 'second launch opens a window when none is open')

  // 3) Test key IPC handlers are registered
  console.log('IPC handlers (main.ts)')
  const handlers = ipcHandlers

  const expectedHandlers = [
    // items
    'items:list', 'items:create', 'items:get', 'items:update', 'items:delete',
    'items:listSamples', 'items:removeSamples',
    // search
    'search:query',
    // ask
    'ask:grounded',
    // test to notes (#166)
    'testToNotes:analyze', 'testToNotes:parse',
    // practice tests inside Study (#265)
    'practiceTest:import', 'practiceTest:link', 'practiceTest:openFile',
    // review (#216)
    'review:listDue', 'review:count', 'review:rate', 'review:enqueue', 'review:remove',
    'review:enqueueProject', 'review:stats', 'review:readiness', 'review:enrolled',
    // projects + per-project settings (#261)
    'projects:list', 'projects:rename', 'projects:merge', 'projects:delete',
    'projects:getSettings', 'projects:setExamDate', 'projects:setMultipleChoice',
    // study (#215)
    'study:record', 'study:listRecent', 'study:calibration', 'study:questions',
    // study session (#263)
    'study:startSession', 'study:cardQuestion', 'study:answer', 'study:sessionSummary',
    // ollama
    'ollama:health',
    // llm
    'llm:status',
    // providers
    'providers:list', 'providers:setSelected', 'providers:setEnabled',
    'providers:save', 'providers:remove', 'providers:test', 'providers:fetchModels',
    // plugins
    'plugins:list', 'plugins:reload', 'plugins:setEnabled', 'plugins:remove',
    'plugins:contributions', 'plugins:openFolder', 'plugins:install',
    'plugins:preview', 'plugins:installFromPath', 'plugins:listRemoved',
    'plugins:restore', 'plugins:listBundled',
    // app
    'app:openExternal',
    // chat
    'chat:listSessions', 'chat:createSession', 'chat:getSession', 'chat:deleteSession',
    'chat:updateSessionTitle', 'chat:listMessages', 'chat:send',
    // import
    'import:fromUrl', 'import:book',
    // prompts
    'prompts:list', 'prompts:get', 'prompts:create', 'prompts:update', 'prompts:delete',
    'prompts:export', 'prompts:import', 'prompts:preview',
    // profiles
    'profiles:list', 'profiles:get', 'profiles:create', 'profiles:update', 'profiles:delete',
    // citationPack
    'citationPack:export',
    // media
    'media:pickLocal', 'media:ingestLocal', 'media:ingestYoutube', 'media:listProjects',
    'media:findExistingProject', 'media:notesNear', 'media:youtubeEmbedUrl', 'media:ensurePersonas',
    'media:applyPersona', 'media:createPersona', 'media:listVoicePacks',
    'media:listBookmarks', 'media:addBookmark', 'media:updateBookmark', 'media:deleteBookmark',
    'media:bookmarkCards', 'media:bookmarksMarkdown',
    'media:tutorQuiz', 'media:tutorHint', 'media:tutorReveal', 'media:tutorWhy', 'media:tutorPractice', 'media:tutorMisses',
    'media:guideList', 'media:guideGet', 'media:guideStart', 'media:guideSettings', 'media:guideCheckSummary',
    'media:guideSaveCheckpoint', 'media:guideDraft', 'media:guideConfirm', 'media:guideAdd', 'media:guideDeleteEntry',
    'media:guideRelated', 'media:guideConnect', 'media:guideCards',
    // bridge
    'bridge:status', 'bridge:getToken', 'bridge:rotateToken',
    // updates (#42)
    'updates:checkOnLaunch', 'updates:check', 'updates:getSettings', 'updates:setSettings',
    // voice (#413)
    'voice:getSettings', 'voice:setSettings', 'voice:status', 'voice:transcribe', 'voice:speak', 'voice:pull', 'voice:piperDownload', 'voice:micAccess',
    'teach:plan', 'teach:check', 'teach:explain', 'teach:missed',
    // mcp
    'mcp:listServers', 'mcp:addServer', 'mcp:ensureNotion', 'mcp:removeServer',
    'mcp:connect', 'mcp:disconnect', 'mcp:cancelAuth', 'mcp:listTools', 'mcp:callTool',
    'mcp:addPreset', 'mcp:setDocsSearch', 'mcp:check',
    // documentation search over MCP (#463)
    'docs:search', 'docs:save',
    // hands-on labs (#464)
    'projects:setExamVersion', 'labs:generate', 'labs:list', 'labs:get', 'labs:check', 'labs:miss',
    'projects:setExamObjectives', 'labs:coverage', 'labs:versionLeftovers', 'labs:suggest',
  ]

  for (const h of expectedHandlers) {
    assert(handlers.has(h), `${h} registered`)
  }

  // 4) Test some actual handler invocations (via ipcRenderer mock)
  console.log('\nIPC handler invocations')
  const result = await ipcRendererMock.invoke('items:list') as unknown[]
  assert(Array.isArray(result), 'items:list returns array')
  // The rail query passes through the IPC boundary (#295).
  const queried = await ipcRendererMock.invoke('items:list', { query: 'Test' }) as unknown[]
  assert(Array.isArray(queried), 'items:list accepts a rail query')

  // Long jobs run in the worker thread; their progress is forwarded through
  // main to the renderer's webContents (#298).
  webContentsSent.length = 0
  const enrolledProject = (await ipcRendererMock.invoke('review:enqueueProject', 'Vault guide')) as {
    project: string
  }
  assert(enrolledProject.project === 'Vault guide', 'review:enqueueProject runs in the worker')
  await new Promise((r) => setTimeout(r, 300))
  assert(
    webContentsSent.some((s) => s.channel === 'jobs:progress'),
    'worker progress is forwarded to the renderer'
  )

  // import:markdown through the worker — the dialog mock hands back a real folder (#298).
  const mdDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-ipc-md-')), 'md')
  fs.mkdirSync(mdDir, { recursive: true })
  fs.writeFileSync(
    path.join(mdDir, 'one.md'),
    '---\ntitle: One\npara: resources\nproject: MdImport\n---\n\nOne body',
  )
  fs.writeFileSync(
    path.join(mdDir, 'two.md'),
    '---\ntitle: Two\npara: resources\nproject: MdImport\n---\n\nTwo body',
  )
  dialogState.open = { canceled: false, filePaths: [mdDir] }
  const mdImport = (await ipcRendererMock.invoke('import:markdown')) as { imported: number }
  assert(mdImport.imported === 2, 'import:markdown runs in the worker and imports the folder')

  // import:book through the worker — a corrupt EPUB yields a per-file error, not a crash.
  const badEpub = path.join(mdDir, 'bad.epub')
  fs.writeFileSync(badEpub, 'definitely not a zip')
  dialogState.open = { canceled: false, filePaths: [badEpub] }
  const bookImport = (await ipcRendererMock.invoke('import:book')) as { errors: string[] }
  assert(bookImport.errors.length >= 1, 'import:book surfaces parse errors through the worker')
  // Restore dismissed-dialog state for the later dialog-based tests.
  dialogState.open = { canceled: true, filePaths: [] }

  // The preload jobs API is callable directly (renderer subscription shape).
  const { api: preloadApi } = require('../electron/preload') as typeof import('../electron/preload')
  const seen: unknown[] = []
  const offJobs = preloadApi.jobs.onJobProgress((p) => seen.push(p))
  assert(typeof offJobs === 'function', 'jobs.onJobProgress returns an unsubscribe')
  assert(
    ipcRendererSent.some((s) => s.channel === 'jobs:progress'),
    'jobs.onJobProgress subscribes to jobs:progress'
  )
  offJobs()

  const created = await ipcRendererMock.invoke('items:create', { title: 'Test', body: 'Body', kind: 'note', project: '' }) as { id: string }
  assert(created && typeof created.id === 'string', 'items:create returns item with id')

  const searchResult = await ipcRendererMock.invoke('search:query', { text: 'test', limit: 5 }) as { hits: unknown[] }
  assert(searchResult && Array.isArray(searchResult.hits), 'search:query returns hits array')

  const testToNotes = await ipcRendererMock.invoke('testToNotes:analyze', { items: [] }) as unknown[]
  assert(Array.isArray(testToNotes), 'testToNotes:analyze returns an array')

  // AI parsing of pasted results; empty input returns no items without a model call.
  const testToNotesParsed = await ipcRendererMock.invoke('testToNotes:parse', { text: '' }) as { items: unknown[] }
  assert(Array.isArray(testToNotesParsed.items), 'testToNotes:parse returns an items array')

  const dueReviews = await ipcRendererMock.invoke('review:listDue') as unknown[]
  assert(Array.isArray(dueReviews), 'review:listDue returns an array')

  const dueCount = await ipcRendererMock.invoke('review:count') as number
  assert(typeof dueCount === 'number', 'review:count returns a number')

  // Exam date per project (#261): set, read back, listed, validated, and used by review:rate.
  const examNote = await ipcRendererMock.invoke('items:create', {
    title: 'Exam note', body: 'Mitosis has four phases.', kind: 'note', project: 'IPC Exam',
  }) as { id: string }
  const examDay = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
  const setRes = await ipcRendererMock.invoke('projects:setExamDate', 'IPC Exam', examDay) as { examDate: string | null }
  assert(setRes.examDate === examDay, 'projects:setExamDate saves the date')
  const gotRes = await ipcRendererMock.invoke('projects:getSettings', 'IPC Exam') as { examDate: string | null }
  assert(gotRes.examDate === examDay, 'projects:getSettings reads it back')
  const mcOff = await ipcRendererMock.invoke('projects:setMultipleChoice', 'IPC Exam', false) as { multipleChoice: boolean; examDate: string | null }
  assert(mcOff.multipleChoice === false && mcOff.examDate === examDay, 'projects:setMultipleChoice turns multiple choice off and keeps the date (#324)')
  await ipcRendererMock.invoke('projects:setMultipleChoice', 'IPC Exam', true)
  const projList = await ipcRendererMock.invoke('projects:list') as Array<{ name: string; examDate?: string | null }>
  assert(projList.some((p) => p.name === 'IPC Exam' && p.examDate === examDay), 'projects:list includes examDate')
  let badDate = false
  try {
    await ipcRendererMock.invoke('projects:setExamDate', 'IPC Exam', '2026-02-30')
  } catch {
    badDate = true
  }
  assert(badDate, 'projects:setExamDate rejects an impossible date')
  const enq = await ipcRendererMock.invoke('review:enqueue', { itemId: examNote.id }) as { created: number }
  assert(enq.created === 1, 'review:enqueue creates a card')
  const dueCards = await ipcRendererMock.invoke('review:listDue', { project: 'IPC Exam' }) as Array<{ card_id: string }>
  const examRated = await ipcRendererMock.invoke('review:rate', { cardId: dueCards[0].card_id, grade: 'good' }) as { intervalDays: number }
  // 20 days out → the Cepeda anchor gives 3 days (15%), not the plain 1-day first interval.
  assert(examRated.intervalDays === 3, 'review:rate anchors the first interval to the project exam date')
  const bulk = await ipcRendererMock.invoke('review:enqueueProject', 'IPC Exam') as { notes: number; alreadyScheduled: number; skipped: unknown[] }
  assert(bulk.notes === 0 && bulk.alreadyScheduled === 1 && Array.isArray(bulk.skipped), 'review:enqueueProject is idempotent over enrolled notes')
  // Two-way list cards (#273): on by default, off with { pairs: false }.
  const listBody = 'AES - Advanced Encryption Standard\nDNS - Domain Name System\nFTP - File Transfer Protocol\n'
  const listOn = await ipcRendererMock.invoke('items:create', { title: 'IPC acronyms', body: listBody, kind: 'note', para: 'resources', project: 'IPC Lists' }) as { id: string }
  const listOff = await ipcRendererMock.invoke('items:create', { title: 'IPC acronyms 2', body: listBody, kind: 'note', para: 'resources', project: 'IPC Lists 2' }) as { id: string }
  const pairOn = await ipcRendererMock.invoke('review:enqueue', { itemId: listOn.id }) as { created: number; pairCards?: number }
  assert(pairOn.created === 6 && pairOn.pairCards === 6, 'review:enqueue makes two-way list cards for a list note')
  const pairOff = await ipcRendererMock.invoke('review:enqueueProject', 'IPC Lists 2', { pairs: false }) as { pairCards: number; notes: number }
  assert(pairOff.pairCards === 0 && pairOff.notes === 1, 'review:enqueueProject passes { pairs: false }')
  void listOff
  const ipcStats = await ipcRendererMock.invoke('review:stats', 'IPC Exam') as { totalCards: number; examDate: string | null; lastSession: { reviewed: number } | null }
  assert(ipcStats.totalCards === 1 && ipcStats.examDate === examDay && ipcStats.lastSession?.reviewed === 1, 'review:stats returns the project numbers')
  const ipcReady = await ipcRendererMock.invoke('review:readiness', 'IPC Exam') as { project: string; strong: unknown[]; unstudied: unknown[] }
  assert(ipcReady.project === 'IPC Exam' && Array.isArray(ipcReady.strong) && Array.isArray(ipcReady.unstudied), 'review:readiness groups the project notes')
  const weakStart = await ipcRendererMock.invoke('study:startSession', { project: 'IPC Exam', weakSpots: true }) as { sessionId: string; itemIds?: string[]; enrolled?: number }
  assert(typeof weakStart.sessionId === 'string' && Array.isArray(weakStart.itemIds), 'study:startSession({ weakSpots: true }) returns the weak-spot note ids')
  const enrolledIds = await ipcRendererMock.invoke('review:enrolled', [examNote.id, 'itm_missing']) as string[]
  assert(enrolledIds.length === 1 && enrolledIds[0] === examNote.id, 'review:enrolled lists notes that already have cards')
  const session = await ipcRendererMock.invoke('study:startSession', { project: 'IPC Exam' }) as { sessionId: string; cards: unknown[] }
  assert(typeof session.sessionId === 'string' && session.cards.length === 0, 'study:startSession returns a session (nothing due after grading)')
  const answered = await ipcRendererMock.invoke('study:answer', {
    sessionId: session.sessionId, cardId: dueCards[0].card_id, question: 'Q?', attempt: 'A', confidence: 80, grade: 'got',
  }) as { dueAt: string }
  assert(typeof answered.dueAt === 'string', 'study:answer grades the card and returns its next due date')
  const report = await ipcRendererMock.invoke('study:sessionSummary', session.sessionId, 'IPC Exam') as { cards: number; got: number }
  assert(report.cards === 1 && report.got === 1, 'study:sessionSummary counts the session')
  // #263: exercise the session-loop handler edges (question fetch, defaults, non-array input).
  const cardQ = await ipcRendererMock.invoke('study:cardQuestion', dueCards[0].card_id) as { question: string; kind: string }
  assert(typeof cardQ.question === 'string', 'study:cardQuestion returns a prompt for a card')
  const noInput = await ipcRendererMock.invoke('study:startSession') as { sessionId: string }
  assert(typeof noInput.sessionId === 'string', 'study:startSession defaults when called with no input')
  const notArray = await ipcRendererMock.invoke('review:enrolled', 'not-an-array') as string[]
  assert(Array.isArray(notArray) && notArray.length === 0, 'review:enrolled tolerates a non-array input')
  const noProj = await ipcRendererMock.invoke('study:sessionSummary', session.sessionId) as { cards: number }
  assert(typeof noProj.cards === 'number', 'study:sessionSummary defaults the project')
  const imported = await ipcRendererMock.invoke('practiceTest:import', {
    project: 'IPC Exam', name: 'IPC quiz', date: '2026-10-08',
    items: [{ question: 'Which port does RDP use?', answer: '22', correct: false, correctAnswer: '3389' }],
  }) as { added: number; cardIds: Record<number, string> }
  assert(imported.added === 1 && !!imported.cardIds[0], 'practiceTest:import adds a card from the test')
  const linkedOk = await ipcRendererMock.invoke('practiceTest:link', imported.cardIds[0], examNote.id) as boolean
  assert(linkedOk === true, 'practiceTest:link links the card to a note')
  const cleared = await ipcRendererMock.invoke('projects:setExamDate', 'IPC Exam', null) as { examDate: string | null }
  assert(cleared.examDate === null, 'projects:setExamDate clears with null')

  const studyRecent = await ipcRendererMock.invoke('study:listRecent') as unknown[]
  assert(Array.isArray(studyRecent), 'study:listRecent returns an array')
  const studyCal = await ipcRendererMock.invoke('study:calibration') as { count: number }
  assert(
    studyCal && typeof studyCal.count === 'number',
    'study:calibration returns a summary',
  )
  // A project with no notes returns an empty list without a model call.
  const studyQuestions = await ipcRendererMock.invoke('study:questions', { project: 'does-not-exist-xyz' }) as { questions: unknown[] }
  assert(Array.isArray(studyQuestions.questions), 'study:questions returns a questions array')

  const ollamaHealth = await ipcRendererMock.invoke('ollama:health') as object
  assert(ollamaHealth && typeof ollamaHealth === 'object', 'ollama:health returns object')

  const providersList = await ipcRendererMock.invoke('providers:list') as { providers: unknown[] }
  assert(providersList && Array.isArray(providersList.providers), 'providers:list returns providers array')

  const pluginsList = await ipcRendererMock.invoke('plugins:list') as { plugins: unknown[] }
  assert(pluginsList && Array.isArray(pluginsList.plugins), 'plugins:list returns plugins array')

  // Add-on preview / removed / bundled handlers (delegate to plugin-loader)
  const bundled = await ipcRendererMock.invoke('plugins:listBundled') as unknown[]
  assert(Array.isArray(bundled), 'plugins:listBundled returns array')
  const removed = await ipcRendererMock.invoke('plugins:listRemoved') as unknown[]
  assert(Array.isArray(removed), 'plugins:listRemoved returns array')
  const previewCanceled = await ipcRendererMock.invoke('plugins:preview', 'folder') as { canceled?: boolean }
  assert(previewCanceled && previewCanceled.canceled === true, 'plugins:preview returns canceled when the dialog is dismissed')
  let restoreThrew = false
  try {
    await ipcRendererMock.invoke('plugins:restore', 'missing-key-123')
  } catch {
    restoreThrew = true
  }
  assert(restoreThrew, 'plugins:restore throws for a missing key')
  const installed = await ipcRendererMock.invoke(
    'plugins:installFromPath',
    path.join(__dirname, '../examples/plugins/study-buddy')
  ) as { ok?: boolean }
  assert(installed && installed.ok === true, 'plugins:installFromPath installs a bundled example')

  // The renderer must not install from an arbitrary path (SSRF/path-traversal guard).
  let arbitraryThrew = false
  try {
    await ipcRendererMock.invoke('plugins:installFromPath', path.join(os.tmpdir(), 'lkv-not-bundled'))
  } catch (e) {
    arbitraryThrew = /not authorized/.test((e as Error).message)
  }
  assert(arbitraryThrew, 'plugins:installFromPath rejects an arbitrary path')

  const sessions = await ipcRendererMock.invoke('chat:listSessions') as unknown[]
  assert(Array.isArray(sessions), 'chat:listSessions returns array')

  const prompts = await ipcRendererMock.invoke('prompts:list') as unknown[]
  assert(Array.isArray(prompts), 'prompts:list returns array')

  const profiles = await ipcRendererMock.invoke('profiles:list') as unknown[]
  assert(Array.isArray(profiles), 'profiles:list returns array')

  const mediaProjects = await ipcRendererMock.invoke('media:listProjects') as unknown[]
  assert(Array.isArray(mediaProjects), 'media:listProjects returns array')

  const noExisting = await ipcRendererMock.invoke('media:findExistingProject', { mediaPath: '/nonexistent.mp4' })
  assert(noExisting === null, 'media:findExistingProject returns null for an unseen source')

  const voicePacks = await ipcRendererMock.invoke('media:listVoicePacks') as unknown[]
  assert(Array.isArray(voicePacks), 'media:listVoicePacks returns array')

  const bridgeStatus = await ipcRendererMock.invoke('bridge:status') as object
  assert(bridgeStatus && typeof bridgeStatus === 'object', 'bridge:status returns object')
  assert((bridgeStatus as { version?: string }).version === '9.9.9', 'bridge:status reports app.getVersion() (#42)')

  // Update notice (#42)
  const launchCheck = await ipcRendererMock.invoke('updates:checkOnLaunch') as { ok: boolean; current: string; skipped?: string }
  assert(launchCheck.ok && launchCheck.skipped === 'development' && launchCheck.current === '9.9.9', 'updates:checkOnLaunch skips an unpackaged build')
  const updOff = await ipcRendererMock.invoke('updates:setSettings', { checkOnLaunch: false }) as { checkOnLaunch: boolean }
  assert(updOff.checkOnLaunch === false, 'updates:setSettings turns the launch check off')
  const updGet = await ipcRendererMock.invoke('updates:getSettings') as { checkOnLaunch: boolean }
  assert(updGet.checkOnLaunch === false, 'updates:getSettings returns the saved setting')
  const manual = await ipcRendererMock.invoke('updates:check') as { ok: boolean }
  assert(manual.ok === false, 'updates:check reports a bad response instead of throwing')

  // 5) Test preload.ts API surface
  console.log('\nPreload surface (preload.ts)')
  // preload.ts was required at top level, which called contextBridge.exposeInMainWorld('lkv', api)
  const api = exposedApi as Record<string, unknown>
  assert(api.items !== undefined, 'preload exposes items API')
  assert(api.search !== undefined, 'preload exposes search API')
  assert(api.ask !== undefined, 'preload exposes ask API')
  assert(api.testToNotes !== undefined, 'preload exposes testToNotes API')
  assert(api.review !== undefined, 'preload exposes review API')
  assert(api.study !== undefined, 'preload exposes study API')
  assert(api.ollama !== undefined, 'preload exposes ollama API')
  assert(api.llm !== undefined, 'preload exposes llm API')
  assert(api.providers !== undefined, 'preload exposes providers API')
  assert(api.plugins !== undefined, 'preload exposes plugins API')
  assert(api.app !== undefined, 'preload exposes app API')
  assert(api.chat !== undefined, 'preload exposes chat API')
  assert(api.import !== undefined, 'preload exposes import API')
  assert(api.prompts !== undefined, 'preload exposes prompts API')
  assert(api.profiles !== undefined, 'preload exposes profiles API')
  assert(api.citationPack !== undefined, 'preload exposes citationPack API')
  assert(api.media !== undefined, 'preload exposes media API')
  assert(api.bridge !== undefined, 'preload exposes bridge API')
  assert(api.mcp !== undefined, 'preload exposes mcp API')
  const projApi = api.projects as { setMultipleChoice: (n: string, on: boolean) => Promise<{ multipleChoice: boolean }> }
  const viaPreload = await projApi.setMultipleChoice('IPC Exam', false)
  assert(viaPreload.multipleChoice === false, 'preload projects.setMultipleChoice reaches projects:setMultipleChoice (#324)')
  const defaultOn = await ipcRendererMock.invoke('projects:setMultipleChoice', 'IPC Exam', undefined) as { multipleChoice: boolean }
  assert(defaultOn.multipleChoice === true, 'projects:setMultipleChoice treats a missing flag as on')
  let mcNoName = false
  try {
    await ipcRendererMock.invoke('projects:setMultipleChoice', undefined, true)
  } catch {
    mcNoName = true
  }
  assert(mcNoName, 'projects:setMultipleChoice needs a project name')

  // Verify a few method signatures
  assert(typeof (api.items as Record<string, unknown>).list === 'function', 'items.list is function')
  assert(typeof (api.items as Record<string, unknown>).listSamples === 'function', 'items.listSamples is function')
  assert(typeof (api.items as Record<string, unknown>).removeSamples === 'function', 'items.removeSamples is function')
  assert(typeof (api.search as Record<string, unknown>).query === 'function', 'search.query is function')
  assert(typeof (api.ask as Record<string, unknown>).grounded === 'function', 'ask.grounded is function')
  assert(typeof (api.testToNotes as Record<string, unknown>).analyze === 'function', 'testToNotes.analyze is function')
  assert(typeof (api.testToNotes as Record<string, unknown>).parse === 'function', 'testToNotes.parse is function')
  const analyzeViaPreload = await (
    api.testToNotes as { analyze: (i: { items: unknown[] }) => Promise<unknown[]> }
  ).analyze({ items: [] })
  assert(Array.isArray(analyzeViaPreload), 'preload testToNotes.analyze reaches main')

  const reviewApi = api.review as {
    listDue: (i?: unknown) => Promise<unknown[]>
    count: () => Promise<number>
  }
  assert(typeof reviewApi.listDue === 'function', 'review.listDue is function')
  assert(Array.isArray(await reviewApi.listDue()), 'preload review.listDue reaches main')
  assert(typeof (await reviewApi.count()) === 'number', 'preload review.count reaches main')

  assert(typeof (api.study as Record<string, unknown>).listRecent === 'function', 'study.listRecent is function')
  assert(typeof (api.study as Record<string, unknown>).questions === 'function', 'study.questions is function')
  const studyViaPreload = await (
    api.study as { listRecent: (limit?: number) => Promise<unknown[]> }
  ).listRecent(5)
  assert(Array.isArray(studyViaPreload), 'preload study.listRecent reaches main')
  // Session-loop methods reach main through the preload surface (#263).
  const studySessionApi = api.study as {
    cardQuestion: (id: string) => Promise<{ question: string }>
    answer: (i: unknown) => Promise<unknown>
    sessionSummary: (s: string) => Promise<unknown>
    startSession: (i?: unknown) => Promise<{ sessionId: string }>
  }
  assert(typeof studySessionApi.cardQuestion === 'function', 'study.cardQuestion is function')
  assert(typeof (await studySessionApi.cardQuestion(dueCards[0].card_id)).question === 'string', 'preload study.cardQuestion reaches main')
  assert(typeof studySessionApi.answer === 'function', 'study.answer is function')
  assert(typeof studySessionApi.sessionSummary === 'function', 'study.sessionSummary is function')
  assert(typeof studySessionApi.startSession === 'function', 'study.startSession is function')
  await studySessionApi.startSession()
  await studySessionApi.sessionSummary(session.sessionId)

  const reviewEnrolledApi = api.review as { enrolled: (ids: unknown) => Promise<string[]>; readiness: (p: string) => Promise<{ project: string }> }
  assert(typeof reviewEnrolledApi.enrolled === 'function', 'review.enrolled is function')
  assert(Array.isArray(await reviewEnrolledApi.enrolled([])), 'preload review.enrolled reaches main')
  assert(typeof reviewEnrolledApi.readiness === 'function', 'review.readiness is function')
  assert((await reviewEnrolledApi.readiness('IPC Exam')).project === 'IPC Exam', 'preload review.readiness reaches main')
  assert(typeof (api.providers as Record<string, unknown>).list === 'function', 'providers.list is function')

  // Update notice through the preload API (#42)
  const updatesApi = api.updates as {
    checkOnLaunch: () => Promise<{ ok: boolean; skipped?: string }>
    check: () => Promise<{ ok: boolean }>
    getSettings: () => Promise<{ checkOnLaunch: boolean }>
    setSettings: (p: { checkOnLaunch?: boolean }) => Promise<{ checkOnLaunch: boolean }>
  }
  assert((await updatesApi.setSettings({ checkOnLaunch: false })).checkOnLaunch === false, 'preload updates.setSettings reaches main')
  assert((await updatesApi.getSettings()).checkOnLaunch === false, 'preload updates.getSettings reaches main')
  assert((await updatesApi.checkOnLaunch()).skipped === 'disabled', 'preload updates.checkOnLaunch honors the turned-off setting')
  assert((await updatesApi.check()).ok === false, 'preload updates.check reaches main')
  await updatesApi.setSettings({ checkOnLaunch: true })
  // Voice study (#413) through the preload API. Ollama isn't running here, so the
  // audio calls report errors instead of throwing.
  {
    const voiceApi = api.voice as unknown as import('../electron/preload').LkvApi['voice']
    assert((await voiceApi.setSettings({ enabled: true, voice: 'Zoey' })).enabled === true, 'preload voice.setSettings reaches main')
    assert((await voiceApi.getSettings()).voice === 'Zoey', 'preload voice.getSettings reaches main')
    assert((await ipcRendererMock.invoke('voice:setSettings')) !== null, 'voice:setSettings tolerates a missing patch')
    process.env.LKV_OLLAMA_URL = 'http://127.0.0.1:9'
    const vs = await voiceApi.status()
    assert(vs.reachable === false && typeof vs.sttHint === 'string', 'preload voice.status reports Ollama down')
    assert((await voiceApi.transcribe(new Uint8Array([1, 2]))).ok === false, 'preload voice.transcribe reports an error')
    assert((await voiceApi.speak('Hi')).ok === false, 'preload voice.speak reports an error')
    assert((await ipcRendererMock.invoke('voice:speak')) !== null, 'voice:speak tolerates missing text')
    const sent: unknown[] = []
    const pullHandler = ipcHandlers.get('voice:pull')!
    const pulled = (await pullHandler({ sender: { isDestroyed: () => false, send: (_c: string, p: unknown) => sent.push(p) } }, 'lfm3-audio')) as { status: string }
    assert(pulled.status === 'error' && sent.length === 1, 'voice:pull forwards progress to the window')
    await pullHandler({ sender: { isDestroyed: () => true, send: () => sent.push(1) } })
    assert(sent.length === 1, 'voice:pull skips a closed window')
    assert(typeof voiceApi.pull === 'function', 'preload voice.pull is a function')
    const offPull = voiceApi.onPullProgress(() => undefined)
    assert(ipcRendererSent.some((x) => x.channel === 'voice:pullProgress'), 'voice.onPullProgress subscribes')
    offPull()
    assert((await voiceApi.micAccess()).granted === true, 'micAccess: granted off macOS')
    const realPlatform = process.platform
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    micAnswer = false
    assert((await voiceApi.micAccess()).granted === false, 'micAccess: macOS denial is reported')
    micAnswer = 'throw'
    assert((await voiceApi.micAccess()).granted === false, 'micAccess: a failed macOS prompt counts as denied')
    Object.defineProperty(process, 'platform', { value: realPlatform })
    // Streaming chat turns (#414): chat:send takes a stream id and the
    // preload subscribes to chat:stream.
    const sendHandler = ipcHandlers.get('chat:send')!
    const streamSender = { isDestroyed: () => false, send: () => undefined }
    const badTurn = await Promise.resolve(sendHandler({ sender: streamSender }, { sessionId: 'nope', text: 'hi', streamId: 's1' })).catch((e: Error) => e)
    assert(badTurn instanceof Error && /Session not found/.test(badTurn.message), 'chat:send with a stream id still checks the session')
    const chatApi = api.chat as unknown as import('../electron/preload').LkvApi['chat']
    const offStream = chatApi.onStream(() => undefined)
    assert(ipcRendererSent.some((x) => x.channel === 'chat:stream'), 'chat.onStream subscribes to chat:stream')
    offStream()
    // Piper (#415): the download handler forwards progress; an unknown voice
    // fails before any network call.
    const piperSent: unknown[] = []
    const piperHandler = ipcHandlers.get('voice:piperDownload')!
    const piperEnd = (await piperHandler({ sender: { isDestroyed: () => false, send: (_c: string, p: unknown) => piperSent.push(p) } }, 'not-a-voice')) as { error?: string }
    assert(!!piperEnd.error && piperSent.length === 1, 'voice:piperDownload forwards progress to the window')
    await piperHandler({ sender: { isDestroyed: () => true, send: () => piperSent.push(1) } }, 'not-a-voice')
    assert(piperSent.length === 1, 'voice:piperDownload skips a closed window')
    ipcHandlers.set('voice:piperDownload', async (_e: unknown, id: unknown) => ({ model: `piper:${id}`, status: 'success', done: true }))
    assert((await voiceApi.piperDownload('v1')).model === 'piper:v1', 'preload voice.piperDownload reaches main')
    ipcHandlers.set('voice:piperDownload', piperHandler)
    // Teach mode (#418) through the preload API.
    const teachApi = api.teach as unknown as import('../electron/preload').LkvApi['teach']
    const tp = await teachApi.plan({ itemIds: ['itm_does_not_exist'] })
    assert(tp.notFound === true && tp.concepts.length === 0, 'preload teach.plan: unknown note → not in your notes')
    assert(((await ipcRendererMock.invoke('teach:plan')) as { concepts: unknown[] }).concepts.length >= 0, 'teach:plan tolerates a missing input')
    const fb = await teachApi.check({
      concept: { id: 'c1', title: 'T', explain: 'E', example: null, check: 'Q?', answer: 'ATP and NADPH', quote: null, sourceId: 'itm_x', sourceTitle: 'X' },
      question: 'Q?',
      attempt: 'ATP and NADPH',
      hintsGiven: 0,
    })
    assert(typeof fb.say === 'string' && fb.say.length > 0, 'preload teach.check answers')
    assert((await teachApi.missed([])).cards === 0, 'preload teach.missed with nothing missed')
    assert((await teachApi.explain({ itemId: 'itm_does_not_exist', attempt: 'x' })).notFound === true, 'preload teach.explain: unknown note → not in your notes (#416)')
    assert(((await ipcRendererMock.invoke('teach:explain')) as { notFound?: boolean }).notFound === true, 'teach:explain tolerates a missing input')
    assert(((await ipcRendererMock.invoke('teach:missed', 'nope')) as { cards: number }).cards === 0, 'teach:missed ignores a non-list')
    delete process.env.LKV_OLLAMA_URL
    await voiceApi.setSettings({ enabled: false })
  }
  assert(typeof (api.chat as Record<string, unknown>).send === 'function', 'chat.send is function')
  assert(typeof (api.media as Record<string, unknown>).listProjects === 'function', 'media.listProjects is function')
  assert(typeof (api.media as Record<string, unknown>).findExistingProject === 'function', 'media.findExistingProject is function')
  assert(typeof (api.mcp as Record<string, unknown>).listServers === 'function', 'mcp.listServers is function')

  // #334: video bookmarks round-trip through the preload surface to main.
  {
    const mediaApi = api.media as unknown as {
      listBookmarks: (k: string) => Promise<Array<{ id: string; positionSec: number; label: string; tag: string | null; cardId: string | null }>>
      addBookmark: (i: Record<string, unknown>) => Promise<{ id: string; positionSec: number }>
      updateBookmark: (i: Record<string, unknown>) => Promise<{ label: string; tag: string | null } | null>
      deleteBookmark: (id: string) => Promise<boolean>
      bookmarkCards: (i: Record<string, unknown>) => Promise<{ created: number; existing: number }>
      bookmarksMarkdown: (i: Record<string, unknown>) => Promise<string>
    }
    const key = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    const added = await mediaApi.addBookmark({ videoKey: key, project: 'IPC Video', videoTitle: 'IPC Video', sourceType: 'youtube', positionSec: 6300 })
    assert(added.positionSec === 6300, 'preload media.addBookmark reaches main (1:45:00)')
    const listed = await mediaApi.listBookmarks(key)
    assert(listed.length === 1 && listed[0].id === added.id, 'preload media.listBookmarks returns it')
    const updated = await mediaApi.updateBookmark({ id: added.id, label: 'exam topic', tag: 'exam' })
    assert(updated?.label === 'exam topic' && updated.tag === 'Exam', 'preload media.updateBookmark saves label + tag')
    const md = await mediaApi.bookmarksMarkdown({ videoKey: key })
    assert(md.includes('t=6300s') && md.includes('exam topic'), 'preload media.bookmarksMarkdown links the moment')
    const cards = await mediaApi.bookmarkCards({ videoKey: key, project: 'IPC Video' })
    const again = await mediaApi.bookmarkCards({ videoKey: key, project: 'IPC Video' })
    assert(cards.created === 1 && again.created === 0 && again.existing === 1, 'preload media.bookmarkCards makes one card, then none')
    assert(await mediaApi.deleteBookmark(added.id), 'preload media.deleteBookmark removes it')
    assert((await mediaApi.listBookmarks(key)).length === 0, 'and the list is empty again')
  }

  // #364: Exam tutor round-trips (no transcript here, so the honest refusals come back).
  {
    const tutorApi = api.media as unknown as {
      tutorQuiz: (i: Record<string, unknown>) => Promise<unknown>
      tutorHint: (i: Record<string, unknown>) => Promise<unknown>
      tutorReveal: (i: Record<string, unknown>) => Promise<unknown>
      tutorWhy: (i: Record<string, unknown>) => Promise<unknown>
      tutorPractice: (i: Record<string, unknown>) => Promise<unknown>
      tutorMisses: (k: string) => Promise<unknown[]>
    }
    const refused = async (p: Promise<unknown>, re: RegExp) => p.then(() => false, (e: unknown) => re.test(String(e instanceof Error ? e.message : e)))
    assert(await refused(tutorApi.tutorQuiz({ videoKey: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', project: 'IPC Video', centerSec: 30 }), /nothing around/), 'preload media.tutorQuiz reaches main (no transcript → refusal)')
    assert(await refused(tutorApi.tutorHint({ questionId: 'tq_none', level: 1 }), /no longer exists/), 'preload media.tutorHint reaches main')
    assert(await refused(tutorApi.tutorReveal({ questionId: 'tq_none', attempt: 'x', confidence: 'low' }), /no longer exists/), 'preload media.tutorReveal reaches main')
    assert(await refused(tutorApi.tutorWhy({ questionId: 'tq_none', why: 'x' }), /no longer exists/), 'preload media.tutorWhy reaches main')
    assert(await refused(tutorApi.tutorPractice({ questionId: 'tq_none' }), /no longer exists/), 'preload media.tutorPractice reaches main')
    assert(Array.isArray(await tutorApi.tutorMisses('https://www.youtube.com/watch?v=dQw4w9WgXcQ')), 'preload media.tutorMisses returns a list')
  }

  // #365: Study guide round-trips (no transcript here, so checks say so honestly).
  {
    type Guide = { id: string; itemId: string | null; checkpointMin: number; entries: Array<{ id: string; section: string }> }
    const guideApi = api.media as unknown as {
      guideList: (k: string) => Promise<Guide[]>
      guideGet: (id: string) => Promise<Guide>
      guideStart: (i: Record<string, unknown>) => Promise<Guide>
      guideSettings: (i: Record<string, unknown>) => Promise<Guide>
      guideCheckSummary: (i: Record<string, unknown>) => Promise<{ notice?: string }>
      guideSaveCheckpoint: (i: Record<string, unknown>) => Promise<Guide>
      guideDraft: (i: Record<string, unknown>) => Promise<Guide>
      guideConfirm: (i: Record<string, unknown>) => Promise<Guide>
      guideAdd: (i: Record<string, unknown>) => Promise<Guide>
      guideDeleteEntry: (id: string) => Promise<Guide>
      guideRelated: (id: string, q?: string) => Promise<unknown[]>
      guideConnect: (i: Record<string, unknown>) => Promise<Guide>
      guideCards: (id: string) => Promise<unknown>
    }
    const refused = async (p: Promise<unknown>, re: RegExp) => p.then(() => false, (e: unknown) => re.test(String(e instanceof Error ? e.message : e)))
    const key = 'https://www.youtube.com/watch?v=guide000001'
    const started = await guideApi.guideStart({ videoKey: key, project: 'IPC Video', videoTitle: 'IPC guide', mode: 'study' })
    assert(!!started.id && !!started.itemId, 'preload media.guideStart creates the guide and its note')
    assert((await guideApi.guideList(key)).length === 1 && (await guideApi.guideGet(started.id)).id === started.id, 'preload media.guideList / guideGet')
    assert((await guideApi.guideSettings({ guideId: started.id, checkpointMin: 7 })).checkpointMin === 7, 'preload media.guideSettings')
    assert(/no transcript/.test((await guideApi.guideCheckSummary({ guideId: started.id, startSec: 0, endSec: 60, text: 'mine' })).notice ?? ''), 'preload media.guideCheckSummary reaches main')
    const saved = await guideApi.guideSaveCheckpoint({ guideId: started.id, startSec: 0, endSec: 60, text: 'My own summary.' })
    assert(saved.entries.some((e) => e.section === 'summary'), 'preload media.guideSaveCheckpoint saves the summary')
    assert(await refused(guideApi.guideDraft({ guideId: started.id, startSec: 0, endSec: 60 }), /no transcript/), 'preload media.guideDraft reaches main')
    assert(await refused(guideApi.guideConfirm({ entryId: 'gen_none', text: 'x' }), /no longer exists/), 'preload media.guideConfirm reaches main')
    const added = await guideApi.guideAdd({ guideId: started.id, section: 'take', text: 'My take.' })
    const take = added.entries.find((e) => e.section === 'take')!
    assert(!!take, 'preload media.guideAdd saves an entry')
    assert(!(await guideApi.guideDeleteEntry(take.id)).entries.some((e) => e.section === 'take'), 'preload media.guideDeleteEntry')
    assert(Array.isArray(await guideApi.guideRelated(started.id, 'summary')), 'preload media.guideRelated returns a list')
    assert(await refused(guideApi.guideConnect({ guideId: started.id, itemId: 'itm_none' }), /no longer exists/), 'preload media.guideConnect reaches main')
    assert(await refused(guideApi.guideCards(started.id), /key term or keep a gap/), 'preload media.guideCards reaches main')
  }

  // Invoke the add-on preview/removed/bundled methods through the preload surface.
  const pluginsApi = api.plugins as Record<string, unknown>
  assert(typeof pluginsApi.listBundled === 'function', 'plugins.listBundled is function')
  await (pluginsApi.listBundled as () => Promise<unknown>)()
  await (pluginsApi.listRemoved as () => Promise<unknown>)()
  await (pluginsApi.preview as (kind?: string) => Promise<unknown>)('folder')
  await (pluginsApi.install as (kind?: string) => Promise<unknown>)('folder')
  await (pluginsApi.installFromPath as (p: string) => Promise<unknown>)(path.join(__dirname, '../examples/plugins/study-buddy'))
  try {
    await (pluginsApi.restore as (key: string) => Promise<unknown>)('missing-key-123')
  } catch {
    /* expected */
  }

  // Dialog-backed install / preview / citation-pack export (post-dialog paths).
  console.log('\nDialog-backed install / preview / citation export')
  {
    // A non-bundled valid plugin folder the "user picks" via the mock open dialog.
    const pickedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-picked-'))
    fs.writeFileSync(
      path.join(pickedDir, 'plugin.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'picked-plugin',
        name: 'Picked Plugin',
        version: '1.0.0',
        contributes: {
          providers: [{ id: 'p1', label: 'P1', kind: 'openai-compatible', baseUrl: 'https://example.com/v1' }],
        },
      })
    )

    // preview() → open dialog returns the picked dir → blessed + previewed
    dialogState.open = { canceled: false, filePaths: [pickedDir] }
    const previewRes = await ipcRendererMock.invoke('plugins:preview', 'folder') as { preview?: { id?: string } }
    assert(previewRes?.preview?.id === 'picked-plugin', 'plugins:preview previews a dialog-picked folder')

    // installFromPath(pickedDir) succeeds because preview() blessed it
    const pickedInstall = await ipcRendererMock.invoke('plugins:installFromPath', pickedDir) as { ok?: boolean }
    assert(pickedInstall?.ok === true, 'plugins:installFromPath installs a dialog-blessed path')

    // install() → open dialog returns the bundled example → installed
    const bundledPath = path.join(__dirname, '../examples/plugins/study-buddy')
    dialogState.open = { canceled: false, filePaths: [bundledPath] }
    const installRes = await ipcRendererMock.invoke('plugins:install', 'folder') as { ok?: boolean }
    assert(installRes?.ok === true, 'plugins:install installs a dialog-picked folder')

    // citationPack:export writes to the save-dialog path (no renderer outputDir)
    const { createSession, appendMessage, listItems } = require('../electron/db')
    const item = listItems()[0] as { id: string; title: string }
    const session = createSession({ title: 'Coverage export', mode: 'grounded' })
    appendMessage({ session_id: session.id, role: 'user', content: 'What is PARA?' })
    appendMessage({
      session_id: session.id,
      role: 'assistant',
      content: `PARA answer [${item.id}]`,
      citations_json: JSON.stringify([{ id: item.id, title: item.title }]),
    })
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-cite-'))
    const zipOut = path.join(outDir, 'coverage-pack.zip')
    dialogState.save = { canceled: false, filePath: zipOut }
    const exportRes = await ipcRendererMock.invoke('citationPack:export', { sessionId: session.id }) as { zipPath?: string; canceled?: boolean }
    assert(exportRes?.zipPath === zipOut && !exportRes.canceled, 'citationPack:export writes to the save-dialog path')
    assert(fs.existsSync(zipOut), 'citation pack zip written')

    // A non-string srcPath hits the isAllowedPluginInstallPath catch branch.
    let nonStringThrew = false
    try {
      await ipcRendererMock.invoke('plugins:installFromPath', { evil: true })
    } catch {
      nonStringThrew = true
    }
    assert(nonStringThrew, 'non-string install path is rejected')

    fs.rmSync(pickedDir, { recursive: true, force: true })
    fs.rmSync(outDir, { recursive: true, force: true })
  }

  // Dialog-backed personality export / import / preview (#164)
  console.log('\nDialog-backed personality export / import / preview')
  {
    const { createPrompt, listPrompts } = require('../electron/db')
    const promptsApi = api.prompts as {
      export: (input: { id: string; target?: 'file' | 'clipboard' }) => Promise<{
        canceled?: boolean
        path?: string
        target?: string
        error?: string
      }>
      import: () => Promise<{ canceled?: boolean; prompt?: { name?: string }; error?: string }>
      preview: (input: { question: string; body?: string; compare?: boolean }) => Promise<{
        answer?: string
        defaultAnswer?: string
        error?: string
      }>
    }

    const prmDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-prm-'))
    const created = createPrompt({
      name: 'Coverage personality',
      body: 'Be very concise.',
      description: 'Terse',
    }) as { id: string }

    // export → file (the main process picks the save path)
    const outJson = path.join(prmDir, 'coverage-personality.json')
    dialogState.save = { canceled: false, filePath: outJson }
    const expFile = await promptsApi.export({ id: created.id, target: 'file' })
    assert(expFile?.path === outJson && !expFile.canceled, 'prompts:export writes to the save-dialog path')
    const written = JSON.parse(fs.readFileSync(outJson, 'utf8')) as { kind?: string; name?: string }
    assert(
      written.kind === 'vault.personality' && written.name === 'Coverage personality',
      'exported JSON is a vault.personality pack',
    )

    // export → clipboard
    clipboardCalls.length = 0
    const expClip = await promptsApi.export({ id: created.id, target: 'clipboard' })
    assert(
      expClip?.target === 'clipboard' && clipboardCalls[0]?.includes('Coverage personality'),
      'prompts:export copies JSON to the clipboard',
    )

    // export → a save path without an extension gets .json appended
    const noExt = path.join(prmDir, 'no-extension')
    dialogState.save = { canceled: false, filePath: noExt }
    const expNoExt = await promptsApi.export({ id: created.id, target: 'file' })
    assert(
      expNoExt?.path === `${noExt}.json` && fs.existsSync(`${noExt}.json`),
      'prompts:export appends .json when the save path lacks it',
    )

    // export → canceled + missing personality
    dialogState.save = { canceled: true, filePath: undefined }
    assert(
      (await promptsApi.export({ id: created.id, target: 'file' }))?.canceled === true,
      'prompts:export honors a canceled save dialog',
    )
    assert(
      typeof (await promptsApi.export({ id: 'prm_missing' }))?.error === 'string',
      'prompts:export reports a missing personality',
    )

    // import → valid file (round-trips the export; never overwrites)
    dialogState.open = { canceled: false, filePaths: [outJson] }
    const impOk = await promptsApi.import()
    assert(
      impOk?.prompt?.name === 'Coverage personality (2)',
      'prompts:import creates a uniquely-named personality',
    )
    assert(
      listPrompts().some((p: { name: string }) => p.name === 'Coverage personality (2)'),
      'imported personality is in the DB',
    )

    // import → canceled / invalid / unreadable
    dialogState.open = { canceled: true, filePaths: [] }
    assert((await promptsApi.import())?.canceled === true, 'prompts:import honors a canceled open dialog')
    const badJson = path.join(prmDir, 'bad.json')
    fs.writeFileSync(badJson, '{"kind":"other"}')
    dialogState.open = { canceled: false, filePaths: [badJson] }
    assert(typeof (await promptsApi.import())?.error === 'string', 'prompts:import rejects a non-personality file')
    dialogState.open = { canceled: false, filePaths: [path.join(prmDir, 'nope.json')] }
    assert(
      (await promptsApi.import())?.error === 'Could not read that file.',
      'prompts:import reports an unreadable file',
    )

    // preview → empty question, then a grounded comparison (no hits → fast refusal path)
    assert(
      typeof (await promptsApi.preview({ question: '   ', body: 'x' }))?.error === 'string',
      'prompts:preview needs a question',
    )
    const prev = await promptsApi.preview({
      question: 'zzzqqq nothing here',
      body: 'Be very concise.',
      compare: true,
    })
    assert(typeof prev?.answer === 'string', 'prompts:preview returns an answer')
    assert(
      typeof prev?.defaultAnswer === 'string',
      'prompts:preview compare returns the default answer too',
    )
    const prevPlain = await promptsApi.preview({ question: 'zzzqqq nothing here', body: '' })
    assert(typeof prevPlain?.answer === 'string', 'prompts:preview works with no personality body')

    fs.rmSync(prmDir, { recursive: true, force: true })
  }

  // Dialog-backed book import (#162): drive the real EPUB → notes path.
  console.log('\nDialog-backed book import')
  {
    const JSZip = require('jszip')
    const importApi = api.import as {
      fromBook: () => Promise<{
        canceled?: boolean
        imported?: number
        project?: string
        errors?: string[]
      }>
    }
    const bookDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-book-'))
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    zip.file(
      'META-INF/container.xml',
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    )
    zip.file(
      'OEBPS/content.opf',
      '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>IPC Book</dc:title><dc:identifier id="id">urn:uuid:ipc</dc:identifier></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>',
    )
    zip.file(
      'OEBPS/ch1.xhtml',
      '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Only Chapter</title></head><body><p>Coverage chapter text.</p></body></html>',
    )
    const epubPath = path.join(bookDir, 'ipc-book.epub')
    fs.writeFileSync(epubPath, await zip.generateAsync({ type: 'nodebuffer' }))

    dialogState.open = { canceled: false, filePaths: [epubPath] }
    const booked = await importApi.fromBook()
    assert(
      booked?.imported === 1 && booked.project === 'IPC Book',
      'import:book ingests a dialog-picked EPUB',
    )

    dialogState.open = { canceled: true, filePaths: [] }
    assert((await importApi.fromBook())?.canceled === true, 'import:book honors a canceled dialog')

    const notABook = path.join(bookDir, 'notes.txt')
    fs.writeFileSync(notABook, 'plain text')
    dialogState.open = { canceled: false, filePaths: [notABook] }
    assert(
      ((await importApi.fromBook())?.errors?.length ?? 0) > 0,
      'import:book rejects an unsupported file',
    )

    fs.rmSync(bookDir, { recursive: true, force: true })
  }

  // 6) Test main.ts lifecycle hooks
  console.log('\nMain.ts lifecycle hooks')
  assert(typeof mockApp.on === 'function', 'app.on exists')
  assert(appListeners['window-all-closed']?.length > 0, 'window-all-closed handler registered')
  assert(appListeners['before-quit']?.length > 0, 'before-quit handler registered')

  // A second instance (no lock) quits without opening the DB, a window or the bridge (#42).
  console.log('\nSecond instance (no lock)')
  holdsInstanceLock = false
  quitCalls = 0
  const windowsBeforeSecond = windowsCreated
  const secondInstanceListeners = (appListeners['second-instance'] ?? []).length
  delete require.cache[require.resolve('../electron/main')]
  require('../electron/main')
  await new Promise((r) => setTimeout(r, 200))
  assert(quitCalls === 1, `an instance without the lock quits (quit called ${quitCalls}×)`)
  assert(windowsCreated === windowsBeforeSecond, 'an instance without the lock opens no window')
  assert(
    (appListeners['second-instance'] ?? []).length === secondInstanceListeners,
    'an instance without the lock does not listen for second-instance'
  )
  holdsInstanceLock = true

  // Cleanup
  try {
    const { stopBridgeServer } = require('../electron/bridge-server')
    stopBridgeServer()
  } catch {}
  closeDb()
  Module._load = origLoad
  fs.rmSync(path.dirname(dbFile), { recursive: true, force: true })

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`)
  process.exit(failed > 0 ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})