import type { ArenaAudio, Loop } from '../../../src/audio/index.ts'
import type { Level } from '../../../src/map/contract.ts'
import type { ViewFrame } from '../../../src/map/view.ts'
import type { GameEvent } from '../../../src/sim/types.ts'

const owners = ['idle', 'ember', 'tide']

export function createMachineSound(audio: ArenaAudio, level: Level, team: number) {
  function mark(name: string, above: number) {
    const [x, y, z] = level.marks[name].at
    return { x, y: y + above, z }
  }
  const pumps = [0, 1, 2].map(i => ({
    key: 'pump' + i, at: mark('pump/' + i, 1.2), owner: -2, loop: undefined as Loop | undefined,
  }))
  const chambers = ['ember', 'tide'].map(name => ({
    at: mark(name + '/chamber', 1), pool: level.water.findIndex(box => box.id === name + '/chamber'),
    flow: undefined as Loop | undefined,
    drops: audio.loop('culvert', { position: mark(name + '/slot', .9) }),
  }))
  const wind = audio.loop('sea')
  const hall = audio.loop('hall', { position: { x: 0, y: 6, z: 0 } })
  const windLevel = { gain: 1 }
  const water = { position: chambers[0].at, gain: 1 }
  let direction = 0

  function update(frame: ViewFrame) {
    const { state, self } = frame
    const inside = Math.abs(self.x) < 14 && Math.abs(self.z) < 19
    const tunnel = self.y < -1.6 && Math.abs(self.x) < 19
    audio.room(tunnel ? 'culvert' : inside ? 'hall' : 'open')
    windLevel.gain = tunnel ? .08 : inside ? .26 : .91
    wind.update(windLevel)
    let push = 0
    for (let i = 0; i < pumps.length; i++) {
      const pump = pumps[i]
      const owner = state[pump.key]
      if (pump.owner !== owner) {
        pump.loop?.stop()
        pump.owner = owner
        pump.loop = audio.loop('pump.' + i + '.' + owners[owner + 1], { position: pump.at })
      }
      push += owner === 0 ? 1 : owner === 1 ? -1 : 0
    }
    const next = frame.phase === 'live' ? Math.sign(push) : 0
    for (let i = 0; i < chambers.length; i++) {
      const c = chambers[i]
      c.at.y = frame.machine.water[c.pool] + .1
      water.position = c.at
      water.gain = .43 + .16 * Math.abs(push)
      if (next !== direction) {
        c.flow?.stop()
        c.flow = next ? audio.loop((i === 0) === (next < 0) ? 'rise' : 'drain', water) : undefined
      }
      c.flow?.update(water)
    }
    direction = next
    if (frame.phase === 'live') audio.score(frame.tick, state.ends, frame.teamPoints[team] - frame.teamPoints[1 - team])
  }

  function event(e: GameEvent, frame: ViewFrame) {
    if (e.type !== 'map' || frame.phase === 'over') return
    if (e.name.startsWith('valve.')) audio.play(e.name, { position: e, owner: e.slot })
    if (e.name === 'flood') {
      const danger = Math.sign(chambers[team].at.x) === Math.sign(e.x)
      audio.play('flood', { position: e, pitch: .79 + .003 * e.value, gain: danger ? 1.28 : .81 })
    }
  }

  function dispose() {
    for (const p of pumps) p.loop?.stop()
    for (const c of chambers) { c.drops.stop(); c.flow?.stop() }
    wind.stop()
    hall.stop()
  }
  return { update, event, dispose }
}
