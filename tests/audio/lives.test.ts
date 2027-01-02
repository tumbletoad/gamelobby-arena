// A near miss belongs to the life in which the shot was fired. The news of a death, a return or a new round can be lost on its way, so this runs
// through the real host and the real client, and each packet around such a change is lost once.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHearing, lifeOf, type HearingView } from '../../src/audio/index.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient } from '../../src/net/client.ts'
import type { GameEvent, Runner } from '../../src/sim/types.ts'
import { Tool } from '../../src/sim/types.ts'
import { idle } from '../../src/sim/runner.ts'
import { TICK } from '../../src/sim/tuning.ts'
import type { World } from '../../src/sim/world.ts'
import { match } from '../net/match.ts'
import { course, plainRules } from '../sim/yard.ts'

type Bare<E> = E extends GameEvent ? Omit<E, 'tick' | 'slot'> : never
type Emit = { emit(r: Runner, e: Bare<GameEvent>): void }
/** What happens in the steps after the start of a scene, and the near misses that have to be heard. A number is a shot past the head in that step. */
interface Scene { shots: number[]; heard: number[]; maybe?: number[]; at?: Record<number, (w: World) => void>; asleep?: [number, number] }
const die = (w: World) => { w.kill(w.runners[0], w.runners[2], 'riveter'); w.runners[0].respawnLeft = 10 }
const scenes: Record<string, Scene> = {
  'nothing happens': { shots: [0], heard: [0] },
  // The own death is told at once, and a shot only when the others are shown in that step. A short link can be faster than three steps.
  'a death three steps later': { shots: [0, 9, 60], heard: [60], maybe: [0], at: { 3: die } },
  'a death twelve steps later': { shots: [0, 60], heard: [60], maybe: [0], at: { 12: die } },
  'a death in the same step': { shots: [0, 60], heard: [60], at: { 0: die } },
  'a new round': { shots: [0, 70], heard: [70], maybe: [0], at: { 3: w => w.restart(20) } },
  'a life that nobody saw': { shots: [0, 30, 90], heard: [90], at: { 3: die, 40: die }, asleep: [-2, 70] },
  'a charge of the same shooter bursts as the shot passes': { shots: [0], heard: [0], at: { 0: w => hurt(w, 'charge') } },
  'a rod through somebody else': { shots: [], heard: [], at: { 0(w) {
    fire(w, 0, Tool.plumbline, 2)
    hurt(w, 'plumbline')
  } } },
}
/** The place tells which shot it was. */
const side = (step: number) => 1 + step / 128
function fire(w: World, step: number, tool: number = Tool.riveter, victim = -1) {
  const [self, by] = w.runners, y = self.y + 1.6, z = self.z + side(step);
  (w as unknown as Emit).emit(by, { type: 'shot', tool, x: self.x - 20, y, z, tx: self.x + 20, ty: y, tz: z, surface: null, victim, nx: 0, ny: 0, nz: 0 })
}

function hurt(w: World, cause: 'charge' | 'plumbline') {
  const [self, by] = w.runners;
  (w as unknown as Emit).emit(self, { type: 'hit', cause, amount: 20, attacker: by.slot, broke: false, head: false, shield: true, x: self.x, y: self.y + 1, z: self.z })
}

/** Plays all scenes one after the other, `gap` steps apart. In each the packet of the step `lost` or the one after never arrives. A seat gets one in two steps. */
function play(fps: number, rtt: number, lost: number) {
  const gap = 160, names = Object.keys(scenes), m = match(3), packets: { at: number; run: () => void }[] = []
  let now = 0, from = Infinity, step = -Infinity, scene: Scene | undefined, origin = 0
  const heard: Record<string, { step: number; fine: boolean }[]> = Object.fromEntries(names.map(name => [name, []]))
  const map = { ...course, rules: (options: Parameters<typeof plainRules>[0]) => ({ ...plainRules(options), step(w: World) {
    from = Math.min(from, w.tick + 60)
    const [self, by, other] = w.runners
    by.x = other.x = self.x + 5; by.y = other.y = self.y; by.z = self.z + 3; other.z = self.z - 3
    locate()
    if (scene?.shots.includes(step)) fire(w, step)
    scene?.at?.[step]?.(w)
  } }) }
  function locate() {
    const t = game.world.tick - from, n = Math.floor((t + 40) / gap)
    scene = t >= -40 ? scenes[names[n]] : undefined
    step = t - n * gap
  }
  const game: ArenaAuthority = new ArenaAuthority(map, m, {
    send(data, id) {
      if (id !== 'p0') return
      locate()
      if (!scene || (step !== lost && step !== lost + 1)) packets.push({ at: now + rtt / 2, run: () => client.receive(data, now) })
    }, update() {}, finish() {},
  })
  const client = createClient({ match: m, selfId: 'p0', map, send: data => packets.push({ at: now + rtt / 2, run: () => game.input('p0', data, rtt) }) })
  const ears: HearingView = { self: 0, runners: [] }
  let name = '', life = -2
  /** The life in which the shots of a scene were fired, as the host knows it. */
  const fired = new Map<string, number>(), truth = () => {
    const w = game.world
    return w.runners[0].alive ? w.liveFrom * 4096 + w.tally[0].deaths : -1
  }
  const hearing = createHearing({ loop: () => ({ update() {}, stop() {} }), play(id, params) {
    if (!id.startsWith('miss.')) return
    const shot = Math.round((params!.position!.z - ears.ear!.z - 1) * 128)
    heard[name].push({ step: shot, fine: fired.get(name + shot) === life })
  } })
  const controls = { take: () => idle(1, 0, 0) }
  for (let tick = 1, picture = 1, before = 0; ;) {
    now = Math.min(tick * 1000 / TICK, picture * 1000 / fps)
    packets.sort((a, b) => a.at - b.at)
    while (packets.length && packets[0].at <= now) packets.shift()!.run()
    if (now === tick * 1000 / TICK) {
      const was = truth()
      game.tick(tick++)
      locate()
      if (tick > from + names.length * gap) break
      if (scene?.shots.includes(step)) fired.set(names[Math.floor((game.world.tick - from + 40) / gap)] + step, was)
      origin = game.world.tick
    }
    if (now < picture * 1000 / fps - 1e-9) continue
    picture++
    locate()
    if (scene?.asleep && step > scene.asleep[0] && step < scene.asleep[1]) continue
    const f = client.frame(now, controls)
    if (!f || !scene) { before = now; continue }
    name = names[Math.floor((origin - from + 40) / gap)]
    Object.assign(ears, { runners: f.runners, tick: f.tick, news: f.net.serverTick, life: life = lifeOf(f, 0), ear: { x: f.self.x, y: f.self.y + f.self.eye, z: f.self.z } })
    for (const event of f.events) hearing.hear(event, ears)
    hearing.frame(ears, (now - before) / 1000)
    before = now
  }
  client.dispose(); game.dispose()
  return heard
}

for (const fps of [20, 30, 60, 144]) test(`a near miss keeps to the life it passed whichever packet is lost, at ${fps} pictures a second`, () => {
  for (const rtt of [0, 100]) for (let lost = -4; lost <= 52; lost += 2) {
    for (const [name, misses] of Object.entries(play(fps, rtt, lost))) {
      const { heard, maybe = [] } = scenes[name], where = `${name}, ${rtt} ms, step ${lost} lost`
      const steps = misses.map(miss => miss.step)
      for (const step of heard) assert.equal(steps.filter(s => s === step).length, 1, `${where}: the shot of step ${step} is heard once, not ${steps}`)
      for (const { step, fine } of misses) assert.ok(fine && (heard.includes(step) || maybe.includes(step)), `${where}: heard the shot of step ${step}`)
      assert.equal(new Set(steps).size, steps.length, where)
    }
  }
})
