import type { ArenaAudio, Loop } from '../../../src/audio/index.ts'
import type { ViewFrame } from '../../../src/map/view.ts'
import type { GameEvent } from '../../../src/sim/types.ts'
import { wheel } from '../plan.ts'

/** The shaft is heard as long as it turns, so nobody has to look to know what the targets do. */
export function createMachineSound(audio: ArenaAudio) {
  const [x, y, z] = wheel.at, at = { x, y, z }, turning = { position: { x, y: 4, z: 0 }, gain: 0, pitch: 1 }
  let shaft: Loop | undefined
  return {
    /** `speed` of the shaft, 1 at full pace. */
    update(speed: number, room: 'hall' | 'open') {
      audio.room(room)
      if (speed < 0.02) { shaft?.stop(); shaft = undefined; return }
      turning.gain = Math.min(1, speed)
      turning.pitch = 0.5 + speed / 2
      shaft ??= audio.loop('range.shaft', turning)
      shaft.update(turning)
    },
    event(e: GameEvent, _: ViewFrame) {
      if (e.type === 'map' && e.name === 'wheel') audio.play(e.value ? 'range.on' : 'range.off', { position: at })
    },
    dispose() { shaft?.stop() },
  }
}
