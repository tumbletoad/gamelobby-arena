import type { Frame } from '../net/client.ts'

/**
 * The own computer guesses a death by a fall, the machine or the own blast before the host says so, and may be wrong. Until the host confirms it, everything but
 * the camera gets the runner of the last living picture. So the weapon, the numbers, the marks and the sounds change once and only for a real death. A frame
 * without such a guess comes back as it is.
 */
export function createSteady(): (frame: Frame) => Frame {
  const still = {} as Frame, runners: Frame['runners'] = []
  // The runner of a frame is made for that frame alone, so it can stay without a copy.
  let last: Frame['self'] | null = null
  return frame => {
    const { self } = frame
    if (self.alive || !frame.authorityAlive) { last = self.alive ? self : null; return frame }
    if (!last) return frame
    // The hand goes on turning.
    last.yaw = self.yaw; last.pitch = self.pitch
    runners.length = 0
    for (const r of frame.runners) runners.push(r.slot === self.slot ? last : r)
    Object.assign(still, frame).self = last
    still.runners = runners
    return still
  }
}
