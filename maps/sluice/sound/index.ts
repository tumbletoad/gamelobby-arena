import type { ArenaAudio, Loop } from '../../../src/audio/index.ts'
import type { Level } from '../../../src/map/contract.ts'
import type { ViewFrame } from '../../../src/map/view.ts'
import type { GameEvent } from '../../../src/sim/types.ts'
import { gearAt } from '../sim.ts'
import { followGate, gate, gatePlace } from '../gate.ts'
import { sea } from '../plan.ts'

const owners = ['idle', 'ember', 'tide']
/** The two halves are the same, turned around the middle of the hall. */
const both = (...list: readonly (readonly [number, number, number])[]) => list.flatMap(([x, y, z]) => [{ x, y, z }, { x: -x, y, z: -z }])

/** `still`: only kills count. The pumps stay shut and nothing speeds up, however long the round takes. Culverts, steel and sea sound as ever. */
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
  }))
  const scene = audio.scene([
    { id: 'lap', at: both([-15, sea, -21.8], [-22, sea, -21.8], [-30, sea, -21.8], [-38, sea, -21.8]), every: [2.2, 7], reach: 26 },
    { id: 'swell', at: both([-18, sea, -29], [-34, sea, -29]), every: [9, 26] },
    { id: 'gull', at: both([-12, 13, -34], [-34, 16, -36], [-44, 11, -30]), every: [16, 50], gain: .8 },
    { id: 'drip', at: both([-9, -3, -4], [-13, -3, -4], [-17, -3, -3], [-27, 1, 9], [-27, 2, 14.6]), every: [.9, 5], gain: .8, reach: 18 },
    { id: 'runoff', at: both([-15, -3.4, -4.6], [-27, -1, -6]), every: [8, 24], reach: 22 },
    { id: 'strain', at: both([-12.5, 7, -10], [-12, 7, 9], [-27, 6, 15.6], [-17.5, 2, 0]), every: [14, 42] },
  ])
  const leaf = followGate()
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
      const gain = cue === 'gate.hit' ? 3.35 : cue === 'gate.fall' ? 2.5 : 1.6
      audio.play(cue, { position: gatePlace(leaf.side, cue), gain, pitch })
    }
    const inside = Math.abs(self.x) < 14 && Math.abs(self.z) < 19
    // Reconstruct gear from the flood clock, even after a late join or
    // missed announcement. The pilot pipes stay in separate registers.
    const gear = !still && frame.phase === 'live' && !state.over ? gearAt(frame.tick, state.begun) : 0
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
    for (const c of chambers) c.flow?.stop()
    race?.stop()
    scene.stop()
  }
  return { update, event, dispose }
}
