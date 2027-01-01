// Springs that give the same result at every frame rate. They use the exact solution instead of small steps.
export interface Spring { x: number; v: number }
export const spring = (): Spring => ({ x: 0, v: 0 })

/** Critically damped, behind a goal that moves evenly from `from` to `to` during this frame. */
export function follow(s: Spring, from: number, to: number, rate: number, dt: number): void {
  if (dt <= 0) return
  const u = (to - from) / dt, late = 2 * u / rate
  const y = s.x - from + late, push = s.v - u + rate * y, e = Math.exp(-rate * dt), now = (y + push * dt) * e
  s.x = now + to - late
  s.v = push * e - rate * now + u
}

export const settle = (s: Spring, goal: number, rate: number, dt: number): void => follow(s, goal, goal, rate, dt)

/** Pushes a resting critically damped spring so hard that it reaches `peak`, after 1/rate seconds. */
export const push = (s: Spring, peak: number, rate: number): void => { s.v += peak * rate * Math.E }

/** Swings past its goal and comes to rest. `damping` is below 1. */
export function swing(s: Spring, goal: number, rate: number, damping: number, dt: number): void {
  const w = rate * Math.sqrt(1 - damping * damping), e = Math.exp(-damping * rate * dt), y = s.x - goal, c = Math.cos(w * dt), n = Math.sin(w * dt) / w
  const v = s.v
  s.x = goal + e * (y * c + (v + damping * rate * y) * n)
  s.v = e * (v * c - (rate * rate * y + damping * rate * v) * n)
}

/** Pushes a resting swing so hard that it reaches `peak`. */
export const nudge = (s: Spring, peak: number, rate: number, damping: number): void => { s.v += peak * rate * Math.exp(damping * Math.acos(damping) / Math.sqrt(1 - damping * damping)) }

export const clamp = (x: number, a: number, b: number): number => x < a ? a : x > b ? b : x
export const ramp = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
/** Bends towards a limit and never reaches it. */
export const soft = (x: number, most: number): number => most * Math.tanh(x / most)
