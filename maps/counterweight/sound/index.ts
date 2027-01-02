import type { ArenaAudio, Loop } from '../../../src/audio/index.ts'
import type { Level } from '../../../src/map/contract.ts'
import type { ViewFrame } from '../../../src/map/view.ts'
import { TICK } from '../../../src/sim/tuning.ts'
import type { GameEvent } from '../../../src/sim/types.ts'
import { clock, travel } from '../sim.ts'
import { water as flood, wheel, winch } from '../plan.ts'

export function createMachineSound(audio: ArenaAudio, level: Level, team: number) {
  const decks = ['ember', 'tide'].map(name => ({
    index: level.movers.findIndex(m => m.id === name + '/deck'),
    lastY: NaN, speed: 0, chain: undefined as Loop | undefined,
  }))
  const shaft = audio.loop('cw.shaft')
  const [x, bottom, z] = level.marks.sump.at
  const water = { position: { x, y: bottom, z }, gain: 0 }
  const link = { position: { x, y: bottom, z }, gain: 0, pitch: 1 }
  const pull = { position: { x: 0, y: winch + wheel.height, z: 0 }, gain: 0, pitch: 1 }
  let sump: Loop | undefined, rope: Loop | undefined

  function update(frame: ViewFrame) {
    const { state, machine, tick, dt } = frame
    const running = !state.over && !state.away && frame.phase === 'live'
    let speedUp = 0
    for (const deck of decks) {
      const pose = machine.poses[deck.index]
      if (!pose) continue
      // Smooth small steps of the simulation grid without a stationary
      // ratchet buzzing. Disregard jumps on a restart or first picture.
      const speed = (pose.y - deck.lastY) / Math.max(dt, .001)
      deck.lastY = pose.y
      if (!running || !(Math.abs(speed) < 5)) deck.speed = 0
      else deck.speed += Math.min(1, dt * 13) * (speed - deck.speed)
      const rate = Math.abs(deck.speed)
      speedUp = Math.max(speedUp, deck.speed)
      if (rate > .035) {
        link.position = pose
        link.gain = Math.min(.95, .18 + .52 * rate)
        link.pitch = (deck.speed > 0 ? 1 : .72) + .17 * rate
        deck.chain ??= audio.loop('cw.chain', link)
        deck.chain.update(link)
      } else if (deck.chain) { deck.chain.stop(); deck.chain = undefined }
    }
    // The pawl seats on the Ram. Take the pull and stop from this move's
    // clock so a late join, reversal or a second notch stays in time.
    const lifting = running && !state.fall && state.lift && state.from !== state.to &&
      state.left - clock.bite === state.rest - clock.rest
    if (lifting && tick >= state.left && tick < state.left + travel(state.to - state.from)) {
      // The strain is greatest as the rope bites, over the ringing of the Ram.
      pull.gain = Math.min(1, .44 + speedUp * .21) + 1.8 * Math.exp((state.left - tick) / (.35 * TICK))
      pull.pitch = Math.min(1.38, .77 + speedUp * .17)
      rope ??= audio.loop('cw.rope', pull)
      rope.update(pull)
    } else if (rope) {
      rope.stop()
      rope = undefined
      if (running && !state.fall) audio.play('cw.stop', { position: pull.position })
    }
    if (running && state.fall && tick >= state.fall + clock.flood) {
      water.position.y = machine.water[0]
      const height = Math.max(0, water.position.y - flood.dry)
      const rest = Math.max(0, Math.min(1, (flood.full - water.position.y) / .55))
      water.gain = .26 + rest * (.09 + .053 * height)
      sump ??= audio.loop('cw.sump', water)
      sump.update(water)
    } else if (sump) { sump.stop(); sump = undefined }
  }

  function event(e: GameEvent, frame: ViewFrame) {
    if (e.type !== 'map') return
    if (e.name === 'round') {
      audio.play(e.value < 0 ? 'cw.round.draw' : team < 0 || e.value === team ? 'cw.round.won' : 'cw.round.lost',
        { gain: frame.phase === 'over' ? .53 : 1 })
    } else if (e.name.startsWith('weight.')) {
      audio.play('cw.' + e.name, { position: e, pitch: 1.12 - .05 * e.value })
    } else if (e.name === 'brake') {
      // The tooth transmits through the entire frame. The rope and the
      // deck chains, in contrast, are heard at their actual positions.
      audio.play(e.value === 0 ? 'cw.brake.ember' : 'cw.brake.tide')
    } else if (e.name === 'creak' || e.name === 'drop') {
      audio.play('cw.' + e.name, { position: e, gain: e.name === 'drop' ? 1.68 : 1.36 })
    } else if (e.name === 'last') {
      audio.play('cw.last')
    } else if (e.name === 'bridge') {
      audio.play(e.value < 0 ? 'cw.bridge.open' : e.value === Math.max(0, team) ? 'cw.bridge.ours' : 'cw.bridge.theirs')
    }
  }

  function dispose() {
    for (const deck of decks) deck.chain?.stop()
    shaft.stop()
    rope?.stop()
    sump?.stop()
  }
  return { update, event, dispose }
}
