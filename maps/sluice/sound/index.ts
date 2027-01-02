import type { ArenaAudio, Loop } from '../../../src/audio/index.ts'
import type { Level } from '../../../src/map/contract.ts'
import type { ViewFrame } from '../../../src/map/view.ts'
import type { GameEvent } from '../../../src/sim/types.ts'
import { gearAt } from '../sim.ts'
import { followGate, gate, gatePlace } from '../gate.ts'

const owners = ['idle', 'ember', 'tide']

/** `still`: only kills count. The pumps stay shut and nothing speeds up, however long the round takes. Hall, culverts and sea sound as ever. */
export function createMachineSound(audio: ArenaAudio, level: Level, team: number, still = false) {
  function mark(name: string, above: number) {
    const [x, y, z] = level.marks[name].at
    return { x, y: y + above, z }
  }
  const pumps = [0, 1, 2].map(i => ({
    key: 'pump' + i, at: mark('pump/' + i, 1.2), owner: -2, loop: undefined as Loop | undefined,
    // Seconds since it opened. The host calls an opening only once no second blow can undo it, and until then the pump stays quiet.
    since: 0,
  }))
  const chambers = ['ember', 'tide'].map((name, i) => ({
    at: mark(name + '/chamber', 1), pool: level.water.findIndex(box => box.id === name + '/chamber'),
    flow: undefined as Loop | undefined,
    drops: audio.loop('culvert', { position: mark(name + '/slot', .9), pitch: i ? 1.081 : .963 }),
  }))
  const wind = audio.loop('sea')
  const leaf = followGate()
  const hall = audio.loop('hall', { position: mark('pump/0', 5) })
  const windLevel = { gain: 1 }
  const water = { position: chambers[0].at, gain: 1, pitch: 1 }
  const drive = { gain: 1, pitch: 1 }
  let race: Loop | undefined
  let direction = 0

  function update(frame: ViewFrame) {
    const { state, self } = frame
    // The final flood plays through the results. Stretch the chain runs
    // to the same travel times as the visible leaf, even after a retime.
    for (const cue of leaf.update(frame)) {
      const pitch = cue === 'gate.fall' ? 1.15 / (gate.hit - gate.fall) :
        cue === 'gate.rise' ? 2.75 / (gate.home - gate.rise) : 1
      // The chain has to carry over the winning horn, even from the far spawn.
      const gain = cue === 'gate.hit' ? 3.35 : cue === 'gate.fall' ? 2.26 : 1.18
      audio.play(cue, { position: gatePlace(leaf.side, cue), gain, pitch })
    }
    const inside = Math.abs(self.x) < 14 && Math.abs(self.z) < 19
    const tunnel = self.y < -1.6 && Math.abs(self.x) < 19
    audio.room(tunnel ? 'culvert' : inside ? 'hall' : 'open')
    windLevel.gain = tunnel ? .08 : inside ? .26 : .91
    wind.update(windLevel)
    // Reconstruct gear from the flood clock, even after a late join or
    // missed announcement. The pilot pipes stay in separate registers.
    const gear = !still && frame.phase === 'live' && !state.over ? gearAt(frame.tick, state.begun) : 0
    drive.pitch = 1 + .044 * gear
    drive.gain = state.over ? .49 : 1 + .08 * gear
    hall.update(drive)
    if (gear > 0) {
      drive.pitch = .92 + .16 * gear
      drive.gain = (inside ? .78 : .4) + .05 * gear
      race ??= audio.loop('race', drive)
      race.update(drive)
    } else if (race) { race.stop(); race = undefined }
    drive.pitch = 1 + .028 * gear
    drive.gain = state.over ? .36 : 1
    let push = 0
    for (let i = 0; i < pumps.length; i++) {
      const pump = pumps[i]
      const owner = state[pump.key]
      const opens = owner >= 0 && pump.owner === -1
      pump.since = opens ? pump.since + frame.dt : 0
      if (pump.owner !== owner && (!opens || pump.since > .5)) {
        pump.loop?.stop()
        pump.owner = owner
        pump.loop = audio.loop('pump.' + i + '.' + owners[owner + 1], { position: pump.at })
      }
      pump.loop?.update(drive)
      push += pump.owner === 0 ? 1 : pump.owner === 1 ? -1 : 0
    }
    const next = state.over ? -Math.sign(state.balance) : frame.phase === 'live' ? Math.sign(push) : 0
    for (let i = 0; i < chambers.length; i++) {
      const c = chambers[i]
      c.at.y = frame.machine.water[c.pool] + .1
      water.position = c.at
      water.gain = .43 + .16 * Math.abs(push)
      water.pitch = state.over ? 1.26 : 1 + .079 * gear
      if (next !== direction) {
        c.flow?.stop()
        c.flow = next ? audio.loop((i === 0) === (next < 0) ? 'rise' : 'drain', water) : undefined
      }
      c.flow?.update(water)
    }
    direction = next
    // The horn itself tells the outcome. Keep lead-change brass out of it.
    if (!still && frame.phase === 'live' && !state.over) audio.score(frame.tick, state.ends, 0)
  }

  function event(e: GameEvent, frame: ViewFrame) {
    if (e.type !== 'map') return
    if (e.name === 'horn') {
      leaf.horn(e.value)
      // A viewer has lost nothing.
      audio.play(team < 0 || e.value === team ? 'horn.won' : 'horn.lost')
      return
    }
    // A word that got lost comes later, and nothing fills or runs faster after the horn.
    if (frame.phase === 'over' || frame.state.over) return
    if (e.name === 'surge') audio.play('surge', { pitch: .95 + .05 * e.value })
    if (e.name === 'overtime') audio.play('overtime')
    if (e.name.startsWith('valve.')) {
      pumps[Number(e.name[6])].since = 1
      audio.play(e.name, { position: e, owner: e.slot })
    }
    if (e.name === 'flood') {
      const danger = team >= 0 && Math.sign(chambers[team].at.x) === Math.sign(e.x)
      audio.play('flood', { position: e, pitch: .79 + .003 * e.value, gain: danger ? 1.28 : .81 })
    }
  }

  function dispose() {
    for (const p of pumps) p.loop?.stop()
    for (const c of chambers) { c.drops.stop(); c.flow?.stop() }
    wind.stop()
    hall.stop()
    race?.stop()
  }
  return { update, event, dispose }
}
