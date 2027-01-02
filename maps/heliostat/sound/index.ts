import type { ArenaAudio, Loop } from '../../../src/audio/index.ts'
import type { Level } from '../../../src/map/contract.ts'
import type { ViewFrame } from '../../../src/map/view.ts'
import type { GameEvent } from '../../../src/sim/types.ts'
import { clock, CONTESTED, landing, lightAt } from '../sim.ts'

/** `still`: only kills count. The light gives nothing then, so it does not hum and calls nobody. Desert, vents and Kiln sound as ever. */
export function createMachineSound(audio: ArenaAudio, level: Level, _team: number, still = false) {
  const desert = audio.loop('desert')
  const vents: Loop[] = []
  for (const [name, mark] of Object.entries(level.marks)) {
    if (!name.startsWith('vent/')) continue
    const [x, y, z] = mark.at
    const position = { x, y: y + (mark.size?.[1] ?? 2) * .63, z }
    vents.push(audio.loop('thermal', { position, pitch: .91 + .052 * vents.length, gain: .57 }))
  }
  const moving = level.movers.map(() => ({ yaw: NaN, loop: undefined as Loop | undefined }))
  const now = { x: 0, y: 0, z: 0, above: 0, moving: false }
  const shaft = { position: now, gain: 1, pitch: 1 }
  const frameSound = { position: { x: 0, y: 0, z: 0 }, gain: 0, pitch: 1 }
  const [kx, , kz] = level.marks['station/kiln'].at
  const ticks = audio.loop('tick', { position: { x: kx, y: 3, z: kz } })
  let light: Loop | undefined

  function update(frame: ViewFrame) {
    const { state, self, tick, machine, points } = frame
    const kiln = (self.x - kx) ** 2 + (self.z - kz) ** 2 < 72
    audio.room(kiln || (self.y < 4 && Math.abs(self.x) < 6 && Math.abs(self.z) < 6) ? 'hall' : 'open')
    lightAt(state, tick, now)
    now.y += 1.75
    // At the start the light waits high up, then drops straight down.
    // Its moving pitch settles into the stationary beat as it seats.
    const fall = landing(state, tick) / clock.fall
    shaft.gain = frame.phase === 'over' ? .36 : frame.phase === 'countdown' ? .57 : now.moving ? 1.25 : 1
    shaft.pitch = fall > 0 ? 1 + .14 * fall : now.moving ? 1.14 :
      state.holder === CONTESTED ? .91 : state.holder >= 0 ? 1.055 : 1
    if (!still) light ??= audio.loop('light', shaft)
    light?.update(shaft)
    for (let i = 0; i < moving.length; i++) {
      const pose = machine.poses[i], sound = moving[i]
      const rate = Math.abs(pose.yaw - sound.yaw) / Math.max(.001, frame.dt)
      sound.yaw = pose.yaw
      const d2 = (self.x - pose.x) ** 2 + (self.z - pose.z) ** 2
      if (rate > .006 && d2 < 18 ** 2) {
        frameSound.position.x = pose.x
        frameSound.position.y = pose.y + 1.7
        frameSound.position.z = pose.z
        frameSound.pitch = .79 + .04 * (i % 5) + Math.min(.38, rate * .45)
        frameSound.gain = Math.min(.73, rate * 1.1) * (1 - d2 / 324)
        sound.loop ??= audio.loop('mirror', frameSound)
        sound.loop.update(frameSound)
      } else if (sound.loop) {
        sound.loop.stop()
        sound.loop = undefined
      }
    }
    // The core tells the score of a round of kills.
    if (frame.phase === 'live' && !still) {
      let other = 0
      for (let i = 0; i < points.length; i++) if (i !== self.slot) other = Math.max(other, points[i])
      // A viewer has no points, and hears nothing about a lead.
      audio.score(tick, state.end, (points[self.slot] ?? other) - other)
    }
  }

  function event(e: GameEvent, frame: ViewFrame) {
    if (e.type !== 'map') return
    if (e.name === 'down') {
      // The shutter opens for everyone, even when those five seconds
      // decide the match. The catch itself locates the fallen holder.
      audio.play('down', { gain: e.slot === frame.self.slot ? 1 : .82 })
      audio.play('down.catch', { position: { x: e.x, y: e.y + .6, z: e.z }, owner: e.slot })
      return
    }
    if (frame.phase === 'over') return
    if (e.name === 'arrive' && frame.state.from === frame.state.to) {
      // The first landing opens scoring for everybody. Later arrivals
      // keep the three local strokes at the station.
      audio.play('first.light', { gain: frame.state.holder === CONTESTED ? 1.4 : 1 })
    } else if (e.name === 'time' || e.name === 'last') {
      // Goals are whole tens, so whoever reached a five has five to go.
      audio.play(e.name, { pitch: e.value % 10 === 5 ? 1.19 : 1 })
    } else {
      audio.play(e.name, { position: { x: e.x, y: e.y + .6, z: e.z }, owner: e.slot })
    }
  }

  function dispose() {
    light?.stop()
    ticks.stop()
    desert.stop()
    for (const vent of vents) vent.stop()
    for (const m of moving) m.loop?.stop()
  }
  return { update, event, dispose }
}
