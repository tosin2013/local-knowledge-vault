/**
 * Offline smoke for the blank-window recovery (#439): retries, the limit, aborted
 * loads, giving up and starting over, a dead renderer, and a closed window.
 *
 *   npm run test:window-load
 */
import { CRASH_WINDOW_MS, DRAW_LIMIT_MS, DRAW_LIMIT_NETWORK_DIED_MS, DRAW_POLL_MS, LOAD_LIMIT_MS, RETRY_DELAYS_MS, hasDrawn, keepWindowLoaded } from '../electron/window-load'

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

const fail = (code: string, errno: number) => Object.assign(new Error(`${code} (${errno})`), { code, errno })
const FAILED = fail('ERR_FAILED', -2)
const tick = () => new Promise<void>((r) => setImmediate(r))

/** A window whose loads fail with the queued errors, then succeed (or always fail). */
function setup(errors: unknown[], o: { always?: unknown; answers?: boolean[]; hang?: (s: { loads: number }) => boolean; drawn?: (s: { loads: number; polls: number }) => boolean | null } = {}) {
  let gone: (e: unknown, d: { reason: string }) => void = () => undefined
  const s = { loads: 0, waits: [] as number[], gaveUp: [] as string[], destroyed: false, clock: 0, closeOnWait: false, polls: 0, deaths: 0, loadPolls: 0, onPoll: () => undefined as void }
  const done = keepWindowLoaded(
    { isDestroyed: () => s.destroyed, webContents: { on: (_n, l) => (gone = l) } },
    {
      load: async () => {
        s.loads++
        if (o.hang?.(s)) return new Promise<void>(() => undefined)
        if (o.always) throw o.always
        if (errors.length) throw errors.shift()
      },
      drawn: async () => {
        s.polls++
        s.onPoll()
        return o.drawn ? o.drawn(s) : true
      },
      networkDeaths: () => s.deaths,
      giveUp: async (why) => {
        s.gaveUp.push(why)
        return o.answers?.shift() ?? false
      },
      wait: async (ms) => {
        if (ms === DRAW_POLL_MS) {
          s.loadPolls++
          await tick()
        } else s.waits.push(ms)
        if (s.closeOnWait) s.destroyed = true
      },
      now: () => s.clock,
    }
  )
  const dieNow = (reason: string) => gone({}, { reason })
  return { s, done, dieNow, die: async (reason = 'crashed') => (gone({}, { reason }), tick()) }
}

async function main(): Promise<void> {
  const ok = setup([])
  await ok.done
  assert(ok.s.loads === 1 && !ok.s.waits.length && !ok.s.gaveUp.length, 'a good load happens once')

  const flaky = setup([FAILED])
  await flaky.done
  assert(flaky.s.loads === 2 && flaky.s.waits[0] === RETRY_DELAYS_MS[0], 'a rejected load (network service died) is retried')

  const aborted = setup([fail('ERR_ABORTED', -3)])
  await aborted.done
  assert(aborted.s.loads === 1 && !aborted.s.gaveUp.length, 'a load replaced by another navigation is left alone')

  const dead = setup([], { always: FAILED })
  await dead.done
  assert(dead.s.loads === RETRY_DELAYS_MS.length + 1, 'retries stop at the limit')
  assert(dead.s.waits.join() === RETRY_DELAYS_MS.join(), 'the waits grow')
  assert(dead.s.gaveUp.length === 1 && /ERR_FAILED/.test(dead.s.gaveUp[0]), 'giving up says why')

  const again = setup(Array(RETRY_DELAYS_MS.length + 1).fill(FAILED), { answers: [true] })
  await again.done
  assert(again.s.gaveUp.length === 1 && again.s.loads === RETRY_DELAYS_MS.length + 2, '“Try again” starts over')

  const crash = setup([])
  await crash.done
  await crash.die()
  assert(crash.s.loads === 2 && !crash.s.gaveUp.length, 'a dead renderer is loaded again')
  crash.s.clock += CRASH_WINDOW_MS - 1
  await crash.die('oom')
  assert(crash.s.loads === 2 && /oom/.test(crash.s.gaveUp[0] ?? ''), 'dying again soon asks instead of looping')
  crash.s.clock += CRASH_WINDOW_MS
  await crash.die()
  assert(crash.s.loads === 3, 'much later, it is loaded again')
  crash.s.clock += CRASH_WINDOW_MS
  await crash.die('clean-exit')
  assert(crash.s.loads === 3, 'a clean exit is left alone')
  crash.s.destroyed = true
  await crash.die()
  assert(crash.s.loads === 3, 'a closed window is left alone')

  const during = setup([FAILED])
  await during.die()
  await during.done
  assert(during.s.loads === 2, 'a renderer dying during a retry does not start a second one')

  const closing = setup([FAILED])
  closing.s.closeOnWait = true
  await closing.done
  assert(closing.s.loads === 1 && !closing.s.gaveUp.length, 'closing the window during a retry stops quietly')

  const polls = (ms: number) => ms / DRAW_POLL_MS + 1
  const slow = setup([], { drawn: (s) => s.polls > 8 })
  await slow.done
  assert(slow.s.loads === 1 && slow.s.polls === 9, 'a page that draws after a moment is not reloaded')

  const empty = setup([], { drawn: (s) => s.loads > 1 })
  await empty.done
  assert(empty.s.loads === 2 && empty.s.polls === polls(DRAW_LIMIT_MS) + 1, 'a page that stays empty is loaded again')

  const net = setup([], { drawn: (s) => s.loads > 1 })
  net.s.onPoll = () => void (net.s.deaths = 1)
  await net.done
  assert(net.s.loads === 2 && net.s.polls === polls(DRAW_LIMIT_NETWORK_DIED_MS) + 1, 'sooner when the network service died')

  const netDrawn = setup([])
  netDrawn.s.onPoll = () => void netDrawn.s.deaths++
  await netDrawn.done
  netDrawn.s.deaths++
  await tick()
  assert(netDrawn.s.loads === 1, 'a page that has drawn is never reloaded for a network service death')

  const never = setup([], { drawn: () => false })
  await never.done
  assert(never.s.loads === RETRY_DELAYS_MS.length + 1 && /stayed empty/.test(never.s.gaveUp[0] ?? ''), 'always empty: gives up and says why')

  const mute = setup([], { drawn: () => null })
  mute.s.onPoll = () => void (mute.s.deaths = 1)
  await mute.done
  assert(mute.s.loads === 1 && !mute.s.gaveUp.length, 'a page too busy to answer is left alone')

  const abortedEmpty = setup([fail('ERR_ABORTED', -3)], { drawn: (s) => s.loads > 1 })
  await abortedEmpty.done
  assert(abortedEmpty.s.loads === 2, 'an aborted load that leaves the page empty is loaded again')

  const crashEarly = setup([], { drawn: (s) => (s.loads > 1 ? true : null) })
  crashEarly.s.onPoll = () => {
    if (crashEarly.s.polls === 1) crashEarly.dieNow('crashed')
  }
  await crashEarly.done
  assert(crashEarly.s.loads === 2 && crashEarly.s.polls === 2, 'a renderer dying before it draws is loaded again at once')

  // Second page: slow to answer, then drawn. The first page's crash must not count against it.
  const recovered = setup([], { drawn: (s) => (s.polls >= 3 ? true : null) })
  recovered.s.onPoll = () => {
    if (recovered.s.polls === 1) recovered.dieNow('crashed')
  }
  await recovered.done
  assert(recovered.s.loads === 2 && recovered.s.polls === 3, 'a crash counts against its own load only')

  const hung = setup([], { hang: (s) => s.loads === 1 })
  hung.s.deaths = 1
  await hung.done
  assert(hung.s.loads === 2 && hung.s.loadPolls <= DRAW_LIMIT_NETWORK_DIED_MS / DRAW_POLL_MS + 2, 'a load that hangs after a network service death is tried again soon')

  const hungCrash = setup([], { hang: (s) => s.loads === 1 })
  hungCrash.dieNow('crashed')
  await hungCrash.done
  assert(hungCrash.s.loads === 2 && hungCrash.s.loadPolls <= DRAW_LIMIT_NETWORK_DIED_MS / DRAW_POLL_MS + 2, 'so is one that hangs after its renderer dies')

  const slowHang = setup([], { hang: (s) => s.loads === 1 })
  await slowHang.done
  assert(slowHang.s.loads === 2 && slowHang.s.loadPolls >= LOAD_LIMIT_MS / DRAW_POLL_MS, 'otherwise a load gets its full time first')

  const stuck = setup([], { hang: () => true })
  await stuck.done
  assert(/never finished/.test(stuck.s.gaveUp[0] ?? ''), 'always hanging: gives up and says why')

  const closed = setup([], { drawn: () => false })
  closed.s.closeOnWait = true
  await closed.done
  assert(closed.s.loads === 1 && !closed.s.gaveUp.length, 'closing an empty window stops quietly')

  assert((await hasDrawn({ executeJavaScript: async () => 1 })) === true, 'hasDrawn: drawn')
  assert((await hasDrawn({ executeJavaScript: async () => 0 })) === false, 'hasDrawn: empty')
  assert((await hasDrawn({ executeJavaScript: async () => Promise.reject(new Error('gone')) })) === null, 'hasDrawn: an error is not an answer')
  assert((await hasDrawn({ executeJavaScript: () => new Promise(() => undefined) })) === null, 'hasDrawn: no reply is not an answer')

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`)
  if (failed) process.exit(1)
}

void main()
