// The break of a shield through the real host, line and client to the edge of the picture and the crosshair, with the word of it lost, late and in time.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import type { Frame } from '../../src/net/client.ts'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import { Button, Tool, type GameEvent } from '../../src/sim/types.ts'
import { course, degrees, put } from '../sim/yard.ts'
import { play } from '../net/links.ts'
import type { Kit } from '../../src/render/effects/kit.ts'
import { Runners } from '../../src/render/effects/runners.ts'
import { Color, Vector3 } from 'three/webgpu'
import { Page } from './page.ts'

type Hit = Extract<GameEvent, { type: 'hit' }>
const SHOT = 600

/** The display of a seat. `edge` is what the edge showed at each hit, and `marks` what the crosshair did. */
function display(self: number) {
  const root = new Page(), slots = ['Me', 'Rival'].map(name => ({ id: name, name, team: -1, bot: false })), edge: string[] = [], marks: string[] = []
  const hud = createHud(root as never, { slots: slots as never, self, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({}), sound: true }), rim = root.all('rim')[0]!
  Object.assign(rim, { animate() { edge.push(['broke', 'held'].find(name => rim.is(name)) ?? 'red'); return { cancel() {} } } })
  for (const id of ['shield', 'hit', 'head', 'broke', 'kill']) Object.assign(root.all('hud')[0]!.querySelector('.aim').querySelector('.' + id), { animate() { marks.push(id); return { cancel() {} } } })
  return { hud, edge, marks }
}

/** How often the shooter's picture draws something for the hits on the other one. */
function wounds() {
  const seen = { drawn: 0, hit: (_e: Hit, _f: Frame) => {} }, draw = { add() { seen.drawn++ }, spray() { seen.drawn++ } }
  const effects = new Runners({ time: 1, wears: [0, 1].map(() => new Color()), eye: new Vector3(), options: { self: 0 }, floor: () => 0, away: () => 9, bits: draw, sprites: draw, rings: draw } as unknown as Kit)
  seen.hit = (e, f) => effects.hit(e, f)
  return seen
}

/** One shot of the Breaker from slot 0 into what is left of the shield of slot 1, who has more health than usual and lives through it. `held` is how much longer what the host sends in each step takes. */
function shoot(far: number, held: (step: number) => number) {
  const host: Hit[] = [], order: Hit[][] = [[], []], seats = [0, 1].map(display), blood = wounds()
  play({
    map: course, steps: SHOT + TICK, paths: [0, 1].map(() => ({ rtt: 90, every: 6, held })),
    input: slot => ({ take: () => ({ yaw: slot ? degrees(180) : 0, pitch: 0, forward: 0, right: 0, tool: -1, buttons: !slot && fires ? Button.fire : 0 }) }) as never,
    afterTick(w) {
      fires = w.tick >= SHOT && w.tick < SHOT + 20
      for (const e of w.events) if (e.type === 'hit') host.push({ ...e })
      if (w.tick < SHOT) for (const slot of [0, 1]) put(w, slot, 0, 0.004, slot ? -far : 0, { owned: 31, ammo: [0, 9, 9, 9, 9], tool: Tool.breaker, toolNext: Tool.breaker, toolWait: 0, shield: 18, shieldWait: vitals.wait, health: vitals.health * 3 })
    },
    picture(slot, f) { for (const e of f.events) { if (e.type === 'hit') { order[slot]!.push(e); if (!slot) blood.hit(e, f) } if (f.net.serverTick > SHOT) seats[slot]!.hud.event(e, f) } },
  })
  return { host, order, seats, drawn: blood.drawn }
}
let fires = false

test('a break shows at the edge and the crosshair, whether the word of it is in time, late or lost at first', () => {
  let split = 0, turned = 0
  for (const far of [3.5, 4.2, 4.78, 5.4, 6.1]) {
    const { host, drawn: inTime } = shoot(far, () => 0), broke = host.find(e => e.broke)!
    assert.ok(broke, `${far} m`)
    if (!host.some(e => e.tick > broke.tick)) continue
    split++
    // Each seat hears of every second step only, so what tells of the break leaves in this step or the next.
    for (const lost of [0, 9, 14, Infinity]) {
      const { order, drawn, seats: [shooter, victim] } = shoot(far, step => step === broke.tick || step === broke.tick + 1 && host.every(e => e.tick <= broke.tick || e.tick > step) ? lost : 0)
      for (const seat of [0, 1]) {
        assert.equal(order[seat]!.filter(e => e.broke).length, 1)
        if (!order[seat]![0]!.broke) turned++
      }
      const what = `${far} m, ${lost} steps late: `
      assert.equal(drawn, inTime, what + 'the wounds')
      assert.equal(victim!.edge.at(-1), 'broke', what + victim!.edge)
      assert.equal(shooter!.marks.at(-1), 'broke', what + shooter!.marks)
    }
  }
  assert.ok(split > 1 && turned > 1, `${split} shots land in more than one step, and ${turned} times the break came last`)
})
