import { loadSounds, type Sample } from './bank.ts'
import { createEcho, face, glide, rightOf, towards, type Turn } from './echo.ts'
import type { Machine, MapSim } from '../map/contract.ts'
import { check, speed as sound, Ways, type Rooms, type Way } from './rooms.ts'
import { Shape } from './shape.ts'
import type { Vec } from '../sim/math.ts'
import { pointsOf, type Body as Figure } from '../sim/shapes.ts'
import { TICK, vitals } from '../sim/tuning.ts'
import { approach, attenuation, doppler, levels, mixer, voiceLimit, type Bus } from './mix.ts'
import { createScene, type Bit, type Scene } from './scene.ts'
import { silent } from './silent.ts'
import { createRandom } from '../sim/random.ts'

export type Load = (path: string) => Promise<ArrayBuffer>
export interface Settings { volume?: number; headphones?: boolean }
export interface Options extends Settings {
  mapLoad?: Load
  /** The map with its own rules. Its walls stop sound and throw it back. What it heard of itself lies in its `sound/rooms.json`. */
  map?: MapSim
  /** Where the moving parts of the level are now. */
  machine?: () => Machine | undefined
  /** For renders. A supplied context remains the caller's property. */
  context?: AudioContext | OfflineAudioContext
  destination?: AudioNode
}
/** Who makes a sound, for as long as the picture shows them: whose side they are on, and all that says where their chest, helmet and shoulders are. All sounds of one runner hold the same object, which moves on with them. */
export interface Somebody extends Figure { side: 'own' | 'friend' | 'rival' }
export interface Params {
  /** Anonymous network cue, already known to be out of sight. */
  obscured?: boolean
  position?: Vec
  /** Absent for the sound of a place, and for that of somebody unseen. */
  runner?: Somebody
  velocity?: Vec
  owner?: string | number
  gain?: number
  pitch?: number
}
export interface Body {
  health: number
  shield: number
  shieldReturning: boolean
  water: number
  ramReady: boolean
}
export interface Loop {
  update(params: Params): void
  stop(): void
}
/** A look at somebody or something: when it was, for how long it holds, and where both ends were. */
interface Look { at: number; holds: number; ear: Vec; place: Vec }
interface Voice {
  id: string
  params: Params
  clip: Sample
  source: AudioBufferSourceNode
  /** Of a loose loop: what it plays now and how loud, the place in its round where that was at `since`, how much of the round it still plays, and when it may end at the earliest. */
  part?: { gain: GainNode; from: number; since: number; left: number; least: number }
  pan?: PannerNode
  filter?: BiquadFilterNode
  /** Around the corner, as of the last look. */
  way?: Way
  volume: GainNode
  fade: GainNode
  look: Look
  /** How overdue the next look is, from 1 on. */
  due: number
  blocked: boolean
  score: number
  started: number
  /** When it is heard for the first time, and how to take back the gaps that it asked for. */
  begins: number
  gaps: (() => void)[]
  ended: boolean
  x: number
  y: number
  z: number
  /** Its maker or its place is in view. */
  seen: boolean
  /** Unit vectors of the map: from the ear to where it comes in, and to where it is heard while another way still takes over. */
  to: Vec
  from: Vec
  /** What is left between the two, and when that was. */
  rest: Vec
  moved: number
  /** No corner is on its way. */
  straightOn: boolean
  gain: number
  pitch: number
  cutoff: number
  /** How far above or below the ear it started, from -1 to 1. Above it lost its depth. */
  floor: number
  /** To the echo of the spaces, with the strength at a gain of one. */
  sends: { space: number; node: GainNode; scale: number; end(): void }[]
  sent: number
  /** A loop, or a long call of the map. The head turns and the ear moves on while it sounds. A shot is over before that, however long it fades. */
  lasts: boolean
  /** When it next asks where it is. */
  nextRing: number
}

const zero = { x: 0, y: 0, z: 0 }
const empty: Params = {}
/** Both halves of a change from one place of a loop to another. The two have nothing in common, so their power adds up. */
const turnover = .3, [falls, rises] = [Math.cos, Math.sin].map(f => Float32Array.from({ length: 33 }, (_, i) => f(Math.PI * i / 64)))
/** So many metres of the ear and of what it hears, together, and another wall may stand between them. Time alone would leave somebody who comes into view on the wrong side for many pictures. */
const stride = .12
/** The ear never moves so far in one picture. It is somebody else's now, or a camera elsewhere. */
const cut = 2
const unseen = (): Look => ({ at: -Infinity, holds: 1, ear: { ...zero }, place: { ...zero } })
const apart = (a: Vec, x: number, y: number, z: number) => Math.hypot(a.x - x, a.y - y, a.z - z)
/** A blast or a signal is as good as in view when the eye sees this many metres above it. */
const above = .6
function copy(to: Vec, from: Vec) { to.x = from.x; to.y = from.y; to.z = from.z }
function parameters(from: Params): Params {
  return { ...from, position: from.position && { x: from.position.x, y: from.position.y, z: from.position.z },
    velocity: from.velocity && { x: from.velocity.x, y: from.velocity.y, z: from.velocity.z } }
}
function silence(v: Voice, now: number) {
  if (v.ended) return
  v.ended = true
  // Nobody hears it any more, so nothing may step back for it.
  if (now < v.begins) for (const close of v.gaps) close()
  v.fade.gain.cancelScheduledValues(now)
  approach(v.fade.gain, 0, now, .003)
  v.source.stop(now + .022)
}
function importance(bus: Bus, level: number, local: boolean) {
  return levels[bus][0] + Math.min(level, 1) * 22 + (local ? 8 : 0)
}
function range(bus: Bus, distance: number, obscured?: boolean) {
  // The host range-checks *before* rounding to 4, 12, 20, 28... metres.
  // Keep the last partial bin audible even if its centre falls outside.
  return attenuation(bus, obscured ? Math.min(distance, levels[bus][3] * .9) : distance)
}
const pace = (rate: number) => Math.max(.45, Math.min(2.4, rate))
const contact = (id: string) => id.startsWith('step.') || id === 'swim' || id === 'wade'

export function createAudio(load: Load, options: Options = {}): ArenaAudio {
  let ctx = options.context
  if (!ctx) {
    try { ctx = new AudioContext({ latencyHint: 'interactive' }) } catch { return silent }
  }
  return connect(ctx, load, options)
}

function connect(ctx: AudioContext | OfflineAudioContext, load: Load, options: Options) {
  const live = 'startRendering' in ctx ? null : ctx
  const mix = mixer(ctx, options.destination ?? ctx.destination)
  let samples = new Map<string, Sample>()
  const ear = { ...zero }, speed = { ...zero }
  const voices: Voice[] = []
  const loops: { tick(): void }[] = []
  const scenes = new Set<Scene>()
  /** The same in every render. */
  const chance = live ? Math.random : createRandom(7)
  let scenesAt = 0
  let headphones = options.headphones ?? true, readyToPlay = false, disposed = false, listening = false, volume = 1, away = false
  const shape = options.map && new Shape(options.map.level), echo = createEcho(ctx, mix.back, headphones)
  const found = new WeakMap<Somebody, { seen: boolean; way: Way | undefined; look: Look; points: Float64Array }>()
  let ways: Ways | undefined, looks = 0, turnOf = 0, gaps = 0, nextCount = 0
  /** Where the ear was when it last looked around. */
  const heard = { x: Infinity, y: 0, z: 0 }
  let elsewhere = false
  const order: Voice[] = []
  let reportsUntil = -Infinity
  let lead = 0, lastMinute = false, lastLead = -Infinity
  const turn: Turn = { cy: 1, sy: 0, cp: 1, sp: 0 }, at = { ...zero }
  let low: Loop | undefined, ramReady = true
  let random = 4153
  const ended = new AbortController()
  const ready = Promise.all([loadSounds(ctx, load, options.mapLoad, undefined, ended.signal), listenAround()]).then(([result]): 'partial' | 'silent' | void => {
    if (disposed) return
    samples = result.samples
    if (!samples.size) { dispose(); return 'silent' }
    readyToPlay = true
    if (result.missed) return 'partial'
  }, error => { dispose(); throw error })

  /** Without what the map heard of itself everything still sounds, only without an echo. */
  async function listenAround() {
    if (!shape || !options.mapLoad) return
    try {
      const rooms = JSON.parse(new TextDecoder().decode(await options.mapLoad('sound/rooms.json'))) as Rooms
      check(rooms, options.map!)
      for (const [i, space] of rooms.spaces.entries()) {
        if (disposed) return
        echo.add(space, 31 * i + 7)
        // Each takes some milliseconds. The picture of the lobby goes on in between.
        await new Promise(next => setTimeout(next))
      }
      ways = new Ways(rooms, shape)
    } catch (error) { if (!disposed) console.warn('Arena plays without the echo of the map', error) }
  }

  const unlock = () => {
    if (live && live.state !== 'running' && !disposed) void live.resume().catch(() => {})
  }
  if (live) {
    window.addEventListener('pointerdown', unlock, true)
    window.addEventListener('click', unlock, true)
    window.addEventListener('keydown', unlock, true)
  }
  const output = (tau: number) => approach(mix.master.gain, away ? 0 : .68 * volume, ctx.currentTime, tau)
  function settings(s: Settings) {
    if (s.volume !== undefined) {
      volume = Math.max(0, Math.min(1, s.volume))
      output(readyToPlay ? .014 : 0)
    }
    if (s.headphones !== undefined && s.headphones !== headphones) {
      headphones = s.headphones
      for (const v of voices) if (v.pan) v.pan.panningModel = headphones ? 'HRTF' : 'equalpower'
      echo.listen(headphones)
    }
  }
  settings({ volume: options.volume ?? 1 })
  /** Nothing at all is heard while the page is put away, whoever owns the sound. What still lasts is there again with the page. */
  function mute(on: boolean) {
    if (on === away) return
    away = on
    output(on ? .014 : .06)
  }

  /** How overdue the next look is, from 1 on: by time, or because the two have moved. */
  const overdue = ({ at, holds, ear: e, place }: Look, x: number, y: number, z: number, t: number) => Math.max((t - at) / holds, (apart(e, ear.x, ear.y, ear.z) + apart(place, x, y, z)) / stride)
  function looked(look: Look, x: number, y: number, z: number, t: number) {
    looks--
    look.at = t
    look.holds = apart(ear, x, y, z) < 12 ? .079 : .152
    copy(look.ear, ear)
    look.place.x = x; look.place.y = y; look.place.z = z
  }

  /** From where the ear has a runner, for all that they do, or a shot and a step of one of them would come from two sides. In view they are heard where they are. Otherwise they come the way that leads to them. */
  function find(who: Somebody, t: number, first: boolean) {
    let it = found.get(who)
    if (!it) found.set(who, it = { seen: true, way: undefined, look: unseen(), points: new Float64Array(21) })
    const { points, look } = it, due = overdue(look, who.x, who.y + who.eye, who.z, t) >= 1
    if (!looks || !(first || due)) return it
    const p = pointsOf(ear, who)
    // The ear may have looked in this same moment, before the picture moved them on. What starts now needs the place they have now.
    if (due || t > look.at || p.some((v, i) => v !== points[i])) {
      looked(look, who.x, who.y + who.eye, who.z, t)
      points.set(p)
      const { x, y, z } = ear, chest = { x: who.x, y: p[1], z: who.z }
      it.seen = false
      for (let i = 0; i < p.length && !it.seen; i += 3) it.seen = shape!.sees(x, y, z, p[i], p[i + 1], p[i + 2])
      // Bars that stop the eye let a sound straight through.
      it.seen ||= shape!.open(x, y, z, chest.x, chest.y, chest.z)
      it.way = it.seen ? undefined : ways?.way(chest)
    }
    return it
  }

  function move(v: Voice, initial: boolean) {
    const { position: p, velocity, pitch = 1, gain = 1 } = v.params
    const bus = v.clip.bus
    const t = ctx.currentTime
    let level = gain, rate = pitch
    if (p && v.pan && v.filter) {
      const dx = p.x - ear.x, dy = p.y - ear.y, dz = p.z - ear.z
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      // Stop short of the contact plane, or the wheel casing. The floor
      // beneath a boot must never be treated as a wall in front of it.
      const clearance = bus === 'machine' || bus === 'objective' ? 1.55 : .1, hidden = v.params.obscured
      const who = shape && v.params.runner && find(v.params.runner, t, initial)
      if (who && !who.seen) { v.blocked = true; v.way = who.way; v.look.at = -Infinity }
      else if (d < clearance + .3 && !hidden) { v.blocked = false; v.way = undefined; v.seen = true }
      else if (hidden && !shape) v.blocked = true
      else if (shape && looks > 0 && overdue(v.look, p.x, p.y, p.z, t) >= 1) {
        looked(v.look, p.x, p.y, p.z, t)
        const k = clearance / d, { x, y, z } = ear
        v.blocked = hidden || !shape.open(x, y, z, p.x - dx * k, p.y - dy * k, p.z - dz * k)
        v.way = v.blocked ? ways?.way(p, hidden) : undefined
        // A place has no shoulders, but what happens on it comes over a low edge.
        v.seen = !v.blocked || (!hidden && (shape.sees(x, y, z, p.x - dx * k, p.y - dy * k, p.z - dz * k) || shape.sees(x, y, z, p.x, p.y + above, p.z)))
      }
      if (who) v.seen = who.seen
      const pan = v.pan
      const far = levels[bus][6], boot = bus === 'feet'
      const straight = range(bus, d, hidden)
      // Air takes the treble first, long before a sound gets too quiet. A stud keeps more of it, because somebody has to hear it.
      // A recording from afar has lost it already.
      const air = (m: number) => v.id.endsWith('.far') ? 16000 : Math.max(boot ? 5200 : 2600, 18700 / (1 + (m / 16) ** 1.3))
      let hz = air(d), heard = straight, ux = dx / (d || 1), uy = dy / (d || 1), uz = dz / (d || 1)
      if (v.blocked) {
        // Recover the stud under nearby fire without opening the whole
        // wall. Quiet contacts and more distant runners keep their rolloff.
        const lift = boot && hidden && d < 16 && t < reportsUntil && contact(v.id)
        const way = v.way
        if (way) {
          // Most of it comes in at the opening, a dull rest through the wall.
          const around = range(bus, Math.max(d, way.length), hidden) * Math.exp(-.3 * way.bend) * (lift ? 1.35 : 1)
          const through = straight * (far ? .5 : boot ? .36 : .24)
          const share = around * around / (around * around + through * through + 1e-9)
          // The machine of the map tells everybody something, so it never gets lost on the way.
          heard = Math.max(Math.hypot(around, through), far ? straight * .72 : 0)
          hz = Math.exp(share * Math.log(Math.max(1400, air(way.length) / (1 + way.bend))) + (1 - share) * Math.log(far ? 1600 : boot ? 1900 : 900)) + (lift ? 900 : 0)
          // So it is heard from there, on the side where somebody can come from. Whoever is in view with the feet behind cover is heard where they are.
          if (!v.seen) { ux = way.x; uy = way.y; uz = way.z }
        } else {
          heard *= far ? .72 : lift ? .91 : boot ? .64 : .5
          hz = far ? 2200 : boot ? Math.min(2540, 1850 + d * 60) + (lift ? 900 : 0) : 1320
        }
      }
      level *= heard
      v.score = importance(bus, level, false)
      // Listener stays at the origin, without touching browser-specific listener APIs.
      // Another way takes a moment, in the map. The turn of the head does not, or a step would stay on the side where it was, and neither does somebody who runs by.
      const { to, from, rest } = v, straightOn = !v.way || v.seen, k = Math.exp((v.moved - t) / .04), tau = initial ? 0 : glide(headphones)
      if (!initial && !(straightOn && v.straightOn)) { rest.x += to.x - ux; rest.y += to.y - uy; rest.z += to.z - uz }
      if (elsewhere) copy(rest, zero)
      rest.x *= k; rest.y *= k; rest.z *= k
      v.straightOn = straightOn; v.moved = t
      to.x = ux; to.y = uy; to.z = uz
      const fx = ux + rest.x, fy = uy + rest.y, fz = uz + rest.z, size = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1
      from.x = fx / size; from.y = fy / size; from.z = fz / size
      face(turn, headphones, from.x, from.y, from.z, at)
      if (at.x !== v.x) approach(pan.positionX, v.x = at.x, t, tau)
      if (at.y !== v.y) approach(pan.positionY, v.y = at.y, t, tau)
      if (at.z !== v.z) approach(pan.positionZ, v.z = at.z, t, tau)
      if (Math.abs(hz - v.cutoff) > 5 || initial) approach(v.filter.frequency, v.cutoff = hz, t, initial ? 0 : .028)
      if (velocity) rate *= doppler(dx, dy, dz, d, velocity, speed)
    } else v.score = importance(bus, level, true)
    if (level !== v.gain) approach(v.volume.gain, v.gain = level, t, initial ? 0 : .018)
    const { part } = v
    if (part && !initial) { const played = (t - part.since) * pace(v.pitch); part.from += played; part.left -= played; part.since = t }
    if (rate !== v.pitch) {
      v.pitch = rate
      approach(v.source.playbackRate, pace(rate), t, initial ? 0 : .012)
    }
    if (part && !initial && !v.ended && part.left <= 0 && t >= part.least) wander(v, t)
    if (v.lasts && !initial && t >= v.nextRing) ring(v)
    if (gain !== v.sent) { v.sent = gain; for (const s of v.sends) approach(s.node.gain, s.scale * gain, t, initial ? 0 : .03) }
    if (!initial && v.clip.loop && level < .003) silence(v, t)
  }

  /** A loose loop goes on elsewhere before a whole round is over, and not before the last change is done. */
  const lot = ({ length }: Sample, t: number) => ({ left: length * (.35 + .5 * chance()), least: t + turnover * 1.5 })
  /** Water, wind, a beam or a slide goes on at another place of its round, or its loudest drop would come back like a clock. */
  function wander(v: Voice, t: number) {
    const { clip, clip: { buffer, length }, source: old, part } = v, was = part!, source = ctx.createBufferSource(), gain = ctx.createGain()
    // Not near the place where it is, or both would sound like one in a pipe.
    const from = (was.from + length * (.25 + .5 * chance())) % length
    source.buffer = buffer
    source.loop = true
    source.loopStart = old.loopStart; source.loopEnd = old.loopEnd
    source.playbackRate.value = old.playbackRate.value
    approach(source.playbackRate, pace(v.pitch), t, .012)
    source.connect(gain).connect(v.fade)
    gain.gain.setValueCurveAtTime(rises, t, turnover)
    was.gain.gain.setValueCurveAtTime(falls, t, turnover)
    source.onended = old.onended
    old.onended = () => { old.disconnect(); was.gain.disconnect() }
    old.stop(t + turnover)
    source.start(t, source.loopStart + from)
    v.source = source
    v.part = { gain, from, since: t, ...lot(clip, t) }
  }

  /** Behind a wall, and not even partly in view. */
  const cornered = (v: Voice) => v.blocked && !v.seen
  /** What both ears get of a sound itself. The filters on its way take the most from what is deep. */
  const plain = (v: Voice) => (v.gain * levels[v.clip.bus][4]) ** 2 * v.cutoff / (v.cutoff + 600) / (1 + 1.5 * Math.max(0, v.floor))

  /** Gives a sound the echo of the space it is in, and the walls around it. */
  function reflect(v: Voice, t: number, late: number) {
    const { position: p, obscured } = v.params, bus = v.clip.bus, [, , near, , trim, , , , most] = levels[bus]
    // How much more of it the right ear gets.
    const lean = p ? plain(v) * rightOf(turn, v.from.x, v.from.z) : 0
    const doors = ring(v, lean)
    // A loop moves on, and its walls would stay behind.
    if (!shape || !ways || !most || v.clip.loop || !echo.free) return
    const own = p ? 1 : .75, d = p ? Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z) : 0
    const path = Math.max(d, v.way?.length ?? 0), level = range(bus, path, obscured)
    // An own sound starts at the feet or at the chest and comes back to the ear.
    const from = p ?? { x: ear.x, y: ear.y - (bus === 'feet' ? 1.4 : .4), z: ear.z }
    const bounces = shape.bounces(from, ear, (v.params.gain ?? 1) * level < .08 ? Math.min(2, most) : most, 130)
    echo.bounce(v.fade, bounces, v.way?.length ?? d, (v.params.gain ?? 1) * trim * .55 * own, p ? level * path : near, t + late + v.clip.length, lean, doors, cornered(v) ? .65 : .5)
  }

  /** Sends a sound into the echo of its space. What lasts asks again now and then. With the `lean` of a short sound, doors on the other side never outweigh it. Returns their pull. Beside one that lasts every door stays quiet that lies aside from it on the map, so no turn of the head brings it to the wrong side and none changes its echo. */
  function ring(v: Voice, lean = 0) {
    const { position: p, obscured, gain = 1 } = v.params, bus = v.clip.bus, [, , , , trim, , , wet] = levels[bus], t = ctx.currentTime
    v.nextRing = t + .25
    if (!ways || !wet) return 0
    const own = p ? 1 : .75, d = p ? Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z) : 0
    const send = (space: number, scale: number) => {
      const old = v.sends.find(s => s.space === space)
      if (scale < .004 || !echo.heard(space)) scale = 0
      if (!old && scale) {
        const first = echo.send(space, v.fade), later = t > v.started
        if (later) first.node.gain.value = 0
        approach(first.node.gain, scale * gain, t, later ? .1 : 0)
        v.sends.push({ space, scale, ...first })
      } else if (old && !scale && !old.scale) { old.end(); v.sends.splice(v.sends.indexOf(old), 1) }
      else if (old && Math.abs(scale - old.scale) > .03 * old.scale) approach(old.node.gain, (old.scale = scale) * gain, t, scale ? .1 : .04)
    }
    // The ear reads the distance from the echo beside the sound itself, so that share grows evenly with every metre, also where the sound keeps its level.
    const path = Math.max(d, v.way?.length ?? 0), level = range(bus, path, obscured)
    const fill = wet * trim * own * (p ? level * Math.max(.3, Math.min(4, (path / 8) ** .9)) : 1), home = p ? ways.space(p, obscured) : -1
    const { here } = ways, across = (s: number) => lean && !v.lasts ? Math.min(0, echo.pull(s) * Math.sign(lean)) * gain * gain : 0
    // What comes in through the door starts a little echo on this side as well.
    const into = (s: number) => s === home ? fill : here[s] > .05 ? fill * Math.sqrt(here[s]) * (p ? .35 / (1 + (v.way?.length ?? d) / 12) : 1) : 0
    const loud = p && v.lasts ? .12 * plain(v) + 1e-12 : 0
    // All of them together take no more than that. Around a corner the room itself counts as well, or nobody could tell which one.
    const takes = (s: number) => into(s) * gain * Math.sqrt(echo.aside(s, v.from, cornered(v) && !levels[bus][6] ? .18 : 0))
    let all = 0
    if (loud) for (let s = 0; s < here.length; s++) all += takes(s)
    const share = (s: number) => loud ? into(s) * Math.sqrt(loud / (loud + takes(s) * all)) : into(s)
    let pull = 0, room = 0
    for (let s = 0; s < here.length; s++) { pull += across(s) * share(s) ** 2; room += echo.close(s) * (share(s) * gain) ** 2 }
    const less = Math.min(1, Math.sqrt((cornered(v) ? .2 : .3) * Math.abs(lean) / -pull))
    // At first the room itself is no louder than what comes around the corner. After that it may ring.
    const calm = lean && !v.lasts && cornered(v) ? Math.min(1, Math.sqrt(.8 * plain(v) / (room || 1))) : 1
    for (let s = 0; s < here.length; s++) send(s, share(s) * (across(s) ? less : 1) * calm)
    return pull ? pull * less * less * calm * calm * Math.sign(lean) : 0
  }

  function start(id: string, params: Params, looped: boolean, born = ctx.currentTime) {
    if (!readyToPlay || disposed || (live && live.state !== 'running')) return
    const clip = samples.get(id)
    if (!clip || clip.loop !== looped) return
    const t = ctx.currentTime, bus = clip.bus, p = params.position
    const distance = p ? Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z) : 0
    const level = (params.gain ?? 1) * range(bus, distance, params.obscured)
    if (level < .006) return
    const score = importance(bus, level, !p)
    let weakest = -1, same = -1, count = 0
    for (let i = 0; i < voices.length; i++) {
      const v = voices[i]
      if (v.ended) { voices.splice(i--, 1); continue }
      if (weakest < 0 || v.score < voices[weakest].score) weakest = i
      if (v.clip.bus !== bus) continue
      const prev = v.params.position
      if (p && prev && !!params.obscured !== !!v.params.obscured && t - v.started < .09 &&
          contact(id) && contact(v.id) && Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) < 6) return
      if (v.id === id && !looped && params.owner === v.params.owner && t - v.started < .023 &&
          (!params.obscured || (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) < 1))) return
      count++
      if (same < 0 || v.score < voices[same].score) same = i
    }
    const steal = count >= levels[bus][1] ? same : voices.length >= voiceLimit ? weakest : -1
    if (steal >= 0) {
      const old = voices[steal]
      if (old.score > score || (looped && old.score + 3 >= score)) return
      silence(old, t)
      voices.splice(steal, 1)
    }
    const source = ctx.createBufferSource(), fade = ctx.createGain(), volume = ctx.createGain()
    const v: Voice = { id, params: looped ? params : parameters(params), clip, source, volume, fade,
      floor: 0, look: unseen(), due: 0, nextRing: 0, lasts: looped || (clip.length > .9 && bus !== 'tool' && bus !== 'blast'), blocked: !!params.obscured, sends: [], sent: NaN, score, started: t, begins: t, gaps: [], ended: false,
      x: NaN, y: NaN, z: NaN, seen: false, to: { ...zero }, from: { ...zero }, rest: { ...zero }, moved: t, straightOn: true, gain: NaN, pitch: NaN, cutoff: NaN }
    source.buffer = clip.buffer
    if (looped && clip.loose) { v.part = { gain: ctx.createGain(), from: chance() * clip.length, since: t, ...lot(clip, t) }; source.connect(v.part.gain).connect(fade) }
    else source.connect(fade)
    fade.connect(volume)
    let last: AudioNode = volume
    if (p) {
      const pan = v.pan = ctx.createPanner()
      pan.panningModel = headphones ? 'HRTF' : 'equalpower'
      pan.rolloffFactor = 0
      const filter = v.filter = ctx.createBiquadFilter()
      filter.Q.value = -3
      last = volume.connect(filter)
      // The ear tells height badly and two speakers do not tell it at all. So whoever is a floor above sounds thin and bright, a floor below full and dark. Machines stay where they are and keep their weight.
      const up = p.y - ear.y + (bus === 'feet' ? 1.5 : .5), floor = Math.abs(up) < 1.8 ? 0 : Math.max(-1, Math.min(1, up / 4)) * Math.min(1, 2.5 * Math.abs(up) / distance)
      if (!looped && !levels[bus][6]) v.floor = floor
      if (v.floor) for (const [type, hz, db] of [['lowshelf', 420, -8], ['peaking', 7600, 9]] as const) {
        const cue = ctx.createBiquadFilter()
        cue.type = type
        cue.frequency.value = hz
        cue.Q.value = .9
        cue.gain.value = db * floor
        last = last.connect(cue)
      }
      last = last.connect(pan)
    }
    // Somebody unseen may be a rival, so they count as one.
    const foot = bus === 'feet', kin = !p || !!params.runner && params.runner.side !== 'rival'
    last.connect(foot && kin ? mix.kin : mix.buses[bus])
    source.onended = () => {
      v.ended = true
      for (const s of v.sends) s.end()
      v.source.disconnect(); v.part?.gain.disconnect(); fade.disconnect(); last.disconnect()
    }
    // Never repeat a take on consecutive triggers, even between owners.
    random = Math.imul(random, 1664525) + 1013904223 >>> 0
    const n = clip.starts.length
    clip.last = (clip.last + 1 + (n > 1 ? random % (n - 1) : 0)) % n
    const offset = clip.starts[clip.last]
    // Everybody in the room gets one look. Only then it is clear which way the sound takes, and how long.
    if (p) looks += params.runner ? 2 : 1
    move(v, true)
    const late = p && !looped ? Math.min(.35, (v.way?.length ?? distance) / sound) : 0
    if ((bus === 'tool' || bus === 'blast') && level > .44) reportsUntil = t + late + .22
    reflect(v, t, late)
    if (looped) {
      source.loop = true
      source.loopStart = offset
      source.loopEnd = offset + clip.length
      fade.gain.value = 0
      approach(fade.gain, 1, t, bus === 'bed' ? .087 : .006)
      // Re-enter wind and runoff where their clock would be now. Starting
      // from zero on every stolen voice repeats the beginning of the bed.
      const phase = v.part ? v.part.from : bus === 'bed' ? (t - born) * v.pitch % clip.length : 0
      source.start(t, offset + phase)
    } else source.start(t + late, offset, clip.length)
    voices.push(v)
    v.begins = t + late
    if (foot && !kin && distance < 17) v.gaps.push(mix.duck('rival', late))
    // The balance of everything else counts heavy steps of friends as well.
    if (foot ? p && distance < 17 && (params.gain ?? 1) > .52 : bus === 'alarm' || bus === 'objective') v.gaps.push(mix.duck(foot ? 'step' : 'signal', late))
    return v
  }

  function play(id: string, params: Params = empty) { start(id, params, false) }
  function loop(id: string, initial: Params = empty): Loop {
    const params = parameters(initial)
    const born = ctx.currentTime
    let recover = 0
    let voice: Voice | undefined
    const handle = {
      tick() {
        // Nobody knows yet where the ear is, and so neither on which side this is.
        if (params.position && !listening) return
        if (voice && !voice.ended) return
        if (voice?.clip.bus === 'bed') {
          voice = undefined
          recover = ctx.currentTime + .42
        }
        // Wait for space after a steal. Leave the next few places open
        // for movement and impacts instead of fighting them every frame.
        if (recover && (ctx.currentTime < recover || voices.length > voiceLimit - 4)) return
        voice = start(id, params, true, born)
      },
      update(next: Params) {
        if (next.position) {
          if (!params.position && voice) silence(voice, ctx.currentTime)
          copy(params.position ??= { ...zero }, next.position)
        }
        if (next.velocity) copy(params.velocity ??= { ...zero }, next.velocity)
        if (next.pitch !== undefined) params.pitch = next.pitch
        if (next.gain !== undefined) params.gain = next.gain
      },
      stop() {
        const i = loops.indexOf(handle)
        if (i >= 0) loops.splice(i, 1)
        if (voice) silence(voice, ctx.currentTime)
      },
    }
    if (!disposed) { loops.push(handle); handle.tick() }
    return handle
  }

  /** What a map sounds like by itself. It follows the ear on its own. */
  function scene(bits: readonly Bit[]) {
    const one = createScene({ play }, bits, shape && (place => shape.free(place)), chance)
    scenes.add(one)
    return { stop() { scenes.delete(one) } }
  }

  /** Hears where the ear is now: which spaces are here, and from where the echo of the others comes in. */
  function place(all: boolean) {
    if (!ways) return
    const n = echo.spaces.length
    if (ways.watch() || all || Math.hypot(ear.x - heard.x, ear.y - heard.y, ear.z - heard.z) > .2) { copy(heard, ear); ways.listen(ear) }
    for (let k = all ? n : 1; k > 0; k--) {
      const s = turnOf = (turnOf + 1) % n, share = ways.here[s], entry = share < .98 ? ways.entry(s) : undefined
      echo.place(s, share, entry && (shape!.open(ear.x, ear.y, ear.z, entry.x, entry.y, entry.z) ? { ...towards(ear, entry), bend: 0 } : ways.way(entry)))
    }
  }

  /** Map score is always relative to the listener. Keep ties quiet. */
  function score(tick: number, ends: number, margin: number) {
    if (ends > tick && ends - tick <= 60 * TICK && !lastMinute) {
      play('minute')
      lastMinute = true
    }
    if (margin && Math.sign(margin) !== lead) {
      lead = Math.sign(margin)
      if (tick - lastLead >= 3 * TICK) {
        play(lead > 0 ? 'gained' : 'lost')
        lastLead = tick
      }
    }
  }

  function listener(position: Vec, yaw: number, pitch: number, velocity: Vec = zero) {
    copy(ear, position)
    copy(speed, velocity)
    listening = true
    turn.cy = Math.cos(yaw); turn.sy = Math.sin(yaw); turn.cp = Math.cos(pitch); turn.sp = Math.sin(pitch)
    looks = 12
    const machine = options.machine?.()
    if (machine) shape?.follow(machine)
    if (live && ctx.currentTime > nextCount) {
      // Gaps in the sound are worse than less echo. Chrome counts them, other browsers go without.
      const now = (live as { playbackStats?: { underrunEvents: number } }).playbackStats?.underrunEvents ?? 0
      if (nextCount && now - gaps > 2) echo.calm()
      gaps = now
      nextCount = ctx.currentTime + 2
    }
    elsewhere = apart(heard, ear.x, ear.y, ear.z) > cut
    place(elsewhere)
    echo.turn(turn)
    for (let i = voices.length - 1; i >= 0; i--) {
      const v = voices[i]
      if (v.ended) { voices.splice(i, 1); continue }
      if (!v.pan && !v.clip.loop) continue
      const { runner: who, position: p } = v.params, t = ctx.currentTime, it = who && found.get(who)
      // There are only so many looks for one picture. Whoever moved most or waits longest goes first.
      v.due = Math.max(it ? overdue(it.look, who!.x, who!.y + who!.eye, who!.z, t) : 0, p && it?.seen !== false ? overdue(v.look, p.x, p.y, p.z, t) : 0)
      order.push(v)
    }
    for (const v of order.sort((a, b) => b.due - a.due)) move(v, false)
    order.length = 0
    elsewhere = false
    for (let i = 0; i < loops.length; i++) loops[i].tick()
    for (const one of scenes) one.update(ear, ctx.currentTime - scenesAt)
    scenesAt = ctx.currentTime
  }

  function state(body: Body) {
    mix.dive(body.water >= 3)
    if (body.health > 0 && body.shield > 0 && body.shield <= vitals.low && !body.shieldReturning) {
      low ??= loop('shield.low', { gain: .74 })
    } else if (low) { low.stop(); low = undefined }
    if (!body.shieldReturning) {
      // The page is ahead of the host that told of the return, so the shield is full there before the sound has latched. A whole new shield leaves more of it than that.
      const t = ctx.currentTime, latch = body.health > 0 && body.shield >= vitals.shield ? .5 : 0
      for (const v of voices) {
        if (!v.pan && v.id === 'shield.return' && !v.ended && v.started + v.clip.length - t > latch) silence(v, t)
      }
    }
    if (!ramReady && body.ramReady && body.health > 0) play('ram.ready')
    ramReady = body.ramReady
  }

  function dispose() {
    if (disposed) return
    disposed = true
    ended.abort()
    if (live) {
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('click', unlock, true)
      window.removeEventListener('keydown', unlock, true)
    }
    for (const voice of voices) silence(voice, ctx.currentTime)
    loops.length = voices.length = 0
    scenes.clear()
    samples.clear()
    mix.disconnect()
    if (live && !options.context) void live.close()
  }
  return { ready, listener, play, loop, scene, state, settings, mute, score, unlock, dispose }
}

export type ArenaAudio = ReturnType<typeof connect>
