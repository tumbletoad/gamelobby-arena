// How the rig moves the body: feet that stay where they stand, a head where shots look for it, joints within their limits, and little time per frame.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RunnerRig } from '../../src/render/runner/index.ts'
import { anatomyOf, load } from './load.ts'
import { input, play, scenes, swimming } from './play.ts'
import { spin } from '../../src/render/runner/pose.ts'
import { lay } from '../../src/sim/shapes.ts'
import { move } from '../../src/sim/tuning.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { degrees, pitchDegrees, press, put, start } from '../sim/yard.ts'

const { source } = await load('runner'), anatomy = anatomyOf(source), id = (name: string) => anatomy.bones.id(name)
/** Place of a bone in the world. */
const where = (rig: RunnerRig, r: { x: number; y: number; z: number; yaw: number }, bone: number): [number, number, number] => {
  const x = rig.at[bone * 3], y = rig.at[bone * 3 + 1], z = rig.at[bone * 3 + 2], s = Math.sin(r.yaw), c = Math.cos(r.yaw)
  return [r.x + x * c + z * s, r.y + y, r.z + z * c - x * s]
}

for (const [name, speed, eye] of [['run', 8.1, 1.62], ['walk', 2.6, 1.62], ['low', 4, 0.82]] as const) test(`${name}: a foot that stands does not slide, whatever the way`, () => {
  const seen: string[] = []
  for (let way = 0; way < 360; way += 45) {
    const rig = new RunnerRig(anatomy), a = way * Math.PI / 180, r = input({ vx: Math.sin(a) * speed, vz: -Math.cos(a) * speed, eye })
    for (let i = 0; i < 60; i++) { r.x += r.vx / 60; r.z += r.vz / 60; rig.update(r, 1 / 60) }
    let slid = 0, stood = 0
    for (const toe of [id('toeR'), id('toeL')]) {
      const copy = { ...r }, path: [number, number, number][] = []
      for (let i = 0; i < 160; i++) { copy.x += r.vx / 120; copy.z += r.vz / 120; rig.update(copy, 1 / 120); path.push(where(rig, copy, toe)) }
      const floor = Math.min(...path.map(p => p[1]))
      assert.ok(floor > 0.026, `${way}: the ball of a foot sinks to ${(floor * 100).toFixed(1)} cm, it stands at 3.4`)
      for (let i = 1; i < path.length; i++) if (path[i][1] < floor + 0.0045 && path[i - 1][1] < floor + 0.0045) { slid += Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]); stood++ }
    }
    assert.ok(stood > 30, `${way}: a foot stands in ${stood} of 320 frames`)
    const rate = slid / stood * 120
    seen.push(`${way}: ${rate.toFixed(2)}`)
    assert.ok(rate < speed * 0.08, `${way} degrees: a standing foot slides at ${rate.toFixed(2)} m/s`)
  }
  console.log(`${name}: metres per second that a standing foot slides, by way: ${seen.join(', ')}`)
})

test('on a slope the helmet stays where shots look for it, and the feet reach down as far as the legs allow', () => {
  // The body of the simulation touches a slope with its lower edge, 0.4 m from the middle. So the floor lies deeper under it, by 19 cm here, and the body does not come down for it.
  const rise = Math.tan(25 * Math.PI / 180), long = Math.hypot(1, rise), seen: string[] = []
  for (const [name, vx, vz, eye, most] of [['standing', 0, 0, 1.62, 0.025], ['low', 0, 0, 0.82, 0.01], ['low up', 0, -4, 0.82, 0.01], ['walking up', 0, -2.6, 1.62, 0.015], ['walking down', 0, 2.6, 1.62, 0.015], ['up', 0, -8.1, 1.62, 0.04], ['down', 0, 8.1, 1.62, 0.015], ['along', 8.1, 0, 1.62, 0.04], ['across', 5.7, -5.7, 1.62, 0.065]] as const) for (const back of [false, true]) {
    const rig = new RunnerRig(anatomy), r = input({ vx, vz, eye, yaw: back ? Math.PI : 0 }), h = id('head'), middle = new Float64Array(3), place = [...lay(eye, 0, Math.min(1, Math.hypot(vx, vz) / move.run), 0, 0)]
    rig.ground = (_x, y, z, out) => { out.y = -z * rise; out.nx = 0; out.ny = 1 / long; out.nz = rise / long; return out.y - y < 0.55 && out.y - y > -0.6 }
    let least = 9, deep = 0, off = 0
    for (let i = 0; i < 180; i++) {
      r.x += r.vx / 60; r.z += r.vz / 60; r.y = -r.z * rise + 0.4 * rise
      rig.update(r, 1 / 60)
      if (i < 60) continue
      // The ball of a foot lies 31 mm above its sole. The lower one of the two stands.
      const over = [id('toeR'), id('toeL')].map(toe => { const [, y, z] = where(rig, r, toe); return (y + z * rise) / long - 0.031 })
      deep = Math.min(deep, ...over); least = Math.min(least, ...over)
      spin(middle, 0, rig.turn, h * 4, 0, 0.077, 0, rig.at[h * 3], rig.at[h * 3 + 1], rig.at[h * 3 + 2])
      off = Math.max(off, Math.hypot(middle[0]!, middle[1]! - eye - place[1]!, middle[2]! + place[0]!))
    }
    const what = `${name}${back ? ', facing the other way' : ''}`
    seen.push(`${what}: ${(least * 1000).toFixed(0)}`)
    assert.ok(off < 0.01, `${what}: the helmet is ${(off * 100).toFixed(1)} cm beside its place`)
    assert.ok(least < most, `${what}: no foot comes closer than ${(least * 1000).toFixed(0)} mm to the slope`)
    assert.ok(deep > -0.012, `${what}: a foot is ${(-deep * 1000).toFixed(0)} mm inside the slope`)
  }
  console.log('millimetres between a slope of 25 degrees and the foot that stands:', seen.join('; '))
})

test('the helmet is where shots look for the head', () => {
  let worst = 0, at = '', was = 0, since = 0
  for (const scene of [...scenes.filter(s => /^(aim|run|low|crouch|slide|hit|swim|tread)/.test(s.name)), ...swimming]) play(anatomy, scene, (rig, r, t) => {
    if (r.eye !== was) { was = r.eye; since = t }
    if (t - since < 0.25 || Math.abs(r.pitch) > 1) return
    // The middle of the helmet is 77 mm over the joint of the head. All of these look along -z.
    const h = id('head'), middle = new Float64Array(3), p = lay(r.eye, r.pitch, r.grounded ? Math.min(1, Math.hypot(r.vx, r.vz) / move.run) : 0, r.grounded ? 0 : 1, r.sliding ? 1 : 0)
    spin(middle, 0, rig.turn, h * 4, 0, 0.077, 0, rig.at[h * 3], rig.at[h * 3 + 1], rig.at[h * 3 + 2])
    const high = middle[1]! - r.eye - p[1]!, aside = Math.hypot(middle[0]!, middle[2]! + p[0]!), off = Math.hypot(high, aside)
    if (off > worst) { worst = off; at = `${scene.name} at ${t.toFixed(2)} s: ${(high * 100).toFixed(0)} cm up, ${(aside * 100).toFixed(0)} cm aside` }
  })
  console.log('the head is furthest off in', at)
  assert.ok(worst < 0.03, at)
})

test('no bone turns over within one frame', () => {
  const { bones } = anatomy, seen: string[] = []
  for (const scene of scenes) {
    let was: Float64Array | null = null, worst = 0, at = ''
    play(anatomy, scene, (rig, _, t) => {
      if (was) for (let b = 1; b < bones.count; b++) {
        // Fingers open and close as fast as they like.
        if (/^(index|middle|ring|thumb)/.test(bones.names[b])) continue
        const o = b * 4, d = was[o] * rig.turn[o] + was[o + 1] * rig.turn[o + 1] + was[o + 2] * rig.turn[o + 2] + was[o + 3] * rig.turn[o + 3], turned = 2 * Math.acos(Math.min(1, Math.abs(d))) * 180 / Math.PI
        if (turned > worst) { worst = turned; at = `${scene.name} at ${t.toFixed(2)} s: ${bones.names[b]} turns ${turned.toFixed(0)} degrees` }
      }
      was = Float64Array.from(rig.turn)
    })
    if (worst > 45) seen.push(at)
    assert.ok(worst < 75, at)
  }
  console.log('fast turns in one frame:', seen.join(', ') || 'none')
})

test('no leg turns over when the Arc lifts somebody out of a slide', () => {
  const { names } = anatomy.bones, legs = names.flatMap((name, i) => /^(thigh|shin)/.test(name) ? [i] : [])
  for (const pitch of [20, 30, 45]) {
    const world = start(), rig = new RunnerRig(anatomy), was = new Float64Array(rig.turn.length)
    world.step([])
    const r = put(world, 0, 10, 0, 0, { owned: 1 | 1 << Tool.arc, tool: Tool.arc, toolNext: Tool.arc })
    r.ammo[Tool.arc] = 140
    let hung = 0, most = 0
    for (let i = 0; i < 100 && hung < 5; i++) {
      world.step([press({ forward: 1, yaw: degrees(-90), pitch: pitchDegrees(pitch), tool: Tool.arc, buttons: (i > 60 ? Button.slide : 0) | (i > 88 ? Button.alt : 0) })])
      if (i % 2) continue
      rig.update({ ...r, yaw: r.yaw * ANGLE, pitch: r.pitch * ANGLE }, 1 / 60)
      const hangs = r.tether && !r.grounded, turned = Math.max(...legs.map(b => 2 * Math.acos(Math.min(1, Math.abs([0, 1, 2, 3].reduce((sum, k) => sum + was[b * 4 + k]! * rig.turn[b * 4 + k]!, 0)))) * 180 / Math.PI))
      if (hangs) { hung++; most = Math.max(most, turned) }
      was.set(rig.turn)
    }
    assert.equal(hung, 5, 'the Arc lifts')
    // Going into a slide turns them by up to 62.
    assert.ok(most < 70, `${most.toFixed(0)} degrees within one picture, looking ${pitch} degrees up`)
  }
})

test('a body falls once, lies flat and stays', () => {
  const { bones } = anatomy
  let latest = 0, highest = 0
  for (let way = 0; way < 12; way++) {
    const speed = way % 2 ? 9 : 3, low = way === 6 || way === 7, a = way * Math.PI / 4, rig = new RunnerRig(anatomy, way)
    const r = input({ vx: Math.sin(a) * speed, vz: Math.cos(a) * speed, sliding: low, eye: low ? 0.82 : 1.62 })
    for (let i = 0; i < 20; i++) rig.update(r, 1 / 60)
    r.alive = false
    rig.die(r.vx * 1.4, way > 8 ? 5 : way % 3 * 3, r.vz * 1.4)
    const path = Array.from({ length: 420 }, () => { rig.update(r, 1 / 60); return Float64Array.from(rig.at) }), end = path[419]
    let still = 419
    while (still > 0 && path[still - 1].every((v, i) => Math.abs(v - end[i]) < 0.005)) still--
    const top = Math.max(...['head', 'chest', 'pelvis', 'handR', 'handL', 'shinR', 'shinL', 'footR', 'footL'].map(n => end[bones.id(n) * 3 + 1]))
    latest = Math.max(latest, still / 60); highest = Math.max(highest, top)
    assert.ok(still < 3.2 * 60, `fall ${way} still moves after ${(still / 60).toFixed(1)} s`)
    assert.ok(top < 0.35, `fall ${way} ends with a limb ${(top * 100).toFixed(0)} cm up`)
  }
  console.log(`bodies lie still after ${latest.toFixed(1)} s at most, no joint higher than ${(highest * 100).toFixed(0)} cm`)
})

test('nothing is ever lost: every number stays finite, also over long pauses', () => {
  for (const scene of scenes) play(anatomy, scene, rig => { for (const v of rig.at) if (!Number.isFinite(v)) assert.fail(scene.name) })
  const rig = new RunnerRig(anatomy)
  for (const dt of [0, 1e-6, 0.25, 3, 1 / 60]) { rig.update(input({ vx: 9, yaw: 3 * dt }), dt); assert.ok(rig.at.every(Number.isFinite) && rig.turn.every(Number.isFinite), `a step of ${dt} s`) }
})

// How long it takes belongs to the computer. With BUDGETS=1, on one that is known, more than a millisecond is a fault.
test('twelve runners at once, and how long they take', () => {
  const crew = Array.from({ length: 12 }, (_, i) => ({ rig: new RunnerRig(anatomy, i), r: input({ vx: Math.sin(i) * 8, vz: Math.cos(i) * 8, tool: i % 5, eye: i % 4 ? 1.62 : 0.82 }) })), out = new Float32Array(anatomy.bones.count * 16), times: number[] = []
  for (let f = 0; f < 900; f++) {
    const start = performance.now()
    for (const { rig, r } of crew) { r.x += r.vx / 60; r.z += r.vz / 60; r.pitch = Math.sin(f / 30); rig.update(r, 1 / 60); rig.skin(out) }
    times.push(performance.now() - start)
  }
  // The best tenth tells what the code costs when nobody else uses the processor.
  times.splice(0, 300)
  times.sort((a, b) => a - b)
  const fast = times[60], middle = times[300]
  console.log(`twelve runners: ${fast.toFixed(2)} ms at best, ${middle.toFixed(2)} ms in the middle`)
  assert.ok(crew.every(({ rig }) => rig.at.every(Number.isFinite)) && out.every(Number.isFinite))
  if (process.env.BUDGETS) assert.ok(fast < 1, fast + ' ms')
})
