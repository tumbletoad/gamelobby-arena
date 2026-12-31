// Times of the start, for the developer tools of the browser and for tools/match/start.mjs.
const mark = 'arena '

/** Starts a clock and returns the function that stops it. */
export function clock(name: string): () => void {
  const start = performance.now()
  return () => { performance.measure(mark + name, { start }) }
}

/** Seconds between two looks at what is under way, and how many looks without a sign of life are a standstill. */
const LOOK = 1, STILL = 10
/** What is under way, with the look at which it began. */
const open = new Set<{ name: string; since: number }>()
let watch: ReturnType<typeof setInterval> | undefined, looks = 0, still = 0

/** Names what is stuck, once for each standstill. It counts looks and not the clock, because a page that slept or was held did not wait. */
function look(): void {
  looks++
  if (++still === STILL) console.warn(`Nothing got done for ${STILL * LOOK} s. Under way: ${[...open].map(({ name, since }) => `${name} for ${(looks - since) * LOOK} s`).join(', ')}`)
}
/** Something went on. */
export function alive(what: string): void {
  if (still >= STILL) console.warn(`It goes on after ${still * LOOK} s: ${what}`)
  still = 0
}
/** Times a job from now until it is done, and says so when it is stuck. */
export async function timed<T>(name: string, job: Promise<T>): Promise<T> {
  const stop = clock(name), phase = { name, since: looks }
  alive(name)
  open.add(phase)
  watch ??= setInterval(look, LOOK * 1000)
  try { return await job } finally {
    stop()
    open.delete(phase)
    alive(name)
    if (!open.size) { clearInterval(watch); watch = undefined }
  }
}
/** Nobody waits any more for what is under way. */
export function forget(): void {
  open.clear()
  clearInterval(watch)
  watch = undefined
}
/** Adds a fact without a duration, such as the format of the textures. */
export function note(fact: string): void { clock(fact)() }
/** Everything measured so far, as one line per name in the order of the start. */
export function times(): string {
  return performance.getEntriesByType('measure').filter(({ name }) => name.startsWith(mark))
    .map(({ name, startTime, duration }) => `${name.slice(mark.length).padEnd(28)}${startTime.toFixed(0).padStart(7)} + ${duration.toFixed(0)}`).join('\n')
}
