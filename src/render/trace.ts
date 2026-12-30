// Times of the start, for the developer tools of the browser and for tools/match/start.mjs.
const mark = 'arena '

/** Starts a clock and returns the function that stops it. */
export function clock(name: string): () => void {
  const start = performance.now()
  return () => { performance.measure(mark + name, { start }) }
}
/** Times a job from now until it is done. */
export async function timed<T>(name: string, job: Promise<T>): Promise<T> {
  const stop = clock(name)
  try { return await job } finally { stop() }
}
/** Adds a fact without a duration, such as the format of the textures. */
export function note(fact: string): void { clock(fact)() }
/** Everything measured so far, as one line per name in the order of the start. */
export function times(): string {
  return performance.getEntriesByType('measure').filter(({ name }) => name.startsWith(mark))
    .map(({ name, startTime, duration }) => `${name.slice(mark.length).padEnd(28)}${startTime.toFixed(0).padStart(7)} + ${duration.toFixed(0)}`).join('\n')
}
