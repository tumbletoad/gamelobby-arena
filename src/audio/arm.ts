import type { Vec } from '../sim/math.ts'
import type { ArenaAudio, Loop, Params } from './engine.ts'

/** Level in dB from one recorded weight of a blow to the next. */
const step = 2.5

/** The recording for a blow of this charge, from 0 to 1, and how to bend it. Three weights are recorded. Between them level and speed go on evenly. */
export function weight(force: number) {
  const f = Math.max(0, Math.min(1, force)) * 3, n = Math.min(2, Math.floor(f)), rest = f - n
  return { id: '.' + (n + 1), gain: 10 ** ((rest - .5) * step / 20), pitch: 1.05 - .1 * rest }
}

/** What one hears of an arm that charges. Call `update` once per picture. */
export function createArm(audio: Pick<ArenaAudio, 'play' | 'loop'>, owner: number) {
  const params: Params = { owner }
  let climb: Loop | undefined, hold: Loop | undefined
  /**
   * `force` is the charge from 0 to 1, or undefined while nothing charges. `strain` goes from 0 when it is full to 1 when it lets go by itself.
   * Without a place it is the listener's own.
   */
  function update(force: number | undefined, strain = 0, position?: Vec) {
    if (force === undefined) { stop(); return }
    const own = position ? 1 : .7
    params.position = position
    if (force < 1) {
      hold?.stop(); hold = undefined
      // An octave and a quarter, evenly for the ear. So half a charge is halfway up.
      params.pitch = .62 * 2.4 ** force
      params.gain = own * (.4 + .6 * force)
      climb ??= audio.loop('ram.charge', params)
      climb.update(params)
      return
    }
    // Whoever comes into view with a full charge has passed the mark before.
    if (climb) { climb.stop(); climb = undefined; audio.play('ram.full', { owner, position }) }
    params.pitch = 1 + .22 * strain
    params.gain = own * (.8 + .2 * strain)
    hold ??= audio.loop('ram.hold', params)
    hold.update(params)
  }
  function stop() {
    climb?.stop(); hold?.stop()
    climb = hold = undefined
  }
  return { update, stop }
}
export type Arm = ReturnType<typeof createArm>
