/** Milliseconds between two ticks without work in between. */
const REST = 4
/**
 * Runs a job of the start without waiting for the screen. three.js asks for the next picture tick when it waits for the card, and once for every 8 ms
 * that it compiles. Chrome gives a frame that nobody sees yet, such as a game behind the loading picture of the lobby, only one tick per second.
 * While the job runs, a tick comes as soon as the page is free, and after a short rest for those who only look whether something is done.
 * That is a message, because browsers hold back a timer that was set by another one. The page itself draws nothing during that time.
 */
export async function awake<T>(work: () => Promise<T>): Promise<T> {
  const ticks = globalThis.requestAnimationFrame, { port1: bell, port2: string } = new MessageChannel(), row: FrameRequestCallback[] = []
  let last = 0
  bell.onmessage = () => { last = performance.now(); row.shift()?.(last) }
  const ring = () => string.postMessage(0)
  const soon = (then: FrameRequestCallback) => {
    row.push(then)
    if (performance.now() - last < REST) setTimeout(ring, 1)
    else ring()
    return 0
  }
  globalThis.requestAnimationFrame = soon
  try { return await work() } finally {
    if (globalThis.requestAnimationFrame === soon) globalThis.requestAnimationFrame = ticks
    // Whoever still waits gets the tick of the screen.
    bell.close()
    for (const then of row) ticks(then)
  }
}
