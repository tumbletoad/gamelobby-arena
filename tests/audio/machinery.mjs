// Short in-engine probes. The deliberately regular footsteps test masking
// during the second after the impact in the same take as the map.
import { TICK } from '../../src/sim/tuning.ts'
import { gate } from '../../maps/sluice/gate.ts'
import { full } from '../../maps/sluice/sim.ts'
import { clock } from '../../maps/counterweight/sim.ts'
import { head } from '../../maps/counterweight/plan.ts'

export function machineScene(scene, audio, rules, machine, place, self, dt) {
  const flood = scene.startsWith('gate')
  const x = { gateChamber: -27, gateHall: 0, gateWindow: 40 - gate.far, gateAway: 42, winch: -24, reverse: 24 }
  self.x = x[scene] ?? 4
  self.y = scene === 'stand' ? head : 0
  self.z = scene === 'gateChamber' ? 4.5 : 2
  const { state, teamPoints, points } = rules
  const view = { dt, machine, state, self, teamPoints, points, tick: 0, phase: 'live' }
  const fire = (name, value, y = 0, slot = -1) =>
    place.event({ type: 'map', name, value, slot, tick: view.tick, x: 0, y, z: 0 }, view)
  return n => {
    const t = n * dt
    view.tick = Math.round(t * TICK) + 1
    if (flood) {
      const elapsed = t - .5
      if (n === 15) {
        Object.assign(state, { over: view.tick, balance: -full, since: view.tick })
        fire('horn', 1)
      }
      if (elapsed >= gate.rise) view.phase = 'countdown'
      for (const s of [gate.rise, gate.rise + 1, gate.rise + 2, gate.rise + 3]) {
        if (n === Math.round((s + .5) / dt)) audio.play(s === gate.rise + 3 ? 'start' : 'countdown')
      }
      for (const delay of [.04, .39, .74, 1.09]) {
        if (n === Math.round((gate.hit + .5 + delay) / dt)) {
          audio.play('step.concrete', { position: { x: self.x + 4, y: .14, z: self.z - 5 }, gain: 1.15, owner: 1 })
        }
      }
    } else if (scene === 'winch' || scene === 'reverse') {
      state.begun = 1
      if (n === 15 || n === 120) {
        const slot = n === 15 ? 0 : 1
        rules.rammed(0, { slot, team: slot }, { tick: view.tick, announce: (name, value, x, y, z, owner) =>
          place.event({ type: 'map', name, value, x, y, z, slot: owner, tick: view.tick }, view) })
        audio.play('ram.target', { position: { x: 0, y: 1.2, z: 0 }, owner: slot })
      }
    } else if (scene === 'stand') {
      state.fall = 1
      view.tick += clock.under - TICK
      if (n === 30) { state.last = view.tick; fire('last', 0, head + 1) }
      if ([48, 69, 90, 111].includes(n)) fire('bridge', [0, -1, 1, 0][(n - 48) / 21], head + 1)
      if (n === 150) { state.over = view.tick; fire('round', 0, head + 8) }
    } else {
      if (n === 9) fire('creak', clock.notice / TICK, head + 8)
      if (n === 9 + Math.round(clock.notice / (TICK * dt))) {
        state.fall = view.tick
        fire('drop', 0, head + 8)
      }
    }
    rules.machine(view.tick, machine)
    audio.listener({ x: self.x, y: self.y + 1.62, z: self.z }, 0, 0)
    place.update(view)
  }
}
