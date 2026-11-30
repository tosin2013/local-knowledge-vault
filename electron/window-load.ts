/**
 * Keep the main window from staying blank (#439). Electron's network service can
 * die while a page loads, e.g. around the macOS keychain prompt at startup. Then
 * `did-fail-load` never fires: only the promise from loadURL/loadFile rejects, so
 * that is what decides a retry. A renderer that dies is loaded again once.
 */

/** Waits between attempts to load the page. */
export const RETRY_DELAYS_MS = [250, 1000, 3000]
/** A renderer that dies again this soon after a reload is not reloaded again. */
export const CRASH_WINDOW_MS = 60_000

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

/** Load the page, retrying failures. Resolves when the first load has succeeded or been given up on. */
export function keepWindowLoaded(win: LoadableWindow, opts: KeepLoadedOptions): Promise<void> {
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const now = opts.now ?? Date.now
  let busy = false
  let lastReload: number | null = null

  const run = async (why?: string): Promise<void> => {
    if (busy) return
    busy = true
    try {
      let problem = why
      for (;;) {
        if (problem === undefined) {
          for (let i = 0; !win.isDestroyed(); i++) {
            try {
              await opts.load()
              return
            } catch (err) {
              if (isAborted(err)) return
              problem = err instanceof Error ? err.message : String(err)
            }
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
    void run(again ? `the page's process ended (${reason})` : undefined)
  })

  return run()
}
