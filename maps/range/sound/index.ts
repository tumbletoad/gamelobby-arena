import type { ArenaAudio, Loop } from '../../../src/audio/index.ts'
import type { ViewFrame } from '../../../src/map/view.ts'
import type { GameEvent } from '../../../src/sim/types.ts'
import { line, marks, sample, samples, shaft as rod, wheel, yard } from '../plan.ts'

/** The shaft is heard as long as it turns, so nobody has to look to know what the targets do. */
export function createMachineSound(audio: ArenaAudio) {
  const [x, y, z] = wheel.at, at = { x, y, z }, turning = { position: { x, y: 4, z: 0 }, gain: 0, pitch: 1 }
  let shaft: Loop | undefined
  const to = (x: number, y: number, z: number) => ({ x, y, z }), { west, east, north, south, wall } = yard
  const sand = sample.first - sample.wide * samples.indexOf('sand')
  // Fewer and quieter than on a map to fight on, because here one listens to the tools and to one's own steps.
  const scene = audio.scene([
    // The wind comes over the coping, and deeper through the hammer behind the north wall.
    { id: 'gust', pitch: .85, at: [to(west + 1, wall + 1, -6), to(west + 1, wall + 1, 14), to(east - 1, wall + 1, 6), to(0, wall + 1, south - 1)], every: [12, 36], gain: .6 },
    { id: 'gust', pitch: .55, at: to(-8, wall + 2, north + .5), every: [18, 50], gain: .7, reach: 40 },
    { id: 'strain', pitch: .7, at: to(-8, wall + 2, north + .5), every: [25, 80], gain: .6, reach: 40 },
    // The sheets on the roof of the works, and the bearings of the shaft in the sun.
    { id: 'pop', at: [to(east + .5, wall + 1, -9), to(east + .5, wall + 1, 11)], every: [25, 75], gain: .6 },
    { id: 'tick', at: marks.map(far => to(rod.x, rod.y + .3, line - far - 1)), every: [2, 12], gain: .42, reach: 14 },
    { id: 'grit', at: [to(west + 1.5, .1, sand), to(-4.5, .1, south - .6)], every: [12, 40], gain: .6, reach: 16 },
  ])
  return {
    /** `speed` of the shaft, 1 at full pace. */
    update(speed: number) {
      if (speed < 0.02) { shaft?.stop(); shaft = undefined; return }
      turning.gain = Math.min(1, speed)
      turning.pitch = 0.5 + speed / 2
      shaft ??= audio.loop('range.shaft', turning)
      shaft.update(turning)
    },
    event(e: GameEvent, _: ViewFrame) {
      if (e.type === 'map' && e.name === 'wheel') audio.play(e.value ? 'range.on' : 'range.off', { position: at })
    },
    dispose() { shaft?.stop(); scene.stop() },
  }
}
