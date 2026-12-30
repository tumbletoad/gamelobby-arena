/**
 * Runs a job of the start without waiting for the screen. three.js asks for the next picture tick when it waits for the card, and once for every 8 ms
 * that it compiles. Chrome gives a frame that nobody sees yet, such as a game behind the loading picture of the lobby, only one tick per second.
 * While the job runs, a tick comes as soon as the page is free. The page itself draws nothing during that time.
 */
export async function awake<T>(work: () => Promise<T>): Promise<T> {
  const ticks = globalThis.requestAnimationFrame, { port1, port2 } = new MessageChannel(), row: FrameRequestCallback[] = [], waiting = new WeakSet<FrameRequestCallback>()
  // A chain of timers gets 4 ms of rest before each one, which is half of the time that three.js works between two ticks. A message comes at once.
  port1.onmessage = () => row.shift()?.(performance.now())
  const soon = (then: FrameRequestCallback) => {
    // Who asks again with the same function waits for the card, and leaves it in peace for a moment.
    if (waiting.has(then)) return setTimeout(() => then(performance.now()), 4) as unknown as number
    waiting.add(then)
    row.push(then)
    port2.postMessage(0)
    return 0
  }
  globalThis.requestAnimationFrame = soon
  try { return await work() } finally {
    if (globalThis.requestAnimationFrame === soon) globalThis.requestAnimationFrame = ticks
    // What still waits for a tick gets one from the screen.
    port1.close()
    for (const then of row) ticks(then)
  }
}
