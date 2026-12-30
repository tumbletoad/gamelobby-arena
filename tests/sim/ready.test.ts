import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canFire, useHands, type Outside } from '../../src/sim/hands.ts'
import { copyRunner, createRunner, ramReady } from '../../src/sim/runner.ts'
import { createRandom } from '../../src/sim/random.ts'
import { ram, tools } from '../../src/sim/tuning.ts'
import { Button, Tool, toolNames, type Command, type Runner } from '../../src/sim/types.ts'
import { pitchDegrees, press, put, start } from './yard.ts'

const slow = [Tool.breaker, Tool.piledriver, Tool.plumbline] as number[]
/** Whether a trigger that is pulled now, after a release, fires in the next step. Asks the rules, on a copy. */
function fires(r: Runner): boolean {
  const copy = copyRunner(r, createRunner(r.slot, r.team))
  let fired = false
  const nothing = { space: { ray: (hit: { t: number }) => { hit.t = 1 }, sweep: (hit: { t: number }) => { hit.t = 1 } }, line() {}, launch() {}, detonate() {}, steers: () => true, shove: () => null, emit: (_: Runner, e: { type: string }) => { fired ||= e.type === 'fire' } }
  copy.blocked = 0
  useHands(copy, press({ buttons: Button.fire }), 0, nothing as unknown as Outside)
  return fired
}
/** A runner with every tool, looking a little down on a wide floor. */
function armed(tool: number) {
  const world = start(), r = put(world, 0, 0, 0, 0)
  r.owned = 31; r.tool = r.toolNext = tool
  toolNames.forEach((name, i) => { r.ammo[i] = 'ammo' in tools[name] ? (tools[name] as { ammo: number }).ammo : 0 })
  const step = (more: Partial<Command> = {}) => { world.step([press({ pitch: pitchDegrees(-20), ...more })]); return world.events.some(e => e.type === 'fire' && e.slot === 0) }
  return { world, r, step }
}

test('the sign says that a tool can fire exactly when pulling the trigger fires in the next step', () => {
  const random = createRandom(11), seen = { yes: 0, no: 0 }
  for (let game = 0; game < 12; game++) {
    const { r, step } = armed(game % 5)
    let buttons = 0, left = 0
    for (let i = 0; i < 2400; i++) {
      if (left-- <= 0) { left = Math.floor(random() * 90); const pick = random(); buttons = pick < 0.35 ? Button.fire : pick < 0.5 ? Button.alt : 0 }
      const tool = random() < 0.012 ? Math.floor(random() * 5) : -1
      if (random() < 0.002) r.ammo[r.tool] = 0
      if (r.alive) step({ buttons, tool })
      const said = canFire(r), held = slow.includes(r.tool) && buttons !== 0
      if (said || held) {
        // Between two shots of a burst the Riveter and the Arc keep the sign, for the 18 steps at most that the rules ask for.
        const gap = !slow.includes(r.tool) && r.ready[r.tool]! > 1
        assert.ok(gap ? r.ready[r.tool]! <= 18 : held || fires(r), `${toolNames[r.tool]} says yes and does not fire`)
      } else assert.equal(fires(r), false, `${toolNames[r.tool]} fires and says no`)
      seen[said ? 'yes' : 'no']++
    }
  }
  assert.ok(seen.yes > 2000 && seen.no > 2000, JSON.stringify(seen))
})

test('after a shot of a slow tool the sign comes back once, in the step before the next shot', () => {
  for (const [tool, button, wait] of [
    [Tool.breaker, Button.fire, tools.breaker.wait], [Tool.breaker, Button.alt, tools.breaker.alt.wait], [Tool.piledriver, Button.fire, tools.piledriver.wait], [Tool.plumbline, Button.fire, tools.plumbline.wait],
  ] as const) {
    const { r, step } = armed(tool)
    step()
    assert.ok(canFire(r))
    assert.ok(step({ buttons: button }))
    // An early click, short enough to be over. It fires nothing and changes nothing.
    for (let i = 1; i < wait - 1; i++) { assert.equal(step({ buttons: i > 40 && i < 50 ? button : 0 }), false); assert.equal(canFire(r), false, `${toolNames[tool]} after ${i} of ${wait} steps`) }
    step()
    assert.ok(canFire(r))
    assert.ok(step({ buttons: button }), 'and the first click fires')
  }
})

test('during a change the sign is away for as long as the hands are busy', () => {
  for (let tool = 0; tool < 5; tool++) {
    const { r, step } = armed(tool ? 0 : 1)
    step({ tool })
    assert.equal(r.tool, tool)
    for (let i = 1; i < tools.swap - 1; i++) { step(); assert.equal(canFire(r), false, `${toolNames[tool]} after ${i} steps`) }
    step()
    assert.ok(canFire(r))
    assert.ok(step({ buttons: Button.fire }))
  }
})

test('the sign never flickers while a trigger is held', () => {
  for (let tool = 0; tool < 5; tool++) {
    const { r, step } = armed(tool)
    step()
    let changes = 0, last = canFire(r), shots = 0
    for (let i = 0; i < 500 && (tool === Tool.riveter || r.ammo[tool]! > 1); i++) { shots += +step({ buttons: Button.fire }); if (canFire(r) !== last) { last = !last; changes++ } }
    assert.ok(shots > 1)
    assert.equal(changes, slow.includes(tool) ? 1 : 0, toolNames[tool])
  }
})

test('an empty tool, a taut line and a trigger held since the last life never say that they fire', () => {
  const empty = armed(Tool.piledriver)
  empty.r.ammo[Tool.piledriver] = 1
  assert.ok(empty.step({ buttons: Button.fire, pitch: pitchDegrees(60) }))
  for (let i = 0; i < tools.piledriver.wait + 30 && empty.r.tool === Tool.piledriver; i++) { empty.step(); if (empty.r.tool === Tool.piledriver) assert.equal(canFire(empty.r), false) }
  const line = armed(Tool.arc)
  line.r.tether = true
  assert.equal(canFire(line.r), false)
  const born = armed(Tool.riveter)
  born.r.blocked = Button.fire
  born.step({ buttons: Button.fire })
  assert.equal(canFire(born.r), false)
  born.step()
  assert.ok(canFire(born.r))
})

test('the sign of the Ram turns ready at the step in which an early press fires, and never at the press', () => {
  for (const early of [ram.buffer + 1, ram.buffer, 5, 1]) {
    const waits = armed(Tool.riveter), pressed = armed(Tool.riveter), fires = () => pressed.world.events.some(e => e.type === 'ram' && e.slot === 0)
    waits.step(); pressed.step()
    waits.step({ buttons: Button.ram }); pressed.step({ buttons: Button.ram })
    assert.ok(fires() && ramReady(pressed.r) === 0)
    let ready = 0, fired = 0
    for (let i = 1; i <= ram.wait + 5; i++) {
      waits.step(); pressed.step({ buttons: i === ram.wait - early ? Button.ram : 0 })
      if (!ready && ramReady(waits.r) === 1) ready = i
      if (!fired && fires()) fired = i
      // Until it fires, both signs show the same, so the press alone changes nothing.
      if (!fired) assert.equal(ramReady(pressed.r), ramReady(waits.r), `pressed ${early} steps early, after ${i}`)
    }
    assert.equal(ready, ram.wait)
    assert.equal(fired, early <= ram.buffer ? ready : 0, `pressed ${early} steps early`)
  }
})
