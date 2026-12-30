import type { ArenaAudio, Loop } from '../../../src/audio/index.ts'
import type { Level } from '../../../src/map/contract.ts'
import type { ViewFrame } from '../../../src/map/view.ts'
import type { GameEvent } from '../../../src/sim/types.ts'

export function createMachineSound(audio: ArenaAudio, level: Level, team: number) {
  const decks = ['ember', 'tide'].map(name => ({
    index: level.movers.findIndex(m => m.id === name + '/deck'),
    lastY: NaN, speed: 0, chain: undefined as Loop | undefined,
  }))
  const shaft = audio.loop('cw.shaft')
  const [x, bottom, z] = level.marks.sump.at
  const water = { position: { x, y: bottom, z }, gain: 0 }
  const link = { position: { x, y: bottom, z }, gain: 0, pitch: 1 }
  let sump: Loop | undefined

  function update(frame: ViewFrame) {
    const { state, machine, tick, dt } = frame
    audio.room(frame.self.y < bottom + 1 ? 'culvert' : 'hall')
    const held = state.grip > 0 && tick >= state.grip && tick < state.held
    for (const deck of decks) {
      const pose = machine.poses[deck.index]
      if (!pose) continue
      // Smooth small steps of the simulation grid without a stationary
      // ratchet buzzing. Disregard jumps on a restart or first picture.
      const speed = (pose.y - deck.lastY) / Math.max(dt, .001)
      deck.lastY = pose.y
      if (held || state.over || frame.phase !== 'live' || !(Math.abs(speed) < 5)) deck.speed = 0
      else deck.speed += Math.min(1, dt * 13) * (speed - deck.speed)
      const rate = Math.abs(deck.speed)
      if (rate > .035) {
        link.position = pose
        link.gain = Math.min(.95, .18 + .52 * rate)
        link.pitch = (deck.speed > 0 ? 1 : .72) + .29 * rate
        deck.chain ??= audio.loop('cw.chain', link)
        deck.chain.update(link)
      } else if (deck.chain) { deck.chain.stop(); deck.chain = undefined }
    }
    if (state.fall && !state.over) {
      water.position.y = machine.water[0]
      water.gain = Math.min(1, .34 + .07 * Math.max(0, water.position.y - bottom))
      sump ??= audio.loop('cw.sump', water)
      sump.update(water)
    } else if (sump) { sump.stop(); sump = undefined }
  }

  function event(e: GameEvent, frame: ViewFrame) {
    if (e.type !== 'map') return
    if (e.name === 'round') {
      audio.play(e.value < 0 ? 'cw.round.draw' : e.value === team ? 'cw.round.won' : 'cw.round.lost',
        { gain: frame.phase === 'over' ? .53 : 1 })
    } else if (e.name.startsWith('weight.')) {
      audio.play('cw.' + e.name, { position: e, pitch: 1.12 - .05 * e.value })
    } else if (e.name === 'brake') {
      audio.play('cw.brake', { position: e, pitch: e.value === team ? 1.08 : .9 })
    } else if (e.name === 'creak' || e.name === 'drop' || e.name === 'release') {
      audio.play('cw.' + e.name, { position: e })
    }
  }

  function dispose() {
    for (const deck of decks) deck.chain?.stop()
    shaft.stop()
    sump?.stop()
  }
  return { update, event, dispose }
}
