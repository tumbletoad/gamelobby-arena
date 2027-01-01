// Times the graphics card for our own measurements. The game never asks a card how long something takes, because some drivers handle that badly. So this
// hangs itself on an engine from outside. `clock` uses nothing around it: `fight.mjs` hands its text to the page of a match.
import type { Engine } from '../../src/render/engine.ts'

export interface Clock {
  /** Times whole pictures, for `gpu`. */
  whole: boolean
  /** Times every part of a picture apart instead, for `parts`. */
  apart: boolean
  /** Milliseconds of the card for a picture, smoothed. Null where the browser hides it. */
  gpu: number | null
  parts: Record<string, number>
}

export function clock(engine: Engine): Clock {
  const inner = engine as any, { draw } = inner, clock: Clock = { whole: false, apart: false, gpu: null, parts: {} }
  /** The renderer whose answer is on its way. A lost device never gives one, and its successor has another renderer. */
  let asked: unknown = null
  const smooth = (before: number | null | undefined, now: number) => before == null ? now : before + (now - before) * 0.1
  /** The timer ends whatever happens in between. */
  const timed = (work: () => void, tell: (ms: number) => void, done = () => {}) => {
    const { backend } = inner.renderer, timer = backend.beginTimer()
    try { work() } finally { void backend.endTimer(timer).then((result: { delta: number } | null) => { done(); if (result) tell(result.delta) }, done) }
  }
  inner.graph.measure = (name: string, part: () => void) => clock.apart ? timed(part, ms => { clock.parts[name] = smooth(clock.parts[name], ms) }) : part()
  inner.draw = (...what: unknown[]) => {
    const { renderer } = inner, work = () => draw.apply(inner, what)
    if (!clock.whole || clock.apart || asked === renderer) return work()
    asked = renderer
    timed(work, ms => { clock.gpu = smooth(clock.gpu, ms) }, () => { if (asked === renderer) asked = null })
  }
  return clock
}
