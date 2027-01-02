// The sound of a returning shield draws air as long as the shield fills, and latches shut at its end.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAudio } from '../../src/audio/index.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { Space } from '../../src/sim/space.ts'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import { bank, Context, core, packed } from './context.ts'

const whole = { health: vitals.health, shield: vitals.shield, shieldReturning: false, water: 0, ramReady: true }
/** The step of the picture at which the sound was cut, or Infinity. `body` is what the page knows then. The host tells of the return at 0. */
async function cut(body: (step: number) => Partial<typeof whole>) {
  const context = new Context(), audio = createAudio(core, { context: context as never })
  await audio.ready
  audio.play('shield.return')
  for (let step = 0; step < 3 * TICK; step += 2) {
    context.currentTime = step / TICK
    audio.state({ ...whole, ...body(step) })
    // By itself it ends here, and nobody has to stop it.
    if (context.currentTime >= bank['shield.return']!.length) break
  }
  const [one, ...more] = context.of('shield.return')
  assert.ok(one && !more.length)
  return one.stopped === Infinity ? Infinity : Math.round(one.stopped * TICK)
}
/** The shield of somebody whose page is so many steps ahead of what the host told. */
const filling = (step: number, ahead: number) => { const shield = Math.min(vitals.shield, (step + ahead) * vitals.refill); return { shield, shieldReturning: shield < vitals.shield } }

test('the sound of a returning shield latches, also for somebody whose page is ahead of the host', async () => {
  for (const ahead of [0, 11, 22, 40]) assert.equal(await cut(step => filling(step, ahead)), Infinity, `${ahead} steps ahead`)
})

test('damage, a death and a new round still cut it short', async () => {
  const at = 120, soon = (step: number) => step >= at && step < at + 8
  for (const [what, then] of Object.entries({ damage: { shield: 40 }, 'damage that takes all': { shield: 0 }, death: { health: 0, shield: 0 }, 'a new round': {} })) {
    assert.ok(soon(await cut(step => step < at ? filling(step, 0) : then)), what)
  }
  // Right after the shield is full too, while the latch still sounds.
  const late = await cut(step => step < 246 ? filling(step, 0) : { shield: 80 })
  assert.ok(late >= 246 && late < 254, String(late))
})

test('the replay of a recorded match hears a shield return until it is full', async () => {
  Object.assign(globalThis, { window: {}, OfflineAudioContext: Context })
  // The recipe is plain JavaScript, without types.
  const { receive, render } = await import(`./${'replay'}.mjs`), { sim } = await import('../../maps/sluice/sim.ts')
  receive({ ...packed('core', 'assets/sound'), ...packed('sluice', 'maps/sluice/sound') })
  const rules = sim.rules({ settings: {}, slots: 1, level: sim.level, random: () => 0.5 } as never), space = new Space(sim.level)
  rules.machine(0, space.machine)
  const frames = Array.from({ length: 90 }, (_, n) => {
    const tick = n * TICK / 30, self = Object.assign(createRunner(0, -1), { alive: true, health: vitals.health, grounded: true, shieldWait: 0, shield: Math.min(vitals.shield, tick * vitals.refill) })
    return { tick, liveFrom: 0, overAt: 0, phase: 'live', outcome: null, runners: [self], projectiles: [], cues: [], machine: space.machine, state: rules.state, points: rules.points, teamPoints: rules.teamPoints,
      events: n ? [] : [{ type: 'shield-return', slot: 0, tick }] }
  })
  const before = Context.all.length
  await render({ scene: 'match', seconds: 3, frames, mapId: 'sluice' })
  const [one] = Context.all[before]!.of('shield.return')
  assert.ok(one)
  assert.ok(one.stopped > bank['shield.return']!.length, `cut after ${one.stopped} s`)
})
