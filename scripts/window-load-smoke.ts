/**
 * Offline smoke for the blank-window recovery (#439): retries, the limit, aborted
 * loads, giving up and starting over, a dead renderer, and a closed window.
 *
 *   npm run test:window-load
 */
import { CRASH_WINDOW_MS, RETRY_DELAYS_MS, keepWindowLoaded } from '../electron/window-load'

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
function setup(errors: unknown[], o: { always?: unknown; answers?: boolean[] } = {}) {
  let gone: (e: unknown, d: { reason: string }) => void = () => undefined
  const s = { loads: 0, waits: [] as number[], gaveUp: [] as string[], destroyed: false, clock: 0, closeOnWait: false }
  const done = keepWindowLoaded(
    { isDestroyed: () => s.destroyed, webContents: { on: (_n, l) => (gone = l) } },
    {
      load: async () => {
        s.loads++
        if (o.always) throw o.always
        if (errors.length) throw errors.shift()
      },
      giveUp: async (why) => {
        s.gaveUp.push(why)
        return o.answers?.shift() ?? false
      },
      wait: async (ms) => {
        s.waits.push(ms)
        if (s.closeOnWait) s.destroyed = true
      },
      now: () => s.clock,
    }
  )
  return { s, done, die: async (reason = 'crashed') => (gone({}, { reason }), tick()) }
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

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`)
  if (failed) process.exit(1)
}

void main()
