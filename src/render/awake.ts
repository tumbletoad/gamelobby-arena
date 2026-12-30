/**
 * Runs a job of the start without waiting for the screen. three.js asks for the next picture tick when it waits for the card, and once for every 8 ms
 * that it compiles. Chrome gives a frame that nobody sees yet, such as a game behind the loading picture of the lobby, only one tick per second.
 * While the job runs, a tick comes as soon as the page is free. The page itself draws nothing during that time.
 */
export async function awake<T>(work: () => Promise<T>): Promise<T> {
  const ticks = globalThis.requestAnimationFrame
  const soon = (then: FrameRequestCallback) => setTimeout(() => then(performance.now()), 1) as unknown as number
  globalThis.requestAnimationFrame = soon
  try { return await work() } finally { if (globalThis.requestAnimationFrame === soon) globalThis.requestAnimationFrame = ticks }
}
