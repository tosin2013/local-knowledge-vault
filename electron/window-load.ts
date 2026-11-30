/**
 * Keep the main window from staying blank (#439). Electron's network service can
 * die while a page loads, e.g. around the macOS keychain prompt at startup. Then
 * `did-fail-load` never fires: only the promise from loadURL/loadFile rejects, so
 * that is what decides a retry. It can also die after the page arrives but before
 * its scripts do; then the load counts as a success, so check that something was
 * drawn too. And it can die in the first instant, and then the load never ends at
 * all (from disk too), so a load has a time limit. A renderer that dies is loaded again once.
 */

/** Waits between attempts to load the page. */
export const RETRY_DELAYS_MS = [250, 1000, 3000]
/** A renderer that dies again this soon after a reload is not reloaded again. */
export const CRASH_WINDOW_MS = 60_000

/** How long a loaded page may stay empty, and how long once the network service has died. */
export const DRAW_LIMIT_MS = 10_000
export const DRAW_LIMIT_NETWORK_DIED_MS = 1000
export const DRAW_POLL_MS = 200
/** A load that never ends is tried again: after this long, or DRAW_LIMIT_NETWORK_DIED_MS once something has died. */
export const LOAD_LIMIT_MS = 30_000

/** The part of a BrowserWindow this needs. */
export interface LoadableWindow {
  isDestroyed: () => boolean
  webContents: {
    on(event: 'render-process-gone', listener: (event: unknown, details: { reason: string }) => void): unknown
  }
}

export interface KeepLoadedOptions {
  /** Start loading the page: loadURL or loadFile. */
  load: () => Promise<void> | void
  /** Whether the app has drawn anything; null when the page doesn't answer. */
  drawn: () => Promise<boolean | null>
  /** How many times the network service has died so far. */
  networkDeaths: () => number
  /** The page could not be shown. Resolve true to start over. */
  giveUp: (why: string) => Promise<boolean>
  wait?: (ms: number) => Promise<void>
  now?: () => number
}

/** Another navigation replaced this load; it is not a failure. */
function isAborted(err: unknown): boolean {
  const e = err as { code?: unknown; errno?: unknown } | null
  return e?.code === 'ERR_ABORTED' || e?.errno === -3
}

/** Ask the page whether React has drawn into #root; null when it doesn't answer within a second. */
export async function hasDrawn(wc: { executeJavaScript: (code: string) => Promise<unknown> }): Promise<boolean | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((r) => {
    timer = setTimeout(() => r(null), 1000)
  })
  try {
    const n = await Promise.race([wc.executeJavaScript("document.getElementById('root')?.childElementCount ?? 0"), late])
    return typeof n === 'number' ? n > 0 : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Load the page, retrying failures. Resolves when the first load has succeeded or been given up on. */
export function keepWindowLoaded(win: LoadableWindow, opts: KeepLoadedOptions): Promise<void> {
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const now = opts.now ?? Date.now
  let busy = false
  let died: string | null = null
  let lastReload: number | null = null

  /** Start the load and wait for it: what went wrong, or null. */
  const tryLoad = async (deathsBefore: number): Promise<string | null> => {
    const ended = (async () => opts.load())().then(
      () => ({ failure: null }),
      (err: unknown) => ({ failure: isAborted(err) ? null : err instanceof Error ? err.message : String(err) })
    )
    for (let waited = 0; !win.isDestroyed(); waited += DRAW_POLL_MS) {
      const r = await Promise.race([ended, wait(DRAW_POLL_MS).then(() => null)])
      if (r) return r.failure
      const limit = died || opts.networkDeaths() !== deathsBefore ? DRAW_LIMIT_NETWORK_DIED_MS : LOAD_LIMIT_MS
      if (waited + DRAW_POLL_MS >= limit) return 'the page never finished loading'
    }
    return null
  }

  /** Why the loaded page is blank, or null when it has drawn (or can't be asked: a busy page isn't reloaded). */
  const blankReason = async (deathsBefore: number): Promise<string | null> => {
    for (let waited = 0; !win.isDestroyed(); waited += DRAW_POLL_MS) {
      const answer = await opts.drawn()
      if (answer) return null
      if (died) return `the page's process ended (${died})`
      const limit = opts.networkDeaths() !== deathsBefore ? DRAW_LIMIT_NETWORK_DIED_MS : DRAW_LIMIT_MS
      if (answer === false && waited >= limit) return 'the page stayed empty'
      if (waited >= DRAW_LIMIT_MS) return null
      await wait(DRAW_POLL_MS)
    }
    return null
  }

  const run = async (why?: string): Promise<void> => {
    if (busy) return
    busy = true
    try {
      let problem = why
      for (;;) {
        if (problem === undefined) {
          for (let i = 0; !win.isDestroyed(); i++) {
            died = null
            const deaths = opts.networkDeaths()
            const failure = (await tryLoad(deaths)) ?? (await blankReason(deaths))
            if (failure === null) return
            problem = failure
            if (i >= RETRY_DELAYS_MS.length) break
            console.warn(`[Vault window] page didn't load (${problem}); trying again`)
            await wait(RETRY_DELAYS_MS[i])
          }
        }
        if (win.isDestroyed() || !(await opts.giveUp(problem ?? 'unknown'))) return
        problem = undefined
      }
    } finally {
      busy = false
    }
  }

  win.webContents.on('render-process-gone', (_e, { reason }) => {
    if (reason === 'clean-exit' || win.isDestroyed()) return
    console.warn(`[Vault window] the page's process ended (${reason})`)
    const again = lastReload !== null && now() - lastReload < CRASH_WINDOW_MS
    lastReload = now()
    if (busy) {
      died = reason
      return
    }
    void run(again ? `the page's process ended (${reason})` : undefined)
  })

  return run()
}
