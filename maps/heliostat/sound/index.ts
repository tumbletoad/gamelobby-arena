import type { ArenaAudio, Loop } from '../../../src/audio/index.ts'
import type { Level } from '../../../src/map/contract.ts'
import type { ViewFrame } from '../../../src/map/view.ts'
import type { GameEvent } from '../../../src/sim/types.ts'
import { clock, CONTESTED, landing, lightAt } from '../sim.ts'

/** A duct breathes out about every four seconds, never in step with the others. The air is never quite still. */
const breath = (t: number, vent: number) => .06 + .94 * Math.sin(t * (.77 + .044 * vent) + 1.9 * vent + .8 * Math.sin(.13 * t + vent)) ** 2

/** `still`: only kills count. The light gives nothing then, so it does not hum and calls nobody. Wind, vents and hot metal sound as ever. */
export function createMachineSound(audio: ArenaAudio, level: Level, _team: number, still = false) {
  const vents: Loop[] = []
  for (const [name, mark] of Object.entries(level.marks)) {
    if (!name.startsWith('vent/')) continue
    const [x, y, z] = mark.at
    const position = { x, y: y + (mark.size?.[1] ?? 2) * .63, z }
    vents.push(audio.loop('thermal', { position, pitch: .91 + .052 * vents.length, gain: breath(0, vents.length) }))
  }
  const moving = level.movers.map(() => ({ yaw: NaN, loop: undefined as Loop | undefined }))
  const now = { x: 0, y: 0, z: 0, above: 0, moving: false }
  const air = { gain: 1 }
  let time = 0
  const shaft = { position: now, gain: 1, pitch: 1 }
  const frameSound = { position: { x: 0, y: 0, z: 0 }, gain: 0, pitch: 1 }
  const on = (above: number, ...names: string[]) => names.map(name => {
    const [x, y, z] = level.marks[name].at
    return { x, y: y + above, z }
  })
  // Beside the mast of a shutter, which turns with it.
  const by = (above: number, ...names: string[]) => on(above, ...names).map(p => ({ ...p, x: p.x + .7 }))
  const scene = audio.scene([
    { id: 'gust', at: on(4, 'mirror/0', 'mirror/2', 'mirror/3', 'mirror/4', 'mirror/5', 'station/lip', 'station/crown'), every: [8, 24] },
    { id: 'gust', pitch: .6, at: on(3, 'station/throat', 'track/draught top', 'track/tower/west'), every: [12, 34], reach: 24 },
    { id: 'tick', at: [...on(3, 'station/kiln', 'track/kiln/north', 'track/kiln/south', 'station/throat'), ...on(4, 'mirror/3', 'mirror/4', 'mirror/5')], every: [.7, 6], gain: .8, reach: 16 },
    { id: 'pop', at: [...on(5, 'station/kiln'), ...by(5, 'shutter/kiln 0', 'shutter/lip 1', 'shutter/throat 0', 'shutter/dish 1')], every: [14, 45] },
    { id: 'grit', at: [...on(.1, 'track/yard/west', 'track/lane', 'station/dish', 'station/lip'), ...by(.1, 'shutter/crown 0')], every: [7, 22], gain: .8, reach: 20 },
  ])
  let light: Loop | undefined

  function update(frame: ViewFrame) {
    time += frame.dt
    vents.forEach((vent, i) => { air.gain = breath(time, i); vent.update(air) })
    const { state, self, tick, machine, points } = frame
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
    scene.stop()
    for (const vent of vents) vent.stop()
    for (const m of moving) m.loop?.stop()
  }
  return { update, event, dispose }
}
