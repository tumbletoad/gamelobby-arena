// The same hits, breaks, kills and lives end in the same picture, in whatever order the word of them comes: the edge, the crosshair and the numbers beside the rivals.
// Of a number that is its total and its sign. It stands as high as the hit that was told first, so every hit here has the same height.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import { createRandom } from '../../src/sim/random.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import { Button, Tool, type GameEvent } from '../../src/sim/types.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient } from '../../src/net/client.ts'
import { play } from '../net/links.ts'
import { match } from '../net/match.ts'
import { course, degrees, put } from '../sim/yard.ts'
import { createCamera } from '../../src/client/camera.ts'
import type { World } from '../../src/sim/world.ts'
import { Page } from './page.ts'

type News = { type: 'hit' | 'death' | 'spawn'; tick: number; slot: number } & Record<string, unknown>
const STEP = 1 / TICK, marks = ['shield', 'hit', 'head', 'broke', 'kill']

/** A display that remembers every fade until somebody takes it away. */
function display(rivals = 3) {
  const root = new Page(), names = Array.from({ length: rivals + 1 }, (_, i) => 'P' + i), live = new Map<string, string[]>()
  const hud = createHud(root as never, { slots: names.map(name => ({ id: name, name, team: -1, bot: false })) as never, self: 0, colors: names.map(() => '#888'), teamNames: [], preferences: readPreferences({ damageNumbers: true }), sound: true })
  const watch = (id: string, node: object) => {
    const made: { look: string }[] = []
    live.set(id, [])
    const write = () => live.set(id, made.map(one => one.look))
    const cancel = (one: { look: string }) => { const at = made.indexOf(one); if (at >= 0) made.splice(at, 1); write() }
    Object.assign(node, {
      animate(frames: object, time: object) { const one = { look: JSON.stringify([frames, time]) }; made.push(one); write(); return { cancel: () => cancel(one) } },
      getAnimations: () => made.map(one => ({ cancel: () => cancel(one) })),
    })
  }
  const aim = root.all('hud')[0]!.querySelector('.aim'), rim = root.all('rim')[0]!, box = root.all('damage')[0]!
  for (const id of marks) watch(id, aim.querySelector('.' + id))
  watch('edge', rim)
  root.all('shard').forEach((node, i) => watch('shard' + i, node))
  const runners = names.map((_, slot) => Object.assign(createRunner(slot, -1), { alive: true, x: slot ? slot * 5 - 10 : 0, z: slot ? -10 : 0, eye: 1.62 }))
  const view = { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 100 * Math.PI / 180, zoom: 1 }
  const frame = (time: number, spawn: object | null = null) => ({ spawn, self: runners[0], runners, authorityAlive: true, dt: STEP, time, tick: Math.round(time * TICK), liveFrom: 0, overAt: 0, phase: 'live', space: { sees: () => true, glimpse: () => 0, water: () => -100 } }) as never
  const draw = (time: number) => hud.signs(undefined, view as never, frame(time), false, slot => [runners[slot]!.x, 1.2, runners[slot]!.z])
  for (let i = 0; i < 80; i++) draw(i * STEP)
  return {
    draw, tell(e: News, time: number, spawn?: object) { hud.event({ attacker: 0, cause: 'riveter', amount: 15, shield: false, broke: false, head: false, x: 0, y: 1.2, z: 0, vx: 0, vy: 0, vz: 0, feat: null, run: 1, yaw: 0, ...e } as unknown as GameEvent, frame(time, spawn)) },
    /** Of each mark the last fade that nobody took away, and the look of the edge. */
    signs: () => [...live].filter(([id]) => !id.startsWith('shard')).flatMap(([id, looks]) => looks.length ? [id + looks.at(-1)] : []).concat(live.get('edge')!.length ? ['held', 'broke', 'wet'].filter(name => rim.is(name)) : []),
    hear: (e: GameEvent, f: object) => hud.event(e, f as never),
    shards: () => [...live].filter(([id, looks]) => id.startsWith('shard') && looks.length).length,
    shows: () => marks.filter(id => live.get(id)!.length),
    list: () => root.all('feed')[0]!.children.map(line => line.textContent.replace(/\s+/g, ' ').trim()),
    numbers: () => box.children.filter(node => Number(node.style.opacity) > 0.05).map(node => `${node.children[0]!.className} ${node.children[0]!.textContent.trim()} ${node.style.transform}`).sort(),
  }
}

const at = (tick: number) => 10 + tick * STEP
/** Every piece of news as it happens, and the picture a moment after the last one. */
function inTime(news: News[], rivals?: number) {
  const seen = display(rivals)
  for (const e of news) { seen.tell(e, at(e.tick)); seen.draw(at(e.tick)) }
  return seen
}
const random = createRandom(4711), chance = (p: number) => random() < p, pick = <T>(all: readonly T[]) => all[Math.floor(random() * all.length)]!
function shuffled<T>(all: readonly T[]) { const out = [...all]; for (let i = out.length; i-- > 1;) { const k = Math.floor(random() * (i + 1)); [out[i], out[k]] = [out[k]!, out[i]!] } return out }

/** Hits of the own hands on three rivals and of them on oneself, with breaks and kills. `lives`: everybody may come back. */
function fight(steps: number, lives: boolean): News[] {
  const news: News[] = [], dead = [0, 0, 0, 0].map(() => -Infinity)
  let own = 0
  // Many of them lie in the same step or just a tenth of a second apart, where a rule could be undecided.
  for (let tick = 1000; tick < 1000 + steps; tick += pick(lives ? [0, 0, 1, 5, 6, 7, 11, 12, 13, 40] : [0, 0, 1, 1, 5, 6, 7])) {
    if (lives && chance(0.03) && tick > own + 60) { news.push({ type: 'spawn', tick, slot: 0 }); own = tick; continue }
    const mine = chance(0.7), rival = 1 + Math.floor(random() * 3)
    if (mine && tick <= dead[rival]! + (lives ? 2 * TICK : Infinity)) continue
    const broke = chance(0.25), shield = !broke && chance(0.4)
    news.push({ type: 'hit', tick, slot: mine ? rival : 0, attacker: mine ? 0 : rival, cause: mine || chance(0.8) ? pick(['riveter', 'arc', 'breaker']) : 'water', amount: pick([4, 8, 18, 18, 45]), broke, shield, head: !shield && chance(0.3) })
    if (mine && chance(0.15)) { news.push({ type: 'death', tick, slot: rival, attacker: pick([0, 0, 1 + rival % 3]), run: 1 + Math.floor(random() * 3) }); dead[rival] = tick }
  }
  return news
}
/** In what follows `show` says what is compared. The word of some comes again a moment later because it was lost at first. */
function everyOrder(news: News[], show: (d: ReturnType<typeof display>) => string[], later = 0) {
  const end = at(news.at(-1)!.tick), after = (d: ReturnType<typeof display>) => { if (later) d.draw(end + later); return show(d) }
  const right = after(inTime(news)), text = () => news.map(e => JSON.stringify(e)).join('\n')
  for (let i = 0; i < 4; i++) {
    const seen = display()
    for (const e of shuffled(news)) { seen.tell(e, end); if (chance(0.5)) seen.draw(end) }
    seen.draw(end)
    assert.deepEqual(after(seen), right, 'shuffled:\n' + text())
    const lossy = display(), way = news.map(e => ({ e, came: e.tick + (chance(0.3) ? 6 + Math.floor(random() * 12) : 0) })).sort((a, b) => a.came - b.came)
    for (const { e, came } of way) { lossy.tell(e, at(came)); lossy.draw(at(came)) }
    assert.deepEqual(after(lossy), right, 'lost at first:\n' + text())
  }
  return right
}

test('the edge and the crosshair end the same in every order, over several lives', () => {
  const ends = new Set<string>()
  for (let round = 0; round < 250; round++) for (const shown of everyOrder(fight(pick([20, 60, 500]), true), d => d.signs())) ends.add(/^\w+/.exec(shown)![0])
  assert.deepEqual([...ends].sort(), ['broke', 'edge', 'head', 'held', 'hit', 'kill', 'shield', 'wet'])
})

test('of more hits in one step than are kept the same one stays in every order', () => {
  const hits = Array.from({ length: 40 }, (_, i): News => ({ type: 'hit', tick: 1000, slot: 1, amount: 1 + i })), right = inTime(hits).signs()
  for (const news of [[...hits].reverse(), shuffled(hits), shuffled(hits)]) assert.deepEqual(inTime(news).signs(), right)
})

test('what broke in the last life leaves the gauge and the picture of this one alone', () => {
  /** A break, and then a new life at once as a new round gives it. `lost` packets are never sent again as they were, so what they told comes later. */
  const live = (lost: (step: number) => boolean, anew: (w: World) => void) => {
    const seat = display(1), camera = createCamera(0), news: [string, number][] = []
    let life = 0, flying = 0, roll = 0, whole = true
    play({
      map: course, steps: 700 + TICK, paths: [{ rtt: 90, held: step => lost(step) ? Infinity : 0 }, { rtt: 90 }],
      afterTick(w) {
        if (w.tick < 699) for (const slot of [0, 1]) put(w, slot, 0, 0.004, slot ? -6 : 0)
        // After the step, so the word of it goes out with the next one.
        if (w.tick === 699) { w.runners[0].safeLeft = 0; w.hurt(w.runners[0], vitals.shield, w.runners[1], 'riveter', 0, 0, 0, 1, 1, 1, 0) }
        if (w.tick === 703) anew(w)
      },
      picture(slot, f) {
        if (slot) return
        for (const e of f.events) { if (e.slot === 0 && ['hit', 'shield-break', 'spawn'].includes(e.type)) news.push([e.type, f.net.serverTick]); camera.event(e, true); seat.hear(e, f) }
        const view = camera.update(f, { yaw: 0, pitch: 0 }, readPreferences({}))
        if (f.events.some(e => e.type === 'spawn' && e.slot === 0) && f.net.serverTick > 700) life = f.net.serverTick
        if (life) { flying = Math.max(flying, seat.shards()); roll = Math.max(roll, Math.abs(view.roll)); whole &&= f.self.shield === vitals.shield }
      },
    })
    assert.ok(life && whole)
    return { flying, roll, news }
  }
  const spawn = (w: World) => w.spawn(w.runners[0]), round = (w: World) => w.restart(60)
  for (const [name, anew] of Object.entries({ spawn, round })) for (const [what, lost] of Object.entries({
    'in time': () => false, 'the break is lost': (step: number) => step >= 699 && step <= 702, 'both are lost': (step: number) => step >= 699 && step <= 706,
  })) {
    const { flying, roll, news } = live(lost, anew)
    assert.deepEqual([flying, roll], [0, 0], `${name}, ${what}: ${news.map(one => one.join(' ')).join(', ')}`)
  }
  // The display holds to it by itself.
  const seat = display(1), broke: News = { type: 'shield-break' as never, tick: 1000, slot: 0 }
  seat.tell(broke, at(1000)); assert.equal(seat.shards(), 5)
  seat.tell({ type: 'spawn', tick: 1004, slot: 0 }, at(1004), { yaw: 0, pitch: 0 }); assert.equal(seat.shards(), 0, 'what flies stops')
  seat.tell(broke, at(1020)); assert.equal(seat.shards(), 0, 'and a late one does not begin')
  seat.tell({ ...broke, tick: 1100 }, at(1100)); assert.equal(seat.shards(), 5)
})

test('what broke a rival in the last round does not reach the picture of this one', () => {
  for (const [what, lost] of Object.entries({ 'in time': () => false, 'the break is lost': (step: number) => step >= 837 && step <= 841, 'both are lost': (step: number) => step >= 837 && step <= 845 })) {
    const late: string[] = []
    let heard = 0
    play({
      map: course, steps: 841 + TICK, paths: [{ rtt: 90, held: step => lost(step) ? Infinity : 0 }, { rtt: 90 }, { rtt: 90 }],
      input: () => ({ take: () => ({ yaw: 0, pitch: 0, forward: 0, right: 0, tool: -1, buttons: 0 }) }) as never,
      afterTick(w) {
        if (w.tick < 837) for (const slot of [0, 1, 2]) put(w, slot, slot - 1, 0.004, slot ? -6 : 0)
        if (w.tick === 837) { w.runners[1].safeLeft = 0; w.hurt(w.runners[1], vitals.shield, w.runners[0], 'riveter', 0, 0, 0) }
        if (w.tick === 841) { w.restart(60); for (const slot of [0, 1, 2]) put(w, slot, slot - 1, 0.004, slot ? -6 : 0) }
      },
      picture(slot, f) { if (!slot) for (const e of f.events) if (e.slot === 1 && e.tick > 800 && (e.type === 'hit' || e.type === 'shield-break')) if (f.liveFrom > 800) late.push(e.type); else heard++ },
    })
    assert.deepEqual([late, heard], [[], what === 'in time' ? 2 : 0], what)
  }
})

test('what the own body did before a new life or a new round moves neither the camera nor the hands of this one', () => {
  const done = [{ type: 'land', speed: 9, surface: null }, { type: 'kick', nx: 1, nz: 0 }, { type: 'step', rise: 0.3 }, { type: 'fire', tool: 0, alt: false }, { type: 'throw' }] as const
  const anew = { spawn: (w: World) => w.spawn(w.runners[0]), round: (w: World) => w.restart(60) }
  // The word of the old deed can come after that of the start.
  for (const [name, begin] of Object.entries(anew)) for (const before of [0, 4]) for (const from of [0, 836, 838, 840, 842, 844]) for (const until of from ? [842, 846, 860] : [0]) {
    const camera = createCamera(0), old: string[] = [], fresh: string[] = []
    let life = false, most = 0
    play({
      map: course, steps: 841 + TICK, paths: [{ rtt: 90, held: step => step >= from && step <= until ? Infinity : 0 }],
      input: () => ({ take: () => ({ yaw: 0, pitch: 0, forward: 0, right: 0, tool: -1, buttons: 0 }) }) as never,
      afterTick(w) {
        const [self] = w.runners
        if (w.tick === 841 - before) for (const e of done) w.emit(self, e)
        if (w.tick === 841) { if (name === 'spawn') { self.alive = false; w.tally[0].deaths++ }; begin(w) }
        if (w.tick === 901) w.emit(self, done[0])
      },
      picture(_, f) {
        for (const e of f.events) camera.event(e, true)
        const view = camera.update(f, { yaw: 0, pitch: 0 }, readPreferences({}))
        life ||= f.tally[0].deaths > 0 || f.liveFrom > 800
        if (!life) return
        for (const e of f.events) if (done.some(one => one.type === e.type)) (e.tick > 841 ? fresh : old).push(e.type)
        if (!fresh.length) most = Math.max(most, Math.abs(view.roll), Math.abs(f.self.y + f.self.eye - view.y))
      },
    })
    assert.ok(life)
    const what = `${name}, ${before} steps before, packets ${from} to ${until} lost`
    assert.deepEqual([old, most < 1e-6, fresh], [[], true, ['land']], `${what}: ${most}`)
  }
})

test('a page that comes back right after a start draws nothing of the life before it, also when the first word of the start is lost', () => {
  const m = match(1), still = { take: () => ({ yaw: 0, pitch: 0, forward: 0, right: 0, tool: -1, buttons: 0 }) } as never
  for (const hidden of [0, 90, 200, 300]) for (const lost of [[], [842], [842, 844], [842, 844, 846]]) {
    const camera = createCamera(0), old: string[] = []
    let now = 0, most = 0, drawn = 0
    const client = createClient({ map: course, match: m, selfId: 'p0', send: bytes => host.input('p0', bytes, 0) })
    const host: ArenaAuthority = new ArenaAuthority(course, m, { update() {}, finish() {}, send(bytes) { if (!lost.includes(now)) client.receive(bytes, now * 1000 / TICK) } }), { world } = host, [self] = world.runners
    for (now = 1; now <= 900; now++) {
      host.tick(now)
      if (now === 837) world.emit(self, { type: 'land', speed: 9, surface: null })
      if (now === 841) { self.alive = false; world.tally[0].deaths++; world.spawn(self) }
      // A page that is put away draws nothing and sends nothing, and still hears the host.
      if (now % 2 || now > 842 - hidden && now < 844) continue
      const f = client.frame(now * 1000 / TICK, still)
      if (!f) continue
      for (const e of f.events) camera.event(e, true)
      const view = camera.update(f, { yaw: 0, pitch: 0 }, readPreferences({}))
      if (!f.tally[0].deaths) continue
      drawn++
      for (const e of f.events) if (e.type === 'land' && e.tick <= 841) old.push(e.type)
      most = Math.max(most, Math.abs(f.self.y + f.self.eye - view.y))
    }
    client.dispose(); host.dispose()
    assert.ok(drawn)
    assert.deepEqual([old, most < 1e-6], [[], true], `put away for ${hidden} steps, packets ${lost} lost: ${most}`)
  }
})

test('the numbers end the same in every order', () => {
  const ends = new Set<string>()
  // All within a quarter of a second, so that each number still stands 0.62 s after the last hit, and no sign is held any more.
  for (let round = 0; round < 250; round++) for (const shown of everyOrder(fight(30, false), d => d.numbers(), 0.62)) ends.add(shown.split(' ')[0]!)
  assert.deepEqual([...ends].sort(), ['body', 'broke', 'head', 'kill', 'shield'])
})

test('a hit right at the end of a break is newer, and one just before is not', () => {
  const broke: News = { type: 'hit', tick: 607, slot: 1, broke: true, cause: 'arc' }, burn = (tick: number): News => ({ type: 'hit', tick, slot: 1, amount: 4, cause: 'arc' })
  for (const [tick, marks] of [[618, ['broke']], [619, ['hit', 'broke']]] as const) for (const news of [[broke, burn(tick)], [burn(tick), broke]]) assert.deepEqual(inTime(news).shows(), marks)
  // The same at the edge of whoever is hit.
  const own = [broke, burn(619)].map(e => ({ ...e, slot: 0, attacker: 1 }))
  assert.deepEqual(inTime(own).signs(), inTime([...own].reverse()).signs())
  assert.ok(!inTime(own).signs().includes('broke'))
})

test('a kill takes no newer break on somebody else away, also when its word comes later', () => {
  const kill: News = { type: 'death', tick: 607, slot: 1, cause: 'arc' }, last: News = { type: 'hit', tick: 607, slot: 1, cause: 'arc', amount: 4 }, broke: News = { type: 'hit', tick: 613, slot: 2, broke: true, cause: 'arc' }
  for (const news of [[last, kill, broke], [broke, last, kill], [broke, kill, last]]) assert.deepEqual(inTime(news).shows(), ['broke', 'kill'])
  for (const news of [[last, kill], [kill, last]]) assert.deepEqual(inTime(news).shows(), ['kill'], 'the blow itself is older')
  assert.deepEqual(inTime([{ ...broke, tick: 606 }, kill]).shows(), ['kill'], 'an older one steps back')
})

test('the list of kills goes by the steps of the host, and within one by the order in which it tells them', () => {
  const falls: News[] = [[501, 1], [503, 2], [503, 3], [503, 1], [507, 2]].map(([tick, slot]) => ({ type: 'death', tick: tick!, slot: slot!, attacker: -1, cause: 'fall', run: 0 })), [one, two, three, four, five] = falls as [News, News, News, News, News]
  const list = (...news: News[]) => inTime(news).list().map(text => Number(text.at(-1)))
  assert.deepEqual(list(one, two), [1, 2])
  assert.deepEqual(list(two, one), [1, 2], 'the snapshot of the first was lost')
  for (const news of [[one, two, three, four], [two, one, three, four], [two, three, four, one]]) assert.deepEqual(list(...news), [2, 3, 1], 'it keeps the last three')
  assert.deepEqual(list(five, two, three), [2, 3, 2])
})

test('the word of an earlier death that comes after the first hits on the next life leaves only those', () => {
  const news: News[] = [{ type: 'hit', tick: 1000, slot: 1, amount: 20 }, { type: 'death', tick: 1010, slot: 1, attacker: 2 }, { type: 'hit', tick: 1060, slot: 1, amount: 15, shield: true }]
  const says = (list: News[]) => inTime(list).numbers().map(text => text.split(' ').slice(0, 2).join(' '))
  assert.deepEqual(says(news), ['shield 15'])
  assert.deepEqual(says([news[0]!, news[2]!, news[1]!]), ['shield 15'])
  assert.deepEqual(says([news[2]!, news[1]!, news[0]!]), ['shield 15'])
})

test('the Arc through the real line shows the same with and without the first packets', () => {
  /** Slot 0 burns slot 1. What the host sends in the steps of `lost` comes `held` steps later. */
  function burn(lost: (step: number) => boolean, held: number) {
    const seats = [0, 1].map(() => display(1)), host: GameEvent[] = []
    let fires = false
    play({
      map: course, steps: 600 + TICK, paths: [0, 1].map(() => ({ rtt: 90, every: 6, held: step => lost(step) ? held : 0 })),
      input: slot => ({ take: () => ({ yaw: slot ? degrees(180) : 0, pitch: 0, forward: 0, right: 0, tool: -1, buttons: !slot && fires ? Button.fire : 0 }) }) as never,
      afterTick(w) {
        fires = w.tick >= 600 && w.tick < 617
        host.push(...w.events.filter(e => e.type === 'hit').map(e => ({ ...e })))
        if (w.tick < 600) for (const slot of [0, 1]) put(w, slot, 0, 0.004, slot ? -6 : 0, { owned: 31, ammo: [0, 9, 99, 9, 9], tool: Tool.arc, toolNext: Tool.arc, toolWait: 0, shield: 8, shieldWait: vitals.wait, health: vitals.health })
      },
      picture(slot, f) { for (const e of f.events) if (e.type === 'hit') seats[slot]!.tell((slot ? { ...e, slot: 0, attacker: 1 } : e) as never, f.time) },
    })
    return { host: host.filter(e => e.type === 'hit'), shown: seats.map(seat => seat.signs()) }
  }
  const { host, shown } = burn(() => false, 0), broke = host.find(e => e.type === 'hit' && e.broke)!
  assert.ok(broke && host.some(e => e.tick === broke.tick + 12) && host.at(-1)!.tick === broke.tick + 12, host.map(e => e.tick - broke.tick).join())
  assert.ok(shown[0]!.some(text => text.startsWith('hit')) && shown[0]!.some(text => text.startsWith('broke')))
  // Each seat hears of every second step only.
  for (const held of [9, 14, 20, Infinity]) assert.deepEqual(burn(step => step === broke.tick || step === broke.tick + 1, held).shown, shown, `${held} steps later`)
})
