import type { Vec } from '../sim/math.ts'
import type { SoundCue } from '../net/cues.ts'
import { flight, rolls } from '../sim/projectiles.ts'
import { DT, move, steps, TICK, tools } from '../sim/tuning.ts'
import { Blocks, createTrace, type Surface } from '../sim/solids.ts'
import type { Space } from '../sim/space.ts'
import { Button, Tool, toolNames, type GameEvent, type Projectile, type Runner } from '../sim/types.ts'
import type { ArenaAudio, Loop, Params, Somebody } from './engine.ts'

type HeardRunner = Pick<Runner, 'slot' | 'alive' | 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'eye' | 'yaw' | 'pitch' |
  'grounded' | 'sliding' | 'water' | 'tether'> & {
    surface?: Surface | null
    team?: number
    tool?: number
    held?: number
  }

export interface HearingView {
  self: number
  /** Where the listener is. Without it everything sounds near. */
  ear?: Readonly<Vec>
  body?: Pick<Runner, 'alive' | 'team' | 'tool' | 'ready' | 'ammo' | 'toolWait'>
  runners: readonly HeardRunner[]
  items?: readonly Vec[]
  projectiles?: readonly Projectile[]
  /** The walls, with their moving parts where this picture has them. Nobody tells of the pellets of the Breaker, so they are looked for here. */
  space?: Pick<Space, 'ray'>
  /** The step that this picture shows of the listener. It stands still when nobody confirms it any more. */
  tick?: number
  /** The step of the last snapshot that arrived. The shown moment of the others creeps on without one. */
  news?: number
  /** The step at which its round begins. */
  round?: number
  /** Which life of the listener that snapshot shows, from `lifeOf`. */
  life?: number
}

/**
 * Another number is another life, and below zero there is none. A life ends with a death or a new round. The news of either can be lost on its way,
 * and every snapshot holds both.
 */
export const lifeOf = (f: { authorityAlive: boolean; liveFrom: number; tally: readonly { deaths: number }[] }, slot: number) =>
  f.authorityAlive ? f.liveFrom * 4096 + f.tally[slot].deaths : -1

interface Stride {
  x: number
  z: number
  distance: number
  right: boolean
  last: number
  /** The same for all sounds of this runner. Those that still ring when the runner is gone keep it. */
  body: Somebody
  beamLeft: number
  beam?: Loop
  tether?: Loop
  grind?: Loop
  /** The floor that `grind` plays. */
  ground: string
  /** Floor of the last contact, which is also the one that a jump leaves. */
  floor: string
  swam: boolean
  zoom: boolean
  detonating: boolean
}

type Flown = Pick<Projectile, 'owner' | 'age' | 'bounces' | 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz'>
/** Where a pellet meets a wall, and at which age in steps. */
interface Wall extends Vec { age: number; surface?: Surface | null }
/** A pellet of the Breaker. It turns at one wall and ends at the next. `told` counts which of the two were heard, `gone` the seconds without it, and `ahead` is its next wall once somebody looked. */
interface Pellet extends Flown { told: number; last: number; gone: number; ahead?: Wall | null }

/** From this distance a report is another sound: no mechanics, more weight. */
const far = 30
/** A shot that passes the ear within this distance is felt as a near miss. */
const miss = 2.4
/** A charge and a disc sound as they were recorded when they meet a wall at this speed, in m/s straight into it. */
const hard = { charge: 12, puck: 18 }
/** Pellets of one shot that meet walls within so many metres and seconds are one sound. */
const together = 3, soon = .06
/** News that arrived this many seconds ago says nothing about now. */
const old = .1

export function hitPitch(amount: number) {
  return amount < 25 ? .86 : amount < 60 ? 1.07 : 1.34
}
/** Everybody hears the landing of a plain jump all the time, 7 m/s: about as loud as a step. Down from a kerb it is soft. */
export function landingGain(speed: number, own: boolean) {
  const load = Math.min(1, Math.max(0, speed) / 16)
  return (.3 + .8 * load ** .8) * (own ? .62 : 1)
}

const surface = (r?: HeardRunner) => r?.water ? 'water' : r?.surface ?? 'concrete'
const none: readonly Projectile[] = []
function anchor(r: HeardRunner, lift: number) {
  return { x: r.x, y: r.y + lift, z: r.z }
}

/** Call hear for each new prediction or authoritative event, then frame once per picture. */
export function createHearing(audio: Pick<ArenaAudio, 'play' | 'loop'>) {
  const strides = new Map<number, Stride>()
  const flights = new Map<number, { sound: Loop; last: number }>()
  const pellets = new Map<number, Pellet>(), trace = createTrace()
  const glimpses: { sound: Loop; left: number; at: SoundCue }[] = []
  const velocity = { x: 0, y: 0, z: 0 }
  const hand = { x: 0, y: 0, z: 0 }
  const moving: Params = { velocity }
  const runnerLoop: Params = {}
  const hip = { x: 0, y: 0, z: 0 }
  const skid: Params = {}
  let sequence = 0, damage = 0, head = false, rush: Loop | undefined
  const wind = { gain: 1, pitch: 1 }
  let lastTool = -1, lastWait = 0
  let splashAge = Infinity
  let ear: Readonly<Vec> | undefined
  let random = 7919
  const struck: number[] = []
  /** The last rebounds that people unseen left behind: where, in which direction, and the seconds since. */
  const rebounds: { x: number; z: number; angle: number; calm: number }[] = []
  /** Rods that hit the listener lately, and shots of this picture that passed close by. */
  const taken: number[] = [], passing: { shot: number; id: string; params: Params }[] = []
  /** The life that the last picture showed, and the step of the snapshot that showed it first. Whatever was fired up to then passed an earlier one. */
  let life: number | undefined, since = -1, round: number | undefined
  const here = { top: 0, still: 0 }, there = { top: 0, still: 0 }

  /** No two contacts run at quite the same speed, besides the takes that the engine turns through. */
  function loose(width: number) {
    random = Math.imul(random, 1664525) + 1013904223 >>> 0
    return 1 + (random / 2147483648 - 1) * width
  }
  /** Nobody fires twice in one step. */
  const shotOf = (slot: number, tick: number) => tick * 16 + slot
  /** Whether `shown` stands still for too long to let a lasting sound go on. Only whole steps count: a picture shows wavering parts of one that nobody confirms. */
  function silent(clock: typeof here, shown: number | undefined, dt: number) {
    if (shown === undefined) return false
    const moment = Math.floor(shown)
    // News may have come early in a long picture, as in a tab that slept: what it does not cover was silence.
    // Further back is another match or a clock set right.
    if (moment > clock.top || moment < clock.top - steps(.1)) {
      clock.still = Math.max(0, dt - Math.abs(moment - clock.top) / TICK)
      clock.top = moment
    } else clock.still += dt
    return clock.still > old
  }
  const away = (p: Vec) => ear ? Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z) : 0
  function report(id: string, p?: Vec) {
    if (!p || away(p) < far || id === 'arc.fire') return id
    return id.startsWith('explode.') ? id + '.far' : id.replace(/\.fire$/, '.far')
  }
  /** The plates of the armour around a movement. Further off only the boots matter. */
  function gear(id: string, own: boolean, at: Params, gain: number) {
    if (own || ear && at.position && away(at.position) < 9) audio.play(id, { ...at, gain, pitch: loose(.06) })
  }
  function follow(view: HearingView) {
    if (view.round !== round) {
      // What flew in the last round met no wall. It is just gone.
      round = view.round
      pellets.clear()
      rebounds.length = 0
    }
    if (view.life !== life) { life = view.life; since = view.news ?? -1 }
  }
  function passes(e: Extract<GameEvent, { type: 'shot' }>) {
    if (!ear || (life ?? 0) < 0 || e.tick <= since || (e.tool !== Tool.riveter && e.tool !== Tool.plumbline)) return
    const x = e.tx - e.x, y = e.ty - e.y, z = e.tz - e.z, length = x * x + y * y + z * z
    const k = ((ear.x - e.x) * x + (ear.y - e.y) * y + (ear.z - e.z) * z) / length
    if (!(k > 0 && k < 1) || k * k * length < 9) return
    const position = { x: e.x + x * k, y: e.y + y * k, z: e.z + z * k }, d = away(position)
    if (d < miss) passing.push({ shot: shotOf(e.slot, e.tick), id: e.tool === Tool.riveter ? 'miss.rivet' : 'miss.rail',
      params: { position, owner: e.slot, gain: 1 - .6 * d / miss, pitch: loose(.05) } })
  }

  function cue(at: SoundCue, view: HearingView) {
    ear = view.ear
    // The host has already tested visibility. A rounded point may be on
    // either side of the wall. Never trace it to infer a clearer path.
    const params = { position: at, obscured: true, gain: at.id === 'shield.break' ? .76 : 1 }
    if (at.id === 'arc.fire') {
      // Repeated damage ticks belong to one discharge. Keep only the
      // coarsely located beam alive while reports continue.
      const beam = glimpses.find(g => g.at.id === at.id && Math.hypot(g.at.x - at.x, g.at.z - at.z) < 5)
      if (beam) { beam.left = .126; beam.sound.update({ position: beam.at = at }); return }
      glimpses.push({ sound: audio.loop('beam', params), left: .126, at })
      audio.play(at.id, params)
    } else if (at.id.startsWith('fly.')) {
      glimpses.push({ sound: audio.loop(at.id, params), left: .24, at })
    } else if (at.id === 'bounce.charge') {
      // Nobody tells how hard it came down. The less time between two of them, the lower it jumped.
      // Close by, the same distance may be on the other side, and then it is another charge.
      const { x, z } = at, angle = ear ? Math.atan2(z - ear.z, x - ear.x) : 0
      const i = rebounds.findIndex(o => Math.hypot(x - o.x, z - o.z) < 9 && Math.cos(angle - o.angle) > .7), gap = rebounds[i]?.calm ?? Infinity
      if (i >= 0) rebounds.splice(i, 1)
      rebounds.push({ x, z, angle, calm: 0 })
      audio.play(gap < .5 ? 'bounce.charge.soft' : at.id, { ...params, gain: .8 * Math.min(1, Math.max(.3, gap * 1.6)) })
    } else audio.play(report(at.id, at), params)
  }

  /** Whether what `owner` threw can hurt the listener. */
  function foe(owner: number, view: HearingView) {
    const team = view.body?.team ?? -1
    return owner !== view.self && !(team >= 0 && view.runners.some(r => r.slot === owner && r.team === team))
  }
  /** A charge or a disc that meets a wall: the thing itself, and the floor that answers, both by how hard it came. */
  function knock(e: Extract<GameEvent, { type: 'impact' | 'bounce' }>, kind: 'charge' | 'puck', view: HearingView) {
    const { speed = hard[kind] / 2 } = e
    if (kind === 'charge' && speed < rolls) return
    let gain = Math.min(1, (speed / hard[kind]) ** .75)
    if (kind === 'puck') gain = Math.max(.35, gain)
    if (ear && view.body?.alive !== false && threatens()) gain = .6 + gain
    const at = { position: e, owner: e.slot }, pitch = (1.12 - .12 * Math.min(1, gain)) * loose(.03)
    audio.play(kind === 'charge' && speed < 5 ? 'bounce.charge.soft' : 'bounce.' + kind, { ...at, gain, pitch })
    if (e.surface) audio.play('knock.' + e.surface, { ...at, gain, pitch })

    /** A charge that comes to rest within its own reach, or a disc on its way to the ear. Only that may be as loud as a step. */
    function threatens() {
      if (kind === 'charge') return (e.slot === view.self || foe(e.slot, view)) && away(e) < tools.charge.radius + 1.4
      if (e.type === 'impact' || !foe(e.slot, view)) return false
      // The picture shows it a moment before this wall or after it.
      return !!view.projectiles?.some(p => {
        if (p.owner !== e.slot || p.kind !== kind || Math.hypot(p.x - e.x, p.y - e.y, p.z - e.z) > tools.breaker.alt.speed * .25) return false
        const along = p.vx * e.nx + p.vy * e.ny + p.vz * e.nz, from = along < 0 ? e : p, back = along < 0 ? -2 * along : 0
        const vx = p.vx + back * e.nx, vy = p.vy + back * e.ny, vz = p.vz + back * e.nz
        const x = ear!.x - from.x, y = ear!.y - from.y, z = ear!.z - from.z
        const t = (x * vx + y * vy + z * vz) / (vx * vx + vy * vy + vz * vz)
        return t > 0 && t < .7 && Math.hypot(x - vx * t, y - vy * t, z - vz * t) < 1.6
      })
    }
  }
  /** The wall on the path of a pellet within so many steps, back with a negative number. */
  function wall(p: Flown, within: number, space: Pick<Space, 'ray'>): Wall | undefined {
    const t = within * DT
    space.ray(trace, p.x, p.y, p.z, p.x + p.vx * t, p.y + p.vy * t, p.z + p.vz * t, Blocks.shots)
    if (trace.t === 1 || trace.inside) return
    const k = t * trace.t
    return { age: p.age + within * trace.t, x: p.x + p.vx * k + trace.nx * .05, y: p.y + p.vy * k + trace.ny * .05, z: p.z + p.vz * k + trace.nz * .05, surface: trace.solid?.surface }
  }
  /** The next wall of a pellet, if it meets one within so many steps. It flies straight, so one look for each is enough. */
  function next(p: Pellet, within: number, space: Pick<Space, 'ray'>) {
    if (p.ahead === undefined) p.ahead = wall(p, flight.fragment.life - p.age, space) ?? null
    return p.ahead && p.ahead.age <= p.age + within ? p.ahead : undefined
  }
  /** Everybody finds the walls that pellets meet in the own picture. All that arrive together are one sound. */
  function scatter(view: HearingView, dt: number, mute: boolean, lost: boolean) {
    const { space } = view, met: { p: Pellet; end: boolean; at: Wall }[] = []
    if (!space) return
    for (const p of view.projectiles ?? none) {
      if (p.kind !== 'fragment' || (p.owner === view.self ? mute : lost)) continue
      // The host gives an own one that was foreseen another number.
      const key = p.owner === view.self && p.seq >= 0 ? -1 - p.seq * 16 - p.index : p.id
      let q = pellets.get(key)
      if (!q) pellets.set(key, q = { told: 0 } as Pellet)
      const { ahead, age } = q, turned = p.bounces !== q.bounces
      q.owner = p.owner; q.age = p.age; q.bounces = p.bounces; q.last = sequence; q.gone = 0
      q.x = p.x; q.y = p.y; q.z = p.z; q.vx = p.vx; q.vy = p.vy; q.vz = p.vz
      if (turned) q.ahead = undefined
      if (!p.bounces || q.told) continue
      q.told = 1
      // A machine may have moved since the look ahead. And one of a rival is well on its way in the first picture that has it. What it met long ago is no news.
      const at = ahead && ahead.age > age - 1 && ahead.age < p.age + 1 ? ahead : wall(q, -Math.min(p.age, steps(.15)), space)
      if (at) met.push({ p: q, end: false, at })
    }
    for (const [key, p] of pellets) if (p.last !== sequence) {
      const left = p.last === sequence - 1
      // A picture may miss one that flies on. What was heard of it stays known for as long as it can fly.
      if ((p.gone += dt) > flight.fragment.life * DT) pellets.delete(key)
      if (!left || !p.bounces || p.told > 1 || (p.owner === view.self ? mute : lost)) continue
      // It may have hit somebody, or flown out of sight.
      const at = next(p, steps(.05), space)
      if (at) { p.told = 2; met.push({ p, end: true, at }) }
    }
    while (met.length) {
      const { p: { owner }, end, at } = met[0], close = (o: Vec) => Math.hypot(o.x - at.x, o.y - at.y, o.z - at.z) < together
      let count = 0
      for (let i = met.length - 1; i >= 0; i--) if (met[i].p.owner === owner && met[i].end === end && close(met[i].at)) { met.splice(i, 1); count++ }
      // Those that come in the next moment are in this sound already.
      for (const p of pellets.values()) if (p.last === sequence && p.owner === owner && p.told === +end && p.bounces === +end) {
        const o = next(p, steps(soon), space)
        if (o && close(o)) { p.told++; count++ }
      }
      const size = count > 5 ? 3 : count > 2 ? 2 : 1
      audio.play((end ? 'impact' : 'bounce') + '.fragment.' + size, { owner, position: at, pitch: loose(.05) })
      if (at.surface) audio.play('impact.' + at.surface, { owner, position: at, gain: .1 + .11 * size, pitch: 1.2 * loose(.05) })
    }
  }

  function stride(slot: number, r: HeardRunner | undefined, { self, body: me }: HearingView) {
    let state = strides.get(slot)
    if (!state) {
      state = { x: 0, z: 0, distance: 0, right: false, last: -1, body: { side: 'rival', x: 0, y: 0, z: 0, vx: 0, vz: 0, eye: 0, yaw: 0, pitch: 0, grounded: true, sliding: false }, beamLeft: 0, ground: '', floor: surface(r), swam: false, zoom: false, detonating: false }
      strides.set(slot, state)
    }
    if (r) { const { body } = state; body.x = r.x; body.y = r.y; body.z = r.z; body.vx = r.vx; body.vz = r.vz; body.eye = r.eye; body.yaw = r.yaw; body.pitch = r.pitch; body.grounded = r.grounded; body.sliding = r.sliding
      body.side = slot === self ? 'own' : r.team !== undefined && r.team >= 0 && r.team === me?.team ? 'friend' : 'rival' }
    return state
  }
  function hush(s: Stride) {
    s.tether?.stop(); s.beam?.stop(); s.grind?.stop()
    s.tether = s.beam = s.grind = undefined
  }
  function hear(event: GameEvent, view: HearingView) {
    ear = view.ear
    follow(view)
    const owner = event.slot, own = owner === view.self
    const runner = view.runners.find(r => r.slot === owner)
    const foot = event.type === 'land' || event.type === 'slide' || event.type === 'kick' || event.type === 'jump'
    if (event.type === 'spawn') {
      // A new life brings no water, floor or stride along.
      const s = strides.get(owner)
      if (s) { hush(s); strides.delete(owner) }
    }
    const at = { owner, position: own || !runner ? undefined : anchor(runner, foot ? .14 : 1.12), runner: runner && stride(owner, runner, view).body }
    /** What comes from a runner. One whom this picture does not show has no place to sound from, and without one it would be the listener's own. */
    function voice(id: string, more?: Params) { if (own || runner) audio.play(id, { ...at, ...more }) }
    switch (event.type) {
      case 'fire': {
        if (event.tool === Tool.arc && !event.alt && (own || runner)) {
          const s = stride(owner, runner, view)
          s.beamLeft = .126
          if (s.beam) break
          s.beam = audio.loop('beam', at)
        }
        voice(report(toolNames[event.tool] + (event.alt ? '.alt' : '.fire'), at.position), { pitch: loose(.015) })
        break
      }
      case 'swap': case 'dry':
        voice(toolNames[event.tool] + (event.type === 'swap' ? '.raise' : '.dry'))
        break
      case 'shot':
        if (!own && event.victim !== view.self) passes(event)
        if (event.surface) audio.play((event.tool === Tool.plumbline ? 'breach.' : 'impact.') + event.surface, {
          owner, gain: event.tool === Tool.arc ? .33 : .79, pitch: loose(.05),
          position: { x: event.tx, y: event.ty, z: event.tz },
        })
        break
      case 'impact': case 'bounce':
        if (event.kind === 'charge' || event.kind === 'puck') knock(event, event.kind, view)
        else if (event.surface) audio.play('impact.' + event.surface, { position: event, owner, gain: .57, pitch: loose(.05) })
        break
      case 'explode': audio.play(report('explode.' + event.kind, event), { position: event, owner }); break
      case 'hit': {
        // Only a rod flies on through whom it hits. Whatever else hurts in the same step leaves a near miss alone.
        if (own && event.cause === 'plumbline' && taken.push(shotOf(event.attacker, event.tick)) > 32) taken.shift()
        if (event.attacker === view.self && !own) {
          // A Breaker volley can produce nine events in a single simulation step.
          damage += event.amount
          head ||= event.head
        }
        // Rupture has its own full impact. Leave it space and reduce the
        // accumulated attack of automatic fire on the same runner.
        const weight = event.broke ? .33 : event.tick - struck[owner] < steps(.105) ? .69 : 1
        struck[owner] = event.tick
        // The host tells a hit behind a wall with the attacker's own place. So it sounds from where the picture shows the victim.
        voice(event.shield ? 'shield.hit' : 'armour', { gain: (own ? 1 : .62) * weight })
        break
      }
      case 'shield-break': voice('shield.break', { gain: own ? 1 : .76 }); break
      case 'shield-return': voice('shield.return'); break
      case 'death':
        if (event.attacker === view.self && !own && event.run) {
          const run = Math.min(5, Math.max(0, event.run - 1))
          audio.play('eliminate', { pitch: 1 + .064 * run, gain: .74 + .052 * run })
          if (event.feat) audio.play('feat.' + event.feat)
        }
        voice('death')
        break
      case 'splash':
        // Keep the first water entry emphatic. A runner repeatedly
        // crossing the surface displaces already moving water.
        voice('splash', { gain: own ? (splashAge < .84 ? .52 : .8) : 1 })
        if (own) splashAge = 0
        break
      case 'jump':
        // The floor that is pushed away answers first.
        voice('step.' + (strides.get(owner)?.floor ?? surface(runner)), { gain: own ? .32 : .8, pitch: loose(.04) })
        voice('jump', { pitch: loose(.04) })
        break
      case 'spawn': voice('spawn'); break
      case 'throw': voice('throw'); break
      case 'land': {
        const { speed } = event, gain = landingGain(speed, own), floor = runner?.water ? 'water' : event.surface ?? surface(runner)
        // Who jumps on at once leaves this floor, also when no picture showed the runner on it. The next step is a whole one.
        if (runner) { const s = stride(owner, runner, view); s.floor = floor; s.distance = 0 }
        voice('land.' + floor, { gain, pitch: loose(.04) })
        // All the plates come down after a deep fall. They begin no louder than the few of a light one.
        if (speed < 11) gear('gear', own, at, gain)
        else gear('gear.heavy', own, at, gain * (.6 + .4 * Math.min(1, (speed - 11) / 5)))
        break
      }
      case 'slide': case 'kick': voice(event.type + '.' + surface(runner)); break
      case 'step': // Higher than a stair is a ledge that the hands took. Footfalls come from distance below.
        if (event.rise > move.step) voice('climb', { gain: own ? .6 : 1 })
        break
      case 'ram': voice('ram.' + event.on); break
      case 'tether': voice(event.on ? 'arc.alt' : 'release'); break
      case 'pickup': voice('pickup.' + event.kind); break
      case 'return': audio.play('return.' + event.kind, { position: view.items?.[event.item], owner: event.item }); break
      case 'map': break // The map's createMachineSound handles these.
    }
  }

  function frame(view: HearingView, dt: number) {
    ear = view.ear
    follow(view)
    splashAge += dt
    for (let i = rebounds.length - 1; i >= 0; i--) if ((rebounds[i].calm += dt) > 1) rebounds.splice(i, 1)
    // The pawl seats 100 ms into its sample. Follow the actual cooldown,
    // including the last frame before continuous fire resets it.
    const body = view.body
    const tool = body?.alive ? body.tool : -1
    const wait = body?.ready[tool] ?? 0
    if (body && tool === lastTool && (tool === Tool.breaker || tool === Tool.piledriver || tool === Tool.plumbline) &&
        !body.toolWait && body.ammo[tool] > 0 && lastWait > steps(.1) && wait <= steps(.1) && wait > 0) {
      audio.play(toolNames[tool] + '.ready', { pitch: Math.min(1.33, steps(.1) / wait) })
    }
    lastTool = tool
    lastWait = wait
    const mute = silent(here, view.tick, dt), lost = silent(there, view.news, dt)
    for (let i = glimpses.length - 1; i >= 0; i--) {
      const g = glimpses[i], a = g.at
      g.left -= dt
      if (lost || g.left <= 0 || view.projectiles?.some(p => a.id === 'fly.' + p.kind &&
          Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z) < 6)) {
        g.sound.stop()
        glimpses.splice(i, 1)
      }
    }
    if (damage > 0) {
      audio.play(head ? 'head' : 'confirm', { pitch: hitPitch(damage) })
      damage = 0
      head = false
    }
    // A rod goes through several runners, and only names the first. Whom it also hit hears that in this picture or has heard it before.
    for (const { shot, id, params } of passing) if (!taken.includes(shot)) audio.play(id, params)
    passing.length = 0
    sequence++
    let fast = 0
    for (const r of view.runners) {
      if (!r.alive) continue
      const s = stride(r.slot, r, view)
      const own = r.slot === view.self, runner = s.body, quiet = own ? mute : lost
      const speed = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
      const swim = r.water >= 2
      if (own && !swim && !quiet) fast = speed
      const distance = Math.hypot(r.x - s.x, r.z - s.z), leap = s.last >= 0 && distance > speed * dt * 2 + .43
      // Nobody climbed out of the water who starts again elsewhere.
      if (leap) s.swam = false
      if (!quiet && s.last === sequence - 1 && (swim || r.grounded) && !r.sliding && speed > .6) {
        const step = swim ? 2.67 : own ? (s.right ? 1.94 : 1.8) : 1.87
        // Discard teleports and large prediction corrections.
        if (!leap) s.distance += distance
        if (s.distance >= step) {
          s.distance %= step
          s.right = !s.right
          const id = swim ? 'swim' : r.water ? 'wade' : 'step.' + surface(r) + (speed < 4.6 ? '.soft' : '')
          const at = { position: own ? undefined : anchor(r, .14), owner: r.slot, runner }
          audio.play(id, { ...at, gain: own ? (s.right ? .42 : .36) : runner.side === 'friend' ? .51 : 1.15,
            pitch: (.94 + Math.min(.13, speed * .008) + (own && !swim ? (s.right ? -.024 : .017) : 0)) * loose(.025) })
          if (!swim) gear('gear', own, at, own ? .36 : .5)
        }
      } else s.distance = 0
      const floor = surface(r)
      if (swim) s.swam = true
      else if (s.swam && !r.water) {
        s.swam = false
        audio.play('emerge', { owner: r.slot, runner, position: own ? undefined : anchor(r, .8), gain: own ? .6 : 1 })
      }
      const grinds = r.sliding && r.grounded && !swim && speed > 3 && !quiet
      if (s.grind && (!grinds || s.ground !== floor)) { s.grind.stop(); s.grind = undefined }
      if (grinds) {
        skid.owner = r.slot; skid.runner = runner
        hip.x = r.x; hip.y = r.y + .14; hip.z = r.z
        skid.position = own ? undefined : hip
        skid.gain = Math.min(1, (speed - 2) / 8) * (own ? .5 : 1)
        skid.pitch = .76 + Math.min(.4, speed * .028)
        s.grind ??= audio.loop('grind.' + (s.ground = floor), skid)
        s.grind.update(skid)
      }
      if (r.grounded) s.floor = floor
      s.last = sequence
      s.x = r.x
      s.z = r.z
      runnerLoop.owner = r.slot; runnerLoop.runner = runner
      hand.x = r.x; hand.y = r.y + 1.12; hand.z = r.z
      runnerLoop.position = own ? undefined : hand
      s.beamLeft -= dt
      if (s.beam && (quiet || s.beamLeft <= 0)) { s.beam.stop(); s.beam = undefined }
      else s.beam?.update(runnerLoop)
      if (r.tether && !quiet) {
        s.tether ??= audio.loop('tether', runnerLoop)
        s.tether.update(runnerLoop)
      } else if (s.tether) { s.tether.stop(); s.tether = undefined }
      if (own) {
        const alt = !!((r.held ?? 0) & Button.alt)
        const zoom = alt && r.tool === Tool.plumbline
        if (zoom && !s.zoom) audio.play('plumbline.alt')
        s.zoom = zoom
        const remote = alt && r.tool === Tool.piledriver
        if (remote && !s.detonating) audio.play('piledriver.alt')
        s.detonating = remote
      }
    }
    for (const [slot, s] of strides) if (s.last !== sequence) {
      hush(s)
      strides.delete(slot)
    }
    if (fast > 11) {
      wind.gain = Math.min(1, (fast - 11) / 5)
      wind.pitch = .8 + (fast - 11) * .058
      rush ??= audio.loop('rush', wind)
      rush.update(wind)
    } else if (rush) { rush.stop(); rush = undefined }

    scatter(view, dt, mute, lost)
    for (const p of view.projectiles ?? none) {
      // The centre fragment represents a whole fan until it collides.
      if (p.stuck !== -1 || (p.kind === 'fragment' && p.index !== 0) || (p.owner === view.self ? mute : lost)) continue
      moving.position = p
      moving.owner = p.owner
      velocity.x = p.vx; velocity.y = p.vy; velocity.z = p.vz
      let f = flights.get(p.id)
      if (!f) {
        f = { sound: audio.loop('fly.' + p.kind, moving), last: sequence }
        flights.set(p.id, f)
      }
      f.last = sequence
      f.sound.update(moving)
    }
    for (const [id, f] of flights) if (f.last !== sequence) {
      f.sound.stop()
      flights.delete(id)
    }
  }

  /** Stops all that lasts. The next picture starts again what still goes on. */
  function rest() {
    for (const g of glimpses) g.sound.stop()
    glimpses.length = passing.length = 0
    for (const s of strides.values()) hush(s)
    for (const f of flights.values()) f.sound.stop()
    flights.clear()
    // What ends meanwhile is no news afterwards, but what was heard stays known.
    for (const p of pellets.values()) p.last = -1
    rush?.stop()
    rush = undefined
  }
  function dispose() {
    rest()
    strides.clear()
    pellets.clear()
  }
  return { hear, cue, frame, rest, dispose }
}
