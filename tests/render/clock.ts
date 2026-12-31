// The one clock of a page in a test: pictures, timers and `performance.now`. It only moves when the test moves it, or a millisecond with every turn of the
// program while somebody waits. So a test sees the same on every computer, however fast that is. Import it before anything that keeps a timer of its own.
import { test as run, type TestContext } from 'node:test'
import type { Engine } from '../../src/render/engine.ts'

/** Milliseconds between two ticks of the screen. */
export const TICK = 1000 / 60
interface Job { at: number; every: number; work(now: number): void }
const jobs = new Map<number, Job>(), turn = () => new Promise<void>(done => { setImmediate(done) }), real = { clearTimeout }
/** Those who let the clock go on by itself. */
const pumps = new Set<object>()
let now = 0, names = 0, going = false

const plan = (at: number, work: (now: number) => void, every = 0) => { jobs.set(++names, { at, every, work }); return names }
const timer = (name: number) => ({ name, unref() { return this }, ref() { return this }, [Symbol.toPrimitive]: () => name })
const drop = (which: any) => { if (which == null) return; const name = typeof which === 'number' ? which : which.name; if (name === undefined) real.clearTimeout(which); else jobs.delete(name) }
Object.assign(globalThis, {
  setTimeout: (work: (...what: unknown[]) => void, ms = 0, ...what: unknown[]) => timer(plan(now + Math.max(1, +ms || 0), () => work(...what))),
  setInterval: (work: (...what: unknown[]) => void, ms = 0, ...what: unknown[]) => timer(plan(now + Math.max(1, +ms || 0), () => work(...what), Math.max(1, +ms || 0))),
  clearTimeout: drop, clearInterval: drop,
  requestAnimationFrame: (work: FrameRequestCallback) => plan((Math.floor(now / TICK + 1e-6) + 1) * TICK, work),
  cancelAnimationFrame: (name: number) => { jobs.delete(name) },
})
performance.now = () => now

/** Goes to that moment. What is due on the way happens in its order. */
function go(to: number): boolean {
  let first: [number, Job] | undefined
  for (const one of jobs) if (one[1].at <= to && (!first || one[1].at < first[1].at)) first = one
  if (!first) { now = to; return false }
  const [name, job] = first
  now = Math.max(now, job.at)
  if (job.every) job.at = now + job.every
  else jobs.delete(name)
  job.work(now)
  return true
}
/** Moves the clock by hand. Before it moves, and after everything that happens, the page has a turn for its promises and messages. */
export async function pass(ms: number): Promise<void> {
  const to = now + ms
  do await turn(); while (go(to))
  await turn()
}
/** Something that takes no time, like the answer of a card. */
export const spend = (ms: number): void => { now += ms }
/** Lets the clock go on by itself until the job is done. */
export async function during<T>(job: Promise<T>): Promise<T> {
  const stop = goes()
  try { return await job } finally { stop() }
}
/** Lets the clock go on by itself, until the function that comes back is called. Several who wait share it. */
export function goes(): () => void {
  const pump = {}
  pumps.add(pump)
  if (!going) { going = true; setImmediate(step) }
  return () => { pumps.delete(pump) }
}
function step(): void {
  if (pumps.size === 0) { going = false; return }
  setImmediate(step)
  for (const to = now + 1; go(to););
}
/** Ends an engine and waits until three.js has given everything back, which takes it a while. */
export async function finish(engine: Engine): Promise<void> {
  const inner = engine as unknown as { end: () => void }, { end } = inner
  const gone = new Promise<void>(done => { inner.end = () => { end(); done() } })
  engine.dispose()
  await during(gone)
}
/** A test that ends by itself when nothing happens any more. That limit alone goes by the clock on the wall. */
export const test = (name: string, work: (t: TestContext) => Promise<void> | void, timeout = 60_000): void => { void run(name, { timeout }, t => {
  // Whatever ran out of time still waits, and would keep the clock going for ever.
  t.after(() => { pumps.clear() })
  return work(t)
}) }
