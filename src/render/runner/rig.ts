// Turns what a runner does into a body. One rig per runner, all of them share the same bones and clips.
//
// Order of a frame: legs and trunk from clips by speed and way, one-time moves on top, the trunk turned to the aim,
// arms solved to the tool, feet held to the ground, loose parts last.
import {
  about, clamp, copy4, ease, lean, Mix, mix4, mul, mulInv, normal4, part4, push, reach, skin, smooth, spin, turnTo, wrap, Bones, type Clip,
} from './pose.ts'
import { Ragdoll } from './ragdoll.ts'
import { lay } from '../../sim/shapes.ts'
import { move as pace } from '../../sim/tuning.ts'

/** What the rig needs to know of a runner in a frame. Angles are radians, places and speeds are those of the world. */
export interface RunnerInput {
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  /** Turn to the left from -z, and up. */
  yaw: number; pitch: number
  /** Height of the eye above the soles, from 1.62 standing to 0.82 crouched. */
  eye: number
  grounded: boolean
  sliding: boolean
  /** 0 dry, 1 feet, 2 waist, 3 head under. */
  water: number
  tool: number
  tether: boolean
  tetherX: number; tetherY: number; tetherZ: number
  alive: boolean
}
/** Height and slope of the floor near a point. Returns false where there is none within reach. */
export type Ground = (x: number, y: number, z: number, out: { y: number; nx: number; ny: number; nz: number }) => boolean
/** What a falling body meets. */
export interface World {
  /** Moves a box that reaches `half` to every side from (x0, y0, z0) to (x1, y1, z1). True when it meets something. `t` is the share of the way that is free, and `inside` says that it began in something solid. */
  walls(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, half: number, out: { t: number; nx: number; ny: number; nz: number; inside: boolean }): boolean
  /** Height of the water over a place, or -Infinity. */
  surface(x: number, y: number, z: number): number
}

const WAYS = ['f', 'fl', 'l', 'bl', 'b', 'br', 'r', 'fr'] as const
/** Metres that one full cycle covers, and the share of it in which a foot stands. Ahead, backward and sideways, as in tools/forge/runner/gaits.py. */
export const GAITS = {
  run: { stride: [8.1 * 0.52, 8.1 * 0.48, 8.1 * 0.44], stand: [0.92 / (8.1 * 0.52), 0.84 / (8.1 * 0.48), 0.74 / (8.1 * 0.44)], speed: 8.1 },
  walk: { stride: [2.6 * 0.8, 2.6 * 0.72, 2.6 * 0.8], stand: [0.86 / (2.6 * 0.8), 0.78 / (2.6 * 0.72), 0.86 / (2.6 * 0.8)], speed: 2.6 },
  low: { stride: [4 * 0.58, 4 * 0.54, 4 * 0.58], stand: [0.82 / (4 * 0.58), 0.74 / (4 * 0.54), 0.82 / (4 * 0.58)], speed: 4 },
} as const
const TOOLS = ['riveter', 'breaker', 'arc', 'piledriver', 'plumbline'] as const
/** Way back in metres, turn up in radians, and push on the chest for one shot. */
const RECOIL = [[0.020, 0.022, 0.012], [0.070, 0.13, 0.07], [0.006, 0.006, 0.004], [0.095, 0.16, 0.10], [0.085, 0.10, 0.07]] as const
const EYE = 1.62, EYE_LOW = 0.82
const Ground_ = 0, Air = 1, Slide = 2, Swim = 3, Tread = 4, Hang = 5
const GAP = 0.45
/** A swimmer keeps the feet this far off the floor. */
const CLEAR = 0.015
/** Metres a second by which what is added to a foot of the clip may change in a slide or a swim. */
const CHANGE = 3
/** Points of the sole in the frame of the foot, and of the toes in theirs: up and back from the joint, half the width. */
const HEEL = [-0.104, 0.105, 0.064] as const, BALL = [-0.104, -0.105, 0.070] as const, TIP = [-0.100, -0.150] as const, TOES = [[-0.034, -0.07], [-0.018, -0.128]] as const
/**
 * Whoever is low in the air draws both legs up: how far each part turns about its own hinge from the pose of the kneel, in radians. Right is 0, left is 1.
 * Then both knees lie before the body and both heels under it. The hips come closer to the middle too, by so many metres to the right and to the back.
 */
const DRAWN = [['thigh', 0, 0.55], ['foot', 0, -0.5], ['toe', 0, -0.4], ['shin', 1, -0.35], ['foot', 1, -0.35]] as const, UNDER = [0.03, -0.065] as const
/** Half the thickness of a knee with its cap. */
const KNEE = 0.12
/** Metres from a bone to the armour over it, about. */
const THICK = 0.15
/** Metres that the steps move up a slope of one in one. */
const CLIMB = 0.45

interface Hold { frames: number; chestAt: Float32Array; chest: Float32Array; hand: Float32Array; handTurn: Float32Array; pole: Float32Array; other: Float32Array; otherTurn: Float32Array; otherPole: Float32Array; clip: Clip }

/** Names, lengths and hold poses that every rig reads. Made once. */
export class Anatomy {
  readonly bones: Bones
  readonly pelvis: number; readonly spine1: number; readonly spine2: number; readonly chest: number; readonly neck: number; readonly head: number
  /** Right, left. */
  readonly clav: number[]; readonly upper: number[]; readonly fore: number[]; readonly hand: number[]; readonly pauldron: number[]; readonly armtwist: number[]; readonly foretwist: number[]
  readonly thigh: number[]; readonly shin: number[]; readonly foot: number[]; readonly toe: number[]; readonly knee: number[]; readonly skirt: number[]
  readonly fingers: number[][]
  readonly ram: number; readonly ramhead: number; readonly ramvent: number
  readonly lengths: { upper: number; fore: number; thigh: number; shin: number }
  /** 1 for the pelvis and the legs. */
  readonly lower: Uint8Array
  /** What carries the shell of a shield: each bone of it, and the joint at its other end. The head and the shoulders are only their own joint: a raised arm is no chest. */
  readonly trunk: readonly (readonly [bone: number, end: number])[]
  readonly run: Clip[]; readonly walk: Clip[]; readonly low: Clip[]
  readonly holds: Hold[]
  /** Way of the right hand and turn of the tool while it is put away and drawn. */
  readonly away: Float32Array
  readonly draw: Float32Array
  readonly accents: { start: Float32Array; stop: Float32Array }

  constructor(bones: Bones) {
    this.bones = bones
    const id = (n: string) => bones.id(n), both = (n: string) => [id(n + 'R'), id(n + 'L')]
    this.pelvis = id('pelvis'); this.spine1 = id('spine1'); this.spine2 = id('spine2'); this.chest = id('chest'); this.neck = id('neck'); this.head = id('head')
    this.clav = both('clavicle'); this.upper = both('upperarm'); this.fore = both('forearm'); this.hand = both('hand'); this.pauldron = both('pauldron')
    this.armtwist = both('armtwist'); this.foretwist = both('foretwist'); this.thigh = both('thigh'); this.shin = both('shin'); this.foot = both('foot'); this.toe = both('toe'); this.knee = both('knee'); this.skirt = both('skirt')
    this.fingers = ['R', 'L'].map(s => ['index', 'middle', 'ring', 'thumb'].flatMap(f => [id(f + '1' + s), id(f + '2' + s)]))
    this.ram = id('ram'); this.ramhead = id('ramhead'); this.ramvent = id('ramvent')
    const far = (b: number) => Math.hypot(bones.offset[b * 3], bones.offset[b * 3 + 1], bones.offset[b * 3 + 2])
    this.lengths = { upper: far(this.fore[0]), fore: far(this.hand[0]), thigh: far(this.shin[0]), shin: far(this.foot[0]) }
    this.lower = Uint8Array.from(bones.names, n => /^(root|pelvis|thigh|shin|foot|toe|knee|skirt)/.test(n) ? 1 : 0)
    this.trunk = [[this.pelvis, this.spine1], [this.spine1, this.spine2], [this.spine2, this.chest], [this.chest, this.neck], [this.head, this.head],
      ...[0, 1].flatMap(s => [[this.thigh[s]!, this.shin[s]!], [this.shin[s]!, this.foot[s]!], [this.upper[s]!, this.upper[s]!]] as const)]
    const set = (kind: string) => WAYS.map(w => bones.clip(`${kind}_${w}`))
    this.run = set('run'); this.walk = set('walk'); this.low = set('low')
    this.holds = TOOLS.map(t => this.hold(bones.clip('hold_' + t)))
    this.away = this.path(bones.clip('lower'), 0); this.draw = this.path(bones.clip('lift'), -1)
    this.accents = { start: this.accent(bones.clip('start')), stop: this.accent(bones.clip('stop')) }
  }

  private solve(clip: Clip, frame: number) {
    const { bones } = this, n = bones.count, at = new Float32Array(n * 3), turn = new Float32Array(n * 4), turns = clip.turns.subarray(frame * n * 4, (frame + 1) * n * 4)
    for (let b = 0; b < n; b++) {
      const p = bones.parent[b]
      if (p < 0) { copy4(turn, 0, turns, 0); continue }
      if (b === this.pelvis) at.set(clip.hips.subarray(frame * 3, frame * 3 + 3), b * 3)
      else spin(at, b * 3, turn, p * 4, bones.offset[b * 3], bones.offset[b * 3 + 1], bones.offset[b * 3 + 2], at[p * 3], at[p * 3 + 1], at[p * 3 + 2])
      mul(turn, b * 4, turn, p * 4, turns, b * 4)
    }
    return { at, turn }
  }

  private hold(clip: Clip): Hold {
    const f = clip.frames, h: Hold = {
      frames: f, clip, chestAt: new Float32Array(f * 3), chest: new Float32Array(f * 4), hand: new Float32Array(f * 3), handTurn: new Float32Array(f * 4), pole: new Float32Array(f * 3),
      other: new Float32Array(f * 3), otherTurn: new Float32Array(f * 4), otherPole: new Float32Array(f * 3),
    }
    const inv = new Float32Array(4)
    for (let i = 0; i < f; i++) {
      const { at, turn } = this.solve(clip, i), c = this.chest, [r, l] = this.hand
      const rel = (out: Float32Array, b: number, from: number) => { for (let k = 0; k < 3; k++) out[i * 3 + k] = at[b * 3 + k] - at[from * 3 + k] }
      for (let k = 0; k < 3; k++) h.chestAt[i * 3 + k] = at[c * 3 + k]
      copy4(h.chest, i * 4, turn, c * 4)
      rel(h.hand, r, c)
      copy4(h.handTurn, i * 4, turn, r * 4)
      // Where an elbow points, seen from the line between shoulder and hand.
      const pole = (out: Float32Array, s: number) => { for (let k = 0; k < 3; k++) out[i * 3 + k] = at[this.fore[s] * 3 + k] - (at[this.upper[s] * 3 + k] + at[this.hand[s] * 3 + k]) / 2 }
      pole(h.pole, 0); pole(h.otherPole, 1)
      turnTo(inv, 0, -turn[r * 4], -turn[r * 4 + 1], -turn[r * 4 + 2], turn[r * 4 + 3])
      spin(h.other, i * 3, inv, 0, at[l * 3] - at[r * 3], at[l * 3 + 1] - at[r * 3 + 1], at[l * 3 + 2] - at[r * 3 + 2])
      mulInv(h.otherTurn, i * 4, turn, r * 4, turn, l * 4)
    }
    return h
  }

  /** Way of the right hand against the frame in which the tool is up: x, y, z, turn up. */
  private path(clip: Clip, up: number): Float32Array {
    const out = new Float32Array(clip.frames * 4), r = this.hand[0], still = this.solve(clip, up < 0 ? clip.frames - 1 : up), q = new Float32Array(4)
    for (let f = 0; f < clip.frames; f++) {
      const { at, turn } = this.solve(clip, f)
      for (let k = 0; k < 3; k++) out[f * 4 + k] = at[r * 3 + k] - still.at[r * 3 + k]
      turnTo(q, 0, -still.turn[r * 4], -still.turn[r * 4 + 1], -still.turn[r * 4 + 2], still.turn[r * 4 + 3])
      mul(q, 0, turn, r * 4, q, 0)
      out[f * 4 + 3] = 2 * Math.atan2(q[0], q[3])
    }
    return out
  }

  /** Lean ahead and height of the pelvis in an accent. */
  private accent(clip: Clip): Float32Array {
    const out = new Float32Array(clip.frames * 2), n = this.bones.count * 4
    for (let f = 0; f < clip.frames; f++) {
      out[f * 2] = 2 * Math.atan2(clip.turns[f * n + this.pelvis * 4], clip.turns[f * n + this.pelvis * 4 + 3])
      out[f * 2 + 1] = clip.hips[f * 3 + 1] - this.bones.offset[this.pelvis * 3 + 1]
    }
    return out
  }
}

/** Follows `v` and settles softly below `top`. */
const stop = (v: number, top: number) => v < top * 0.6 ? v : top * (0.6 + 0.4 * Math.tanh((v - top * 0.6) / (top * 0.4)))

/** A move that plays once. */
interface Move { clip: Clip | null; time: number; in: number; out: number; /** Stay on the last frame. */ stay: boolean; speed: number }
const move = (): Move => ({ clip: null, time: 0, in: 0.04, out: 0.1, stay: false, speed: 1 })
function strength(m: Move) {
  if (!m.clip) return 0
  const left = m.clip.seconds - m.time
  return Math.min(m.in > 0 ? smooth(0, m.in, m.time) : 1, m.stay ? 1 : smooth(0, m.out, left))
}

interface Foot {
  /** Place where it stands in the world, and its heading there. */
  x: number; z: number; yaw: number
  /** What has to be added to the clip to stay there. */
  ox: number; oz: number; oyaw: number
  held: boolean
  /** Runs from 0 to 1 while the foot changes its place in a stand. */
  step: number
  sx: number; sz: number; syaw: number
  lift: number
  /** The floor that carries this foot: its height at (bx, bz) and how much it rises along each axis of the runner. */
  under: number; bx: number; bz: number; ax: number; az: number
  /** The floor met in the frame before, in the world, and how far the foot is still from it after a step up or down. */
  known: boolean; px: number; pz: number; level: number; gx: number; gz: number; off: number
}
const foot = (): Foot => ({ x: 0, z: 0, yaw: 0, ox: 0, oz: 0, oyaw: 0, held: false, step: 1, sx: 0, sz: 0, syaw: 0, lift: 0, under: 0, bx: 0, bz: 0, ax: 0, az: 0, known: false, px: 0, pz: 0, level: 0, gx: 0, gz: 0, off: 0 })

// Work space shared by all rigs. They are updated one after the other.
const q0 = new Float64Array(4), q1 = new Float64Array(4), q2 = new Float64Array(4), q3 = new Float64Array(4), under = new Float64Array(4)
const chestWas = new Float64Array(3), v0 = new Float64Array(3), v1 = new Float64Array(3), v2 = new Float64Array(3)
const D = new Float64Array(4), H = new Float64Array(4), wrist = new Float64Array(3), wristTurn = new Float64Array(4), other = new Float64Array(3), otherTurn = new Float64Array(4), pole = new Float64Array(3), otherPole = new Float64Array(3)
const armClip = new Float64Array(12)
const floor = { y: 0, nx: 0, ny: 1, nz: 0 }
/** Height of the floor of a foot at a place of the runner. */
const floorAt = (f: Foot, x: number, z: number) => f.under + f.ax * (x - f.bx) + f.az * (z - f.bz)

export class RunnerRig {
  readonly anatomy: Anatomy
  /** Places and turns of all bones, in the space of the root: at the soles, turned by the yaw. */
  readonly at: Float64Array
  readonly turn: Float64Array
  /** Tool to show. It changes in the middle of a swap. */
  tool = 0
  /** Set it to let the feet follow slopes and steps. */
  ground: Ground | null = null
  /** Set it to keep a falling body out of walls and to let it sink in water. */
  world: World | null = null
  ragdoll: Ragdoll | null = null

  private readonly base: Mix
  private readonly spare: Mix
  private readonly state = new Float64Array([1, 0, 0, 0, 0, 0])
  private readonly ways = new Float64Array([1, 0, 0, 0, 0, 0, 0, 0])
  private readonly feet = [foot(), foot()]
  private readonly whole = move()
  private readonly arm = move()
  private readonly flinch = { time: 9, f: 0, r: 0, power: 0 }
  private readonly accent = { time: 9, which: null as Float32Array | null, x: 0, z: 0, power: 1 }
  private phase = 0
  private clock: number
  private crouch = 0
  private moving = 0
  private pace = 0
  private fresh = true
  private was = { vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, sliding: false, speed: 0, x: 0, z: 0 }
  private ax = 0; private az = 0
  private dip = 0; private dipSpeed = 0
  private back = 0; private backSpeed = 0; private rise = 0; private riseSpeed = 0; private shove = 0
  private sway = 0; private nod = 0
  private facing = 0
  /** Radians a second that the runner turns, a little late. */
  private turning = 0
  /** How much of the body is low in the air or in the water. */
  private aloft = 0
  /** Seconds since the last turn. Then the feet come under the body again. */
  private calm = 0
  private dive = 0
  private aimTurn = 0
  private drop = 0
  /** How much the floor under the feet rises to the right and to the back. */
  private slopeX = 0
  private slopeZ = 0
  private swap = 9
  private swapTo = 0
  private armLeft = 0; private armRight = 0
  private armLeft_ = 1
  /** The left hand on its way between two tools: place and turn. */
  private readonly left = { on: 0, since: 9, from: new Float64Array(7), last: new Float64Array(7) }
  private busy = 0
  /** How far the left elbow swings in, a little late. */
  private tuck = 0

  constructor(anatomy: Anatomy, seed = 0) {
    this.anatomy = anatomy
    const n = anatomy.bones.count
    this.at = new Float64Array(n * 3); this.turn = new Float64Array(n * 4)
    this.base = new Mix(anatomy.bones); this.spare = new Mix(anatomy.bones)
    this.clock = seed * 1.37
  }

  /** Forgets everything, for a spawn or a jump to another place. */
  reset() {
    this.fresh = true
    this.ragdoll = null
    this.whole.clip = this.arm.clip = null
    this.flinch.time = this.accent.time = this.swap = 9
    this.dip = this.dipSpeed = this.back = this.backSpeed = this.rise = this.riseSpeed = this.shove = this.ax = this.az = 0
    this.state.fill(0); this.state[0] = 1
    for (const f of this.feet) Object.assign(f, foot())
  }

  // Moves -------------------------------------------------------------------------------------------------------
  private play(m: Move, name: string, fadeIn: number, fadeOut: number, stay = false, speed = 1) {
    m.clip = this.anatomy.bones.clip(name); m.time = 0; m.in = fadeIn; m.out = fadeOut; m.stay = stay; m.speed = speed
  }
  fire(tool = this.tool) {
    const [back, up, chest] = RECOIL[tool] ?? RECOIL[0]
    this.backSpeed += back * 62; this.riseSpeed += up * 62; this.shove = Math.min(0.16, this.shove + chest)
    this.busy = 0.6
  }
  jump() { this.play(this.whole, 'jump', 0.05, 0.12) }
  /** The normal of the wall, in the world. */
  kick(nx: number, nz: number) { const right = nx * Math.cos(this.was.yaw) - nz * Math.sin(this.was.yaw); this.play(this.whole, right > 0 ? 'kick_l' : 'kick_r', 0.045, 0.14) }
  land(speed: number) {
    const v = this.was.speed
    this.dipSpeed -= clamp(speed, 0, 16) * 0.16
    if (v < 3 && !this.was.sliding) this.play(this.whole, speed > 9 ? 'land_heavy' : 'land_light', 0.03, 0.16)
  }
  ramUp(on: 'air' | 'surface' | 'runner' | 'projectile' | 'target' = 'air', pitch = 0) {
    this.play(this.arm, pitch < -0.7 ? 'ram_d' : on === 'projectile' || on === 'runner' ? 'ram_s' : 'ram_f', 0.032, 0.16)
  }
  throw() { this.play(this.arm, 'throw', 0.085, 0.18) }
  /** The way the hit pushes, in the world. */
  hit(dx: number, dz: number, amount: number) {
    const l = Math.hypot(dx, dz) || 1, s = Math.sin(this.was.yaw), c = Math.cos(this.was.yaw)
    this.flinch.f = (-dx * s - dz * c) / l; this.flinch.r = (dx * c - dz * s) / l
    this.flinch.power = clamp(0.35 + amount / 55, 0.4, 1.25); this.flinch.time = 0
  }
  /** Their shield burst: a blow through the whole body, the way the hit that did it pushed. */
  stagger() { const { flinch } = this; if (flinch.time > 0) { flinch.f = -1; flinch.r = 0 } flinch.power = 1.6; flinch.time = 0 }
  win(which: 'a' | 'b') { this.play(this.whole, 'win_' + which, 0.2, 0.2, true) }
  /** Hands the body over to gravity. (vx, vy, vz) is its speed at that moment. Whoever `drowned` is not thrown. */
  die(vx: number, vy: number, vz: number, drowned = false) {
    if (this.ragdoll || this.fresh) return
    this.ragdoll = new Ragdoll(this.anatomy, this.at, this.turn, this.was.yaw, vx, vy, vz, drowned)
  }

  // Frame -------------------------------------------------------------------------------------------------------
  update(r: RunnerInput, dt: number) {
    dt = clamp(dt, 0, 0.1)
    this.clock += dt
    const a = this.anatomy, was = this.was
    if (!r.alive) {
      if (!this.ragdoll) this.die(r.vx, r.vy, r.vz)
      if (this.ragdoll) { this.ragdoll.step(dt, r, this.ground, this.world); this.ragdoll.write(this.at, this.turn, r); return }
    } else if (this.ragdoll) this.reset()

    const s = Math.sin(r.yaw), c = Math.cos(r.yaw), ahead = -r.vx * s - r.vz * c, right = r.vx * c - r.vz * s, speed = Math.hypot(ahead, right)
    if (this.fresh || Math.hypot(r.x - was.x, r.z - was.z) > 3) {
      Object.assign(was, { vx: r.vx, vy: r.vy, vz: r.vz, yaw: r.yaw, grounded: r.grounded, sliding: r.sliding, speed })
      this.tool = this.swapTo = r.tool
      for (const f of this.feet) f.held = false
      this.crouch = clamp((EYE - r.eye) / (EYE - EYE_LOW), 0, 1)
    }
    const swift = Math.max(dt, 1e-3)
    this.notice(r, speed)

    // How it moves: a share for every state, all of them ease toward the one that holds now.
    const now = r.tether && !r.grounded ? Hang : r.sliding && r.water < 2 ? Slide : r.water >= 2 && !r.grounded ? (Math.hypot(speed, r.vy) > 1.5 ? Swim : Tread) : r.grounded ? Ground_ : Air
    const pull = this.fresh ? 1 : ease(dt, now === Slide ? 0.075 : now === Air ? 0.05 : now === Ground_ ? 0.055 + 0.03 * this.state[Slide] : now === Hang ? 0.11 : 0.11 - 0.06 * this.state[Slide])
    let sum = 0
    for (let i = 0; i < 6; i++) sum += this.state[i] += ((i === now ? 1 : 0) - this.state[i]) * pull
    for (let i = 0; i < 6; i++) this.state[i] /= sum
    // As low as the eye in every picture, because shots look for the body there.
    this.crouch = clamp((EYE - r.eye) / (EYE - EYE_LOW), 0, 1)
    this.aloft = (this.state[Air] + this.state[Swim] + this.state[Tread]) * this.crouch
    // Nobody lies in a slide before the eye is down.
    const early = this.state[Slide] - this.crouch
    if (early > 0) { this.state[Slide] -= early; this.state[Ground_] += early }

    const travel = speed > 0.2 ? Math.atan2(-right, ahead) : 0
    this.pose(r, travel, speed, ahead, right, dt)

    // Pushes: lean into speed changes and turns, dips after a landing.
    const px = (r.vx - was.vx) / swift, pz = (r.vz - was.vz) / swift, calm = ease(dt, 0.075), top = 60
    const pushAhead = clamp(-px * s - pz * c, -top, top), pushRight = clamp(px * c - pz * s, -top, top)
    this.ax += (pushRight - this.ax) * calm; this.az += (pushAhead - this.az) * calm
    this.dipSpeed += (-this.dip * 420 - this.dipSpeed * 27) * dt; this.dip = clamp(this.dip + this.dipSpeed * dt, -0.34, 0.06)
    this.hips(r, travel, speed, dt)
    // The hips lean with the floor that the feet find. In the first picture the feet look first.
    if (this.fresh) { this.legs(r, travel, speed, dt); this.hips(r, travel, speed, dt) }
    this.trunk(r, dt)
    this.arms(r, dt)
    this.legs(r, travel, speed, dt)
    this.loose()
    Object.assign(was, { vx: r.vx, vy: r.vy, vz: r.vz, yaw: r.yaw, grounded: r.grounded, sliding: r.sliding, speed, x: r.x, z: r.z })
    this.fresh = false
    void a
  }

  /** Starts the moves that follow from the state alone. */
  private notice(r: RunnerInput, speed: number) {
    const { was, whole, accent } = this
    if (!r.grounded && whole.clip?.name.startsWith('land')) whole.clip = null
    if (whole.clip?.name.startsWith('land') && speed > 3.5) whole.time = Math.max(whole.time, whole.clip.seconds - whole.out)
    if (r.grounded && whole.clip && /^(jump|kick)/.test(whole.clip.name) && whole.time > 0.05) whole.time = Math.max(whole.time, whole.clip.seconds - whole.out * 0.6)
    const push = (which: Float32Array, x: number, z: number, power: number) => { const l = Math.hypot(x, z) || 1; accent.which = which; accent.time = 0; accent.x = x / l; accent.z = z / l; accent.power = power }
    if (r.grounded && was.grounded && !r.sliding && this.crouch < 0.5) {
      this.pace += (speed - this.pace) * 0.2
      if (speed > 2.4 && was.speed <= 2.4) push(this.anatomy.accents.start, r.vx, r.vz, 0.5)
      if (speed < 5 && was.speed >= 5) push(this.anatomy.accents.stop, was.vx, was.vz, 1)
    }
    if (r.tool !== this.swapTo) { this.swapTo = r.tool; this.swap = 0 }
  }

  /** Everything that comes straight from clips. */
  private pose(r: RunnerInput, travel: number, speed: number, ahead: number, right: number, dt: number) {
    const a = this.anatomy, { bones } = a, { base, spare, state, ways } = this
    base.clear()
    // The eight ways. Each share follows its target, so a change of keys turns the legs within a tenth of a second.
    const around = travel / (Math.PI / 4), near = Math.floor(around), t = around - near, turnover = ease(dt, 0.07)
    let sum = 0
    for (let i = 0; i < 8; i++) {
      const to = speed < 0.2 ? ways[i] : i === ((near % 8) + 8) % 8 ? 1 - t : i === (((near + 1) % 8) + 8) % 8 ? t : 0
      sum += ways[i] += (to - ways[i]) * turnover
    }
    const backward = (ways[3] + ways[4] + ways[5]) / sum, sideways = (ways[2] + ways[6]) / sum
    this.moving += (smooth(0.3, 1.5, speed) - this.moving) * ease(dt, 0.06)
    this.backing = backward
    const { aloft } = this, go = this.moving, low = this.crouch, fast = smooth(2.4, 5.8, speed)
    const share = { run: (1 - low) * fast, walk: (1 - low) * (1 - fast), low }
    let stride = 0, stand = 0
    for (const k of ['run', 'walk', 'low'] as const) {
      const g = GAITS[k]
      stride += share[k] * (g.stride[0] + (g.stride[1] - g.stride[0]) * backward + (g.stride[2] - g.stride[0]) * sideways)
      stand += share[k] * (g.stand[0] + (g.stand[1] - g.stand[0]) * backward + (g.stand[2] - g.stand[0]) * sideways)
    }
    // Faster than the clip: a little more steps, then longer ones. Slower than a walk: shorter ones.
    const full = share.run * 8.1 + share.walk * 2.6 + share.low * 4, over = speed / full
    const longer = over > 1 ? Math.max(1, over / 1.16) : over < 1 && (fast < 0.02 || low > 0.5) ? 0.42 + 0.58 * over : 1
    this.stride = Math.min(1.45, longer)
    if (state[Ground_] > 0.02) this.phase = (this.phase + dt * speed / (stride * longer)) % 1
    this.stand = stand

    const w = state[Ground_]
    if (w > 0.004) {
      if (go < 0.996) {
        base.add(bones.clip('idle'), (this.clock / 4.4) % 1, w * (1 - go) * (1 - low))
        base.add(bones.clip('low'), (this.clock / 3.2) % 1, w * (1 - go) * low)
      }
      if (go > 0.004) for (let i = 0; i < 8; i++) {
        const v = w * go * ways[i] / sum
        if (v < 0.004) continue
        base.add(a.run[i], this.phase, v * share.run)
        base.add(a.walk[i], this.phase, v * share.walk)
        base.add(a.low[i], this.phase, v * share.low)
      }
    }
    if (state[Air] > 0.004) {
      const up = state[Air] * (1 - low), down = smooth(2.5, -5, r.vy)
      base.add(bones.clip('rise'), (this.clock / 1.1) % 1, up * (1 - down))
      base.add(bones.clip('fall'), (this.clock / 0.9) % 1, up * down)
    }
    if (aloft > 0.004) base.add(bones.clip('low'), (this.clock / 3.2) % 1, aloft)
    if (state[Slide] > 0.004) base.add(bones.clip('slide'), (this.clock / 0.9) % 1, state[Slide])
    if (state[Swim] > 0.004) base.add(bones.clip('swim'), (this.clock / 1.1) % 1, state[Swim] * (1 - low))
    if (state[Tread] > 0.004) base.add(bones.clip('tread'), (this.clock / 1.5) % 1, state[Tread] * (1 - low))
    if (state[Hang] > 0.004) base.add(bones.clip('hang'), (this.clock / 1.7) % 1, state[Hang])
    base.done()
    if (aloft > 0.004) for (const [part, side, angle] of DRAWN) { const b = a[part][side] * 4; about(q0, 0, 1, 0, 0, angle * aloft); mul(base.turns, b, base.turns, b, q0, 0) }

    // Whoever swims low draws up the legs, and the free arm still strokes.
    if (state[Swim] > 0.004 && low > 0) {
      spare.clear(); spare.add(bones.clip('swim'), (this.clock / 1.1) % 1, 1)
      for (const part of [a.clav, a.upper, a.fore, a.hand]) { const b = part[1] * 4; mix4(base.turns, b, base.turns, b, spare.turns, b, state[Swim] * low) }
    }

    const { whole, arm } = this
    for (const m of [whole, arm]) {
      if (!m.clip) continue
      m.time += dt * m.speed
      if (m.time >= m.clip.seconds) { if (m.stay) m.time = m.clip.seconds; else { m.clip = null; continue } }
      const k = this.share(m)
      spare.clear()
      spare.add(m.clip, m.time / m.clip.seconds, 1)
      // A blow of the arm moves the legs only in a stand.
      this.lay(spare, k, m === whole ? k : k * state[Ground_] * (1 - this.moving) * (1 - low))
    }
    this.busy = Math.max(0, this.busy - dt)
    void ahead; void right
  }
  /** How much a move shows. The clips of a jump, a kick and a landing have somebody upright, so they fade as the body goes low. */
  private share(m: Move) { return strength(m) * (/^(jump|kick|land)/.test(m.clip?.name ?? '') ? 1 - this.crouch : 1) }
  private stride = 1
  private stand = 0.2

  /** Puts a pose over the base, with a share for the upper and one for the lower half. */
  private lay(from: Mix, upper: number, lower: number) {
    const o = this.base.turns, q = from.turns, half = this.anatomy.lower
    for (let b = 1; b < half.length; b++) { const t = half[b] ? lower : upper; if (t > 0) mix4(o, b * 4, o, b * 4, q, b * 4, t) }
    for (let k = 0; k < 3; k++) this.base.hips[k] += (from.hips[k] - this.base.hips[k]) * lower
    this.base.ram += (from.ram - this.base.ram) * upper
  }

  private hips(r: RunnerInput, travel: number, speed: number, dt: number) {
    const a = this.anatomy, { at, turn, state, base, accent } = this, p = a.pelvis
    const air = state[Air], ground = state[Ground_], s = Math.sin(r.yaw), c = Math.cos(r.yaw)
    // Slides, swims and swings point the body along its way, as far as the back allows.
    const along = state[Slide] + state[Swim], hang = state[Hang]
    let to = 0
    if (hang > 0.01) { const dx = r.tetherX - r.x, dz = r.tetherZ - r.z;
      // Past the anchor the line runs behind the back. The body stays on the side that it was on, and comes round in its own time.
      const way = wrap(Math.atan2(-dx, -dz) - r.yaw), side = Math.abs(way) > 2.6 && this.aimTurn ? Math.sign(this.aimTurn) * Math.abs(way) : way
      this.aimTurn += (clamp(side, -1.6, 1.6) - this.aimTurn) * ease(dt, 0.10)
    } else this.aimTurn = 0
    if (along > hang) to = clamp(Math.abs(travel) > 2.2 ? wrap(travel + Math.PI) : travel, -1.15, 1.15) * (speed > 0.6 ? 1 : 0)
    else if (hang > 0.01) to = clamp(this.aimTurn, -1.2, 1.2) * 0.75
    this.facing += wrap(to - this.facing) * ease(dt, 0.08)
    // In a turn on the spot the hips go ahead of the shoulders, and the feet step after them.
    this.turning += (clamp(wrap(r.yaw - this.was.yaw) / Math.max(dt, 1e-3), -14, 14) - this.turning) * ease(dt, 0.05)
    this.calm = Math.abs(this.turning) < 0.4 ? this.calm + dt : 0
    const still = ground * (1 - this.moving)
    const swim = state[Swim]
    this.dive += ((swim > 0.01 ? Math.atan2(r.vy, Math.max(speed, 0.5)) : 0) - this.dive) * ease(dt, 0.15)

    let ahead = clamp(this.az * 0.0035, -0.12, 0.10), right = clamp(this.ax * 0.0080, -0.20, 0.20), high = 0
    if (accent.which) {
      accent.time += dt
      const f = Math.min(Math.floor(accent.time * 60), accent.which.length / 2 - 1), k = ground
      if (f >= accent.which.length / 2 - 1) accent.which = null
      else {
        // The clip leans ahead with a negative angle.
        const tip = -accent.which[f * 2] * k * accent.power
        ahead += tip * (-accent.x * s - accent.z * c); right += tip * (accent.x * c - accent.z * s); high += accent.which[f * 2 + 1] * k
      }
    }
    ahead *= ground + air * 0.55; right *= ground + air * 0.7
    // Weight goes against the way of a fall and with the way of a flight.
    ahead += air * clamp((-r.vx * s - r.vz * c) * 0.008, -0.10, 0.12); right += air * clamp((r.vx * c - r.vz * s) * 0.010, -0.12, 0.12)
    // Into a hill, and back on the way down.
    ahead += clamp(-this.slopeZ * 0.12, -0.07, 0.07) * ground; right += clamp(this.slopeX * 0.12, -0.07, 0.07) * ground
    this.tip = right
    lean(q0, 0, -ahead, right, 0)
    const steep = Math.hypot(this.slopeX, this.slopeZ)
    // A slide lies on the slope.
    if (state[Slide] > 0.01 && steep > 0.01) { about(q1, 0, -this.slopeZ / steep, 0, this.slopeX / steep, Math.atan(steep) * state[Slide]); mul(q0, 0, q1, 0, q0, 0) }
    about(q1, 0, 0, 1, 0, this.facing * Math.max(along, hang) + clamp(this.turning * 0.035, -0.26, 0.26) * still)
    mul(q0, 0, q0, 0, q1, 0)
    // A swimmer lies aslant, and no flatter than this, because shots look for an upright body.
    if (swim > 0.01) { about(q1, 0, 1, 0, 0, (0.55 + clamp(this.dive, -1, 1) * 0.3) * swim); mul(q0, 0, q0, 0, q1, 0) }
    // The lean pivots near the feet, so the body moves over them.
    const x = base.hips[0], y = base.hips[1], z = base.hips[2], from = ground > 0.5 ? 0.12 : y
    spin(at, p * 3, q0, 0, x, y - from, z, 0, from + high + this.dip * (ground + 0.4 * state[Slide]) + this.drop * state[Slide], 0)
    // The hips go first, with more lean than the legs under them.
    lean(q1, 0, 0, right * 0.35 * ground, 0); mul(q0, 0, q1, 0, q0, 0)
    mul(turn, p * 4, q0, 0, base.turns, p * 4)
  }

  private trunk(r: RunnerInput, dt: number) {
    const a = this.anatomy, { bones } = a, { at, turn, state, base, flinch, whole, arm } = this, t = base.turns
    for (let i = 0; i < 3; i++) chestWas[i] = at[a.chest * 3 + i]
    turnTo(turn, 0, 0, 0, 0, 1)
    at[0] = at[1] = at[2] = 0
    // A flinch bends the back in the way of the hit, on top of everything.
    flinch.time += dt
    if (flinch.time < 0.34) {
      const f = flinch.time / 0.34, k = flinch.power
      this.add(bones.clip(flinch.f > 0 ? 'flinch_b' : 'flinch_f'), f, Math.abs(flinch.f) * k)
      this.add(bones.clip(flinch.r > 0 ? 'flinch_l' : 'flinch_r'), f, Math.abs(flinch.r) * k)
    }
    const link = (b: number) => {
      const p = bones.parent[b], i = b * 3
      spin(at, i, turn, p * 4, bones.offset[i], bones.offset[i + 1], bones.offset[i + 2], at[p * 3], at[p * 3 + 1], at[p * 3 + 2])
      mul(turn, b * 4, turn, p * 4, t, b * 4)
    }
    link(a.spine1); link(a.spine2); link(a.chest)

    // Turn the chest to the aim and spread the turn over the back.
    const pitch = clamp(r.pitch, -1.55, 1.55), h = a.holds[this.tool] ?? a.holds[0], x = this.sample = clamp((pitch + 1.5533) / 0.77667, 0, h.frames - 1), f = Math.min(Math.floor(x), h.frames - 2), u = x - f
    mix4(H, 0, h.chest, f * 4, h.chest, f * 4 + 4, u)
    // At speed the chest leans the way it goes, over the tool. The clips lean the hips.
    const go = state[Ground_] * (1 - this.crouch) / 8.1, s = Math.sin(r.yaw), cos = Math.cos(r.yaw), ahead = clamp((-r.vx * s - r.vz * cos) * go, -1, 1), side = clamp((r.vx * cos - r.vz * s) * go, -1, 1), { brace } = this
    brace.ahead += ((ahead > 0 ? ahead * 0.31 : ahead * -0.03) + Math.abs(side) * 0.07 - brace.ahead) * ease(dt, 0.09)
    // Sideways the hips lead. The shoulders stay behind them, level at first, and follow only a little.
    brace.right += (side * 0.05 - this.tip * 0.5 - brace.right) * ease(dt, 0.12)
    brace.on += (Math.min(1, Math.hypot(ahead, side)) - brace.on) * ease(dt, 0.09)
    // With each step the shoulders turn against the hips.
    about(q1, 0, 0, 1, 0, -0.13 * brace.on * (1 - 2 * this.backing) * Math.cos(this.phase * 2 * Math.PI - 0.4)); mul(H, 0, q1, 0, H, 0)
    lean(q1, 0, -brace.ahead, brace.right, 0)
    mul(H, 0, q1, 0, H, 0)
    const hang = state[Hang], yaw = hang > 0.01 ? clamp(this.aimTurn, -1.5, 1.5) * hang : 0
    if (yaw) { about(q1, 0, 0, 1, 0, yaw); mul(H, 0, q1, 0, H, 0) }
    const strike = strength(arm), show = whole.stay ? strength(whole) : 0
    let hold = state[Ground_] * (0.80 - 0.45 * this.crouch) + state[Air] * 0.66 - this.aloft * 0.31 + state[Slide] * 0.52 + state[Swim] * 0.30 + state[Tread] * 0.72 + state[Hang] * 0.5
    if (whole.clip && !whole.stay) hold *= 1 - 0.25 * this.share(whole)
    hold *= (1 - 0.72 * strike) * (1 - show)
    mix4(q0, 0, turn, a.chest * 4, H, 0, hold)
    // A shot pushes the chest back.
    this.shove *= Math.exp(-dt / 0.06)
    if (this.shove > 1e-3) { about(q1, 0, 1, 0, 0, this.shove); mul(q0, 0, q1, 0, q0, 0) }
    turnTo(q1, 0, -turn[a.chest * 4], -turn[a.chest * 4 + 1], -turn[a.chest * 4 + 2], turn[a.chest * 4 + 3])
    mul(q1, 0, q0, 0, q1, 0)
    part4(q2, 0, q1, 0, 0.33); part4(q3, 0, q1, 0, 0.67)
    const c = a.chest * 4, s1 = a.spine1 * 4, s2 = a.spine2 * 4
    mul(turn, s1, q2, 0, turn, s1); mul(turn, s2, q3, 0, turn, s2); copy4(turn, c, q0, 0)
    for (const b of [a.spine2, a.chest]) { const p = bones.parent[b], i = b * 3; spin(at, i, turn, p * 4, bones.offset[i], bones.offset[i + 1], bones.offset[i + 2], at[p * 3], at[p * 3 + 1], at[p * 3 + 2]) }

    // The head looks where the runner looks. It keeps a little of the clip.
    this.nod += (pitch - this.nod) * ease(dt, 0.03)
    link(a.neck); link(a.head)
    // Low and looking at the floor, it stays up, clear of the arms.
    lean(q2, 0, this.nod * (0.9 - 0.32 * this.crouch * smooth(0.5, 1.2, -this.nod)), 0, 0)
    const face = 0.92 * (1 - show) * (1 - 0.3 * strike)
    mix4(q3, 0, turn, a.head * 4, q2, 0, face)
    if (flinch.time < 0.34) { mulInv(q2, 0, bones.turn, a.head * 4, t, a.head * 4); part4(q2, 0, q2, 0, 0.6); mul(q3, 0, q3, 0, q2, 0) }
    // The collar stops the helmet. Beyond that the runner looks with the eyes.
    mulInv(q2, 0, turn, c, q3, 0)
    const tip = wrap(2 * Math.atan2(q2[0], q2[3])), held = tip > 0 ? stop(tip, 0.52) : -stop(-tip, 0.62)
    if (held !== tip) { about(q1, 0, 1, 0, 0, held - tip); mul(q3, 0, q3, 0, q1, 0) }
    mix4(q2, 0, turn, c, q3, 0, 0.45)
    copy4(turn, a.neck * 4, q2, 0)
    const i = a.head * 3, n = a.neck
    spin(at, i, turn, n * 4, bones.offset[i], bones.offset[i + 1], bones.offset[i + 2], at[n * 3], at[n * 3 + 1], at[n * 3 + 2])
    copy4(turn, a.head * 4, q3, 0)
    if (this.aloft > 0.004) this.closer(q3)
    this.level(r, pitch, Math.hypot(r.vx, r.vz), 1 - show)
  }
  /** The trunk carries the helmet to the place where the host looks for it, so others hit the head where they see it. */
  private level(r: RunnerInput, pitch: number, speed: number, free: number) {
    const a = this.anatomy, { at, turn, state } = this, h = a.head, p = lay(r.eye, pitch, state[Ground_] * Math.min(1, speed / pace.run), 1 - state[Ground_] - state[Slide], state[Slide])
    spin(v0, 0, turn, h * 4, 0, 0.077, 0, at[h * 3], at[h * 3 + 1], at[h * 3 + 2])
    v0[1] -= r.eye + p[1]; v0[2] += p[0]
    // On a slope the legs are short enough as it is, so there nothing lifts the body.
    if (v0[1] < 0) v0[1] *= 1 - smooth(0.1, 0.4, Math.hypot(this.slopeX, this.slopeZ))
    for (const b of [a.pelvis, a.spine1, a.spine2, a.chest, a.neck, a.head]) for (let i = 0; i < 3; i++) at[b * 3 + i] -= v0[i] * free
  }
  /** Low in the air the hips come closer to the middle, and the back turns about them as one piece. The helmet stays over its spot and at its height. `face` is the turn of the helmet, which does not change. */
  private closer(face: Float64Array) {
    const a = this.anatomy, { offset } = a.bones, { at, turn, aloft } = this, p = a.pelvis * 3, n = a.neck * 3, h = a.head * 3
    const px = at[p], py = at[p + 1], pz = at[p + 2], x = px + UNDER[0] * aloft, z = pz + UNDER[1] * aloft
    mix4(q2, 0, turn, a.chest * 4, face, 0, 0.45)
    spin(v0, 0, q2, 0, offset[h], offset[h + 1], offset[h + 2], at[n], at[n + 1], at[n + 2])
    spin(v0, 0, face, 0, 0, 0.051, 0, v0[0], v0[1], v0[2])
    const ux = v0[0] - px, uy = v0[1] - py, uz = v0[2] - pz, wx = v0[0] - x, wz = v0[2] - z, wy = Math.sqrt(Math.max(0.04, ux * ux + uy * uy + uz * uz - wx * wx - wz * wz)), y = v0[1] - wy
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, wide = Math.hypot(nx, ny, nz)
    if (wide < 1e-9) return
    about(q1, 0, nx / wide, ny / wide, nz / wide, Math.atan2(wide, ux * wx + uy * wy + uz * wz))
    for (const b of [a.pelvis, a.spine1, a.spine2, a.chest, a.neck]) {
      const i = b * 3
      spin(at, i, q1, 0, at[i] - px, at[i + 1] - py, at[i + 2] - pz, x, y, z); mul(turn, b * 4, q1, 0, turn, b * 4)
    }
  }
  private sample = 2
  /** The lean of the chest at speed, and how far the shoulders come ahead behind the tool. */
  /** Share of the steps that go backward. */
  private backing = 0
  private brace = { ahead: 0, right: 0, on: 0 }
  /** How far the whole body leans to the right to gain or lose speed. */
  private tip = 0

  /** Adds the difference between a clip and the rest pose to the back, neck and shoulders. */
  private add(clip: Clip, phase: number, share: number) {
    const a = this.anatomy, n = a.bones.count * 4, f = Math.min(Math.round(phase * (clip.frames - 1)), clip.frames - 1) * n, t = this.base.turns
    for (const b of [a.pelvis, a.spine1, a.spine2, a.chest, a.neck, a.head, a.clav[0], a.clav[1]]) {
      mulInv(q0, 0, a.bones.turn, b * 4, clip.turns, f + b * 4)
      part4(q0, 0, q0, 0, share)
      const o = b === a.pelvis ? this.turn : t
      mul(o, b * 4, o, b * 4, q0, 0)
    }
  }

  private arms(r: RunnerInput, dt: number) {
    const a = this.anatomy, { bones, lengths } = a, { at, turn, state, base, whole, arm } = this, t = base.turns
    const held = this.tool, h = a.holds[held] ?? a.holds[0], f = Math.min(Math.floor(this.sample), h.frames - 2), u = this.sample - f
    // Springs of the tool in the hands.
    this.backSpeed += (-this.back * 900 - this.backSpeed * 42) * dt; this.back += this.backSpeed * dt
    this.riseSpeed += (-this.rise * 620 - this.riseSpeed * 34) * dt; this.rise += this.riseSpeed * dt
    const spinning = clamp(wrap(r.yaw - this.was.yaw) / Math.max(dt, 1e-3), -12, 12)
    this.sway += (clamp(-spinning * 0.016, -0.13, 0.13) - this.sway) * ease(dt, 0.05)

    // The way to and from the back while tools change.
    let px = 0, py = 0, pz = 0, dipUp = 0
    this.swap += dt
    const downTime = 0.11, upTime = 0.28
    if (this.swap < downTime + upTime) {
      const first = this.swap < downTime, path = first ? a.away : a.draw, k = first ? this.swap / downTime : (this.swap - downTime) / upTime, i = Math.min(Math.round(k * (path.length / 4 - 1)), path.length / 4 - 1) * 4
      px = path[i]; py = path[i + 1]; pz = path[i + 2]; dipUp = path[i + 3]
      if (!first) this.tool = this.swapTo
    } else this.tool = this.swapTo

    const pitch = clamp(r.pitch, -1.55, 1.55), sp = Math.sin(pitch), cp = Math.cos(pitch), hang = state[Hang]
    const yaw = hang > 0.01 ? clamp(this.aimTurn, -1.5, 1.5) * hang : 0
    // Difference between the chest now and the chest of the hold pose. The hands follow it only in part.
    mix4(H, 0, h.chest, f * 4, h.chest, f * 4 + 4, u)
    if (yaw) { about(q3, 0, 0, 1, 0, yaw); mul(H, 0, q3, 0, H, 0) }
    turnTo(q0, 0, -H[0], -H[1], -H[2], H[3])
    mul(q0, 0, turn, a.chest * 4, q0, 0)
    part4(D, 0, q0, 0, 0.36)
    const get = (o: Float64Array, from: Float32Array) => { for (let k = 0; k < 3; k++) o[k] = from[f * 3 + k] * (1 - u) + from[f * 3 + 3 + k] * u }
    get(v0, h.hand); get(pole, h.pole); get(otherPole, h.otherPole); get(v1, h.other)
    mix4(wristTurn, 0, h.handTurn, f * 4, h.handTurn, f * 4 + 4, u)
    if (yaw) { spin(v0, 0, q3, 0, v0[0], v0[1], v0[2]); spin(pole, 0, q3, 0, pole[0], pole[1], pole[2]); spin(otherPole, 0, q3, 0, otherPole[0], otherPole[1], otherPole[2]); mul(wristTurn, 0, q3, 0, wristTurn, 0) }
    // Recoil runs back along the aim, sway turns the tool against the turn of the body.
    // Low and aiming at the floor, the tool comes up over the knees. Aiming up from there, the Ram goes ahead of the face. While the Ram strikes, the tool makes room.
    const show = whole.stay ? strength(whole) : 0, strike = strength(arm), high = this.crouch * smooth(0.2, 0.9, pitch), over = this.over = this.crouch * (0.35 + 0.65 * smooth(0.05, 1.1, -pitch)) - high * 0.35
    // Then the right elbow drops too, so that the forearm passes under the chin.
    const deep = this.crouch * smooth(0.5, 1.2, -pitch)
    pole[1] -= deep * 0.7
    // The tool has weight: it comes after the shoulders, and it sinks into the hands as a foot takes the load. It points where it did.
    const beat = this.phase * 2 * Math.PI, load = this.brace.on * (1 - strike) * 0.022
    const long = (AHEAD[held] ?? 0) * (1 + 1.6 * this.crouch * smooth(0.2, 0.9, -pitch))
    // Upright and level, it is held a little high and to the right, clear of the Ram.
    const clear = (held > 2 ? 0.012 : 0.03) * (1 - this.crouch) * smooth(1.4, 0, Math.abs(pitch)) * (1 - strike)
    const ox = clear + this.sway * 0.10 + strike * 0.10 + high * 0.08 + load * 0.5 * Math.cos(beat - 1.2), oy = sp * long + clear - sp * this.back - load * (0.5 + 0.5 * Math.cos(2 * beat - 2)) - this.dip * 0.22 + over * (LIFT[held] ?? 0.15) - high * 0.08 - strike * 0.05 - deep * (0.07 + Math.max(0, v0[1]) * 0.65), oz = cp * (this.back - long) - over * 0.10 - high * 0.15 - deep * 0.16 + strike * 0.07
    const c = a.chest * 3
    spin(wrist, 0, D, 0, v0[0] + ox, v0[1] + oy, v0[2] + oz, at[c], at[c + 1], at[c + 2])
    lean(q1, 0, this.rise, 0, this.sway)
    mul(wristTurn, 0, q1, 0, wristTurn, 0)
    spin(pole, 0, D, 0, pole[0], pole[1], pole[2]); spin(otherPole, 0, D, 0, otherPole[0], otherPole[1], otherPole[2])
    // The left hand stays on the tool, wherever the right one takes it.
    spin(other, 0, wristTurn, 0, v1[0], v1[1], v1[2], wrist[0], wrist[1], wrist[2])
    mix4(q2, 0, h.otherTurn, f * 4, h.otherTurn, f * 4 + 4, u)
    mul(otherTurn, 0, wristTurn, 0, q2, 0)
    // From one tool to the next it reaches over instead of jumping. `last` is where it was in the frame before.
    const { left } = this
    // The elbow makes way for the Ram.
    const [low, level, up] = TUCK[held] ?? TUCK[0], tuck = level + (low - level) * smooth(0, 0.7, -pitch) + (up - level) * smooth(0, 0.7, pitch), l = a.upper[1] * 3
    this.tuck += (tuck - this.tuck) * (this.fresh ? 1 : ease(dt, 0.06))
    // That shoulder is still where the last frame had it, so it goes along with the chest first.
    let ux = other[0] - at[l] - at[c] + chestWas[0], uy = other[1] - at[l + 1] - at[c + 1] + chestWas[1], uz = other[2] - at[l + 2] - at[c + 2] + chestWas[2]
    const wide = Math.hypot(ux, uy, uz) || 1; ux /= wide; uy /= wide; uz /= wide
    about(q1, 0, ux, uy, uz, -this.tuck); spin(otherPole, 0, q1, 0, otherPole[0], otherPole[1], otherPole[2])
    // Where the left arm is too short for its grip, as in a slide with the aim up, both hands bring the tool closer.
    const short = clamp(wide - (lengths.upper + lengths.fore) * 0.975, 0, 0.26) * (1 - this.armLeft_) * (1 - strike)
    wrist[0] -= ux * short; wrist[1] -= uy * short; wrist[2] -= uz * short; other[0] -= ux * short; other[1] -= uy * short; other[2] -= uz * short
    if (this.fresh) left.on = held
    if (held !== left.on) { left.on = held; left.since = 0; left.from.set(left.last) }
    left.since += dt
    const pass = 1 - smooth(0, 0.18, left.since)
    if (pass > 0) { for (let k = 0; k < 3; k++) other[k] += (left.from[k] - other[k]) * pass; mix4(otherTurn, 0, otherTurn, 0, left.from, 3, pass) }
    left.last.set(other); left.last.set(otherTurn, 3)
    // The right hand changes the tool alone. The left one waits where the new tool will be.
    if (dipUp || px || py || pz) {
      spin(wrist, 0, D, 0, px, py, pz, wrist[0], wrist[1], wrist[2])
      lean(q1, 0, dipUp, 0, 0); mul(wristTurn, 0, q1, 0, wristTurn, 0)
    }

    // How much each arm belongs to its clip. The left one is free in slides, in the water and in a long fall, unless the tool is in use. In a jump it stays on the tool.
    const calm = 1 - smooth(0, 0.35, this.busy)
    const loose = clamp((state[Slide] * 0.95 + state[Swim] + state[Tread] * 0.9 + state[Air] * (1 - this.crouch) * smooth(-8, -9.5, r.vy)) * calm + (whole.clip && !whole.stay ? this.share(whole) * (/^(kick|land_heavy)/.test(whole.clip.name) ? 0.9 : 0) * calm : 0), 0, 1)
    this.armLeft_ += (loose - this.armLeft_) * ease(dt, 0.07)
    this.armLeft = Math.max(this.armLeft_, strike, show); this.armRight = show
    for (let s = 0; s < 2; s++) {
      const free = s ? this.armLeft : this.armRight, cl = a.clav[s], up = a.upper[s], fo = a.fore[s], ha = a.hand[s], n = bones.count * 4, i = up * 3
      mix4(q0, 0, h.clip.turns, f * n + cl * 4, t, cl * 4, free)
      about(q1, 0, 0, 1, 0, (s ? -0.06 : 0.11) * this.brace.on * (1 - free)); mul(q0, 0, q1, 0, q0, 0)
      const oc = cl * 3
      spin(at, oc, turn, a.chest * 4, bones.offset[oc], bones.offset[oc + 1], bones.offset[oc + 2], at[c], at[c + 1], at[c + 2])
      mul(turn, cl * 4, turn, a.chest * 4, q0, 0)
      spin(at, i, turn, cl * 4, bones.offset[i], bones.offset[i + 1], bones.offset[i + 2], at[oc], at[oc + 1], at[oc + 2])
      const to = s ? other : wrist, toTurn = s ? otherTurn : wristTurn, side = s ? otherPole : pole
      if (s && !dipUp) {
        // Out of reach, the left hand slides along the tool towards the right one.
        const far = (lengths.upper + lengths.fore) * 0.995, dx = to[0] - at[i], dy = to[1] - at[i + 1], dz = to[2] - at[i + 2], wx = wrist[0] - to[0], wy = wrist[1] - to[1], wz = wrist[2] - to[2]
        const over = dx * dx + dy * dy + dz * dz - far * far, along = dx * wx + dy * wy + dz * wz, long = wx * wx + wy * wy + wz * wz
        if (over > 0 && along < 0) { const root = along * along - long * over, k = Math.min(0.5, 1.6 * (Math.sqrt(dx * dx + dy * dy + dz * dz) - far) / Math.sqrt(long), (-along - Math.sqrt(Math.max(0, root))) / long); to[0] += wx * k; to[1] += wy * k; to[2] += wz * k }
      }
      if (free < 0.999) reach(at, turn, up, fo, lengths.upper, lengths.fore, to[0], to[1], to[2], side[0], side[1], side[2], 1, ha)
      if (free > 0.001) {
        mul(armClip, 0, turn, a.chest * 4, t, cl * 4); mul(armClip, 0, armClip, 0, t, up * 4)
        // A blow goes where the runner looks.
        if (s && strike > 0 && arm.clip!.name !== 'ram_d') { lean(q1, 0, clamp(pitch, -0.7, 1.4) * strike * 0.9, 0, 0); mul(armClip, 0, q1, 0, armClip, 0) }
        // A swimmer reaches ahead and not up past the helmet.
        if (s && state[Swim] > 0.01) { lean(q1, 0, -0.55 * state[Swim], 0, 0); mul(armClip, 0, q1, 0, armClip, 0) }
        mul(armClip, 4, armClip, 0, t, fo * 4); mul(armClip, 8, armClip, 4, t, ha * 4)
        if (free < 0.999) { mix4(turn, up * 4, turn, up * 4, armClip, 0, free); mix4(turn, fo * 4, turn, fo * 4, armClip, 4, free); mix4(turn, ha * 4, toTurn, 0, armClip, 8, free) }
        else { copy4(turn, up * 4, armClip, 0); copy4(turn, fo * 4, armClip, 4); copy4(turn, ha * 4, armClip, 8) }
        const j = fo * 3, e = ha * 3
        spin(at, j, turn, up * 4, bones.offset[j], bones.offset[j + 1], bones.offset[j + 2], at[i], at[i + 1], at[i + 2])
        spin(at, e, turn, fo * 4, bones.offset[e], bones.offset[e + 1], bones.offset[e + 2], at[j], at[j + 1], at[j + 2])
      } else copy4(turn, ha * 4, toTurn, 0)
      for (const b of a.fingers[s]) {
        const p = bones.parent[b], j = b * 3
        mix4(q0, 0, h.clip.turns, f * n + b * 4, t, b * 4, free)
        spin(at, j, turn, p * 4, bones.offset[j], bones.offset[j + 1], bones.offset[j + 2], at[p * 3], at[p * 3 + 1], at[p * 3 + 2])
        mul(turn, b * 4, turn, p * 4, q0, 0)
      }
    }
  }

  /** Looks for a floor to stand on, into `floor`. On a slope the runner touches it with one edge, so the rest lies further off. */
  private find(r: RunnerInput, x: number, z: number) {
    return !!this.ground && this.ground(x, r.y, z, floor) && floor.ny > 0.5 && Math.abs(floor.y - r.y) < GAP + 0.6 * Math.hypot(floor.nx, floor.nz) / floor.ny
  }

  /** The same for a boot. In a wall or past an edge there is none, and then the floor below the body goes on to there as long as they stand or slide. */
  private below(r: RunnerInput, x: number, z: number) {
    if (this.find(r, x, z)) return true
    if (!r.grounded || !this.find(r, r.x, r.z)) return false
    floor.y -= (floor.nx * (x - r.x) + floor.nz * (z - r.z)) / floor.ny
    return true
  }

  private legs(r: RunnerInput, travel: number, speed: number, dt: number) {
    const a = this.anatomy, { bones, lengths } = a, { at, turn, state, base, feet } = this, t = base.turns, p = a.pelvis
    const ground = state[Ground_], s = Math.sin(r.yaw), c = Math.cos(r.yaw), whole = this.share(this.whole)
    // Where the clip has its feet, from the pelvis before any lean.
    const wx = Math.sin(-travel), wz = -Math.cos(travel)
    // Between standing and swimming the legs pass over from the upright pelvis of the clip to the one that leans.
    const swims = state[Swim] + state[Tread], wet = ground < 0.02 ? 0 : smooth(1, 0.02, ground) * smooth(0, 0.3, swims)
    if (wet > 0) mix4(under, 0, t, p * 4, turn, p * 4, wet)
    let lowest = 0
    for (let i = 0; i < 2; i++) {
      const th = a.thigh[i], sh = a.shin[i], fo = a.foot[i], to = a.toe[i], f = feet[i], free = ground < 0.02
      // Clip pose in the model: q0 thigh, q1 shin, q2 foot. v0 hip, v1 ankle, v2 ball.
      const own = free ? 1 : wet, lead = free ? turn : wet > 0 ? under : t, h = lead === under ? 0 : p * 4, x0 = base.hips[0] + UNDER[0] * this.aloft, y0 = base.hips[1], z0 = base.hips[2] + UNDER[1] * this.aloft
      spin(v0, 0, lead, h, bones.offset[th * 3], bones.offset[th * 3 + 1], bones.offset[th * 3 + 2], x0 + (at[p * 3] - x0) * own, y0 + (at[p * 3 + 1] - y0) * own, z0 + (at[p * 3 + 2] - z0) * own)
      mul(q0, 0, lead, h, t, th * 4); mul(q1, 0, q0, 0, t, sh * 4); mul(q2, 0, q1, 0, t, fo * 4)
      spin(v1, 0, q0, 0, bones.offset[sh * 3], bones.offset[sh * 3 + 1], bones.offset[sh * 3 + 2], v0[0], v0[1], v0[2])
      const kx = v1[0] - v0[0], ky = v1[1] - v0[1], kz = v1[2] - v0[2]
      spin(v1, 0, q1, 0, bones.offset[fo * 3], bones.offset[fo * 3 + 1], bones.offset[fo * 3 + 2], v1[0], v1[1], v1[2])
      // The side of the knee, from the bend of the clip and, for a straight leg, from the front of the thigh.
      const cx = v1[0] - v0[0], cy = v1[1] - v0[1], cz = v1[2] - v0[2], along = (kx * cx + ky * cy + kz * cz) / (cx * cx + cy * cy + cz * cz || 1)
      spin(v2, 0, q0, 0, 0, 0, -0.12)
      const sideX = kx - cx * along + v2[0], sideY = ky - cy * along + v2[1], sideZ = kz - cz * along + v2[2]
      if (free) {
        // In the air the clip is the truth.
        f.held = false; f.ox = f.oz = f.oyaw = f.lift = 0
        copy4(turn, th * 4, q0, 0); copy4(turn, sh * 4, q1, 0); copy4(turn, fo * 4, q2, 0)
        for (let k = 0; k < 3; k++) { at[th * 3 + k] = v0[k]; at[fo * 3 + k] = v1[k] }
        at[sh * 3] = v0[0] + kx; at[sh * 3 + 1] = v0[1] + ky; at[sh * 3 + 2] = v0[2] + kz
        // Only the floor stops it, in a slide and just before a landing.
        f.bx = v1[0]; f.bz = v1[2]; f.known = false
        // Without any the boot of a slide keeps the last one that it had.
        if (this.below(r, r.x + v1[0] * c + v1[2] * s, r.z - v1[0] * s + v1[2] * c)) {
          const gx = -floor.nx / floor.ny, gz = -floor.nz / floor.ny
          f.under = floor.y - r.y + CLEAR * swims; f.ax = gx * c - gz * s; f.az = gx * s + gz * c
        } else if (!r.grounded || this.fresh || f.under === -9) { f.under = r.grounded ? 0 : -9; f.ax = f.az = 0 }
        if (f.under > -9) lowest = Math.min(lowest, floorAt(f, 0, 0))
        const up = sunk(q2, v1[1] - f.under, f)
        if (up > 0) reach(at, turn, th, sh, lengths.thigh, lengths.shin, v1[0], v1[1] + up, v1[2], sideX, sideY, sideZ, -1, fo)
      } else {
        spin(v2, 0, q2, 0, bones.offset[to * 3], bones.offset[to * 3 + 1], bones.offset[to * 3 + 2], v1[0], v1[1], v1[2])
        // Longer or shorter steps along the way of travel. Uphill the feet land and leave further ahead, downhill further back, where the legs reach.
        const far = ((v2[0] * wx + v2[2] * wz) * (this.stride - 1) + clamp((this.slopeX * wx + this.slopeZ * wz) * CLIMB, -0.2, 0.2)) * this.moving * (1 - wet)
        const bx = v2[0] + wx * far, bz = v2[2] + wz * far
        const x = r.x + bx * c + bz * s, z = r.z - bx * s + bz * c
        const phase = (this.phase + (i ? 0.5 : 0)) % 1, standing = this.moving < 0.5, hold = r.grounded && !r.sliding && whole < 0.6 && ground > 0.6 && (standing ? v2[1] < 0.075 : phase < this.stand * 0.97)
        if (hold && !f.held) { f.held = true; f.step = 1; f.x = x + f.ox; f.z = z + f.oz; f.yaw = r.yaw + f.oyaw }
        if (!hold) f.held = false
        f.lift = 0
        if (f.held) {
          f.ox = f.x - x; f.oz = f.z - z; f.oyaw = wrap(f.yaw - r.yaw)
          const off = Math.hypot(f.ox, f.oz)
          if (standing) {
            // A foot that is left behind takes a step to its place.
            // Beyond a turn of an ankle it pivots on its ball.
            if (Math.abs(f.oyaw) > 0.95) { f.oyaw = Math.sign(f.oyaw) * 0.95; f.yaw = r.yaw + f.oyaw }
            // In a fast turn it goes sooner and faster, the foot on the inside first, and it lands ahead of the body instead of behind it.
            const { turning } = this, hurry = smooth(1.5, 7, Math.abs(turning)), twist = this.calm > 0.3 ? 0.2 : 0.55 - 0.23 * hurry, other = feet[1 - i], late = (i ? turning : -turning) < -1.5 && Math.abs(other.oyaw) > Math.max(twist * 0.7, Math.abs(f.oyaw) - 0.1)
            if (f.step >= 1 && other.step >= 1 - 0.45 * hurry && !late && (off > 0.13 || Math.abs(f.oyaw) > twist)) { f.step = 0; f.sx = f.ox; f.sz = f.oz; f.syaw = f.oyaw }
            if (f.step < 1) {
              f.step = Math.min(1, f.step + dt / (0.23 - 0.10 * hurry))
              const k = 1 - smooth(0.05, 0.95, f.step), lead = clamp(turning * 0.055, -0.5, 0.5) * (1 - k), sl = Math.sin(r.yaw + lead), cl = Math.cos(r.yaw + lead)
              f.ox = f.sx * k + r.x + bx * cl + bz * sl - x; f.oz = f.sz * k + r.z - bx * sl + bz * cl - z; f.oyaw = f.syaw * k + lead
              f.x = x + f.ox; f.z = z + f.oz; f.yaw = r.yaw + f.oyaw
              f.lift = Math.sin(Math.PI * f.step) * 0.075
            }
          } else {
            f.step = 1
            if (off > 0.34) { const k = 0.34 / off; f.ox *= k; f.oz *= k; f.x = x + f.ox; f.z = z + f.oz }
            f.oyaw = clamp(f.oyaw, -0.6, 0.6)
          }
        } else { const k = Math.exp(-dt / 0.055); f.ox *= k; f.oz *= k; f.oyaw *= k; f.step = 1 }

        // The floor under the ball of the foot. A slope counts at once, or the foot would trail behind it. Only a step up or down is eased.
        const fx = x + f.ox, fz = z + f.oz, settle = this.fresh ? 1 : ease(dt, 0.045)
        let level = r.y, gx = 0, gz = 0
        if (r.grounded && this.below(r, fx, fz)) { level = floor.y; gx = -floor.nx / floor.ny; gz = -floor.nz / floor.ny }
        if (f.known && this.ground) f.off -= level - f.level - ((fx - f.px) * (gx + f.gx) + (fz - f.pz) * (gz + f.gz)) / 2
        else f.off = 0
        f.off *= 1 - settle; f.known = r.grounded; f.px = fx; f.pz = fz; f.level = level; f.gx = gx; f.gz = gz
        f.ax += (gx * c - gz * s - f.ax) * settle; f.az += (gx * s + gz * c - f.az) * settle
        // Offset from the clip in the frame of the runner.
        const mx = (f.ox * c - f.oz * s) + wx * far, mz = (f.ox * s + f.oz * c) + wz * far
        f.under = level + f.off - r.y; f.bx = v2[0] + mx; f.bz = v2[2] + mz
        lowest = Math.min(lowest, floorAt(f, 0, 0))
        // Nobody stands in deep water, so there only a true floor stops the feet. Where they want to be stays the same.
        const stands = f.under
        if (wet > 0 && !r.grounded) f.under += ((this.find(r, fx, fz) ? Math.min(stands, floor.y - r.y) + CLEAR * swims : stands - 1) - stands) * smooth(0, 0.3, swims)
        about(q3, 0, 0, 1, 0, f.oyaw)
        mul(q2, 0, q3, 0, q2, 0)
        const flat = clamp(1 - (v2[1] - 0.03) / 0.14, 0, 1), tip = Math.hypot(f.ax, f.az)
        if (tip > 0.01) { about(q3, 0, -f.az / tip, 0, f.ax / tip, Math.atan(tip) * (0.35 + 0.65 * flat)); mul(q2, 0, q3, 0, q2, 0) }
        // From the ball back to the ankle.
        spin(v1, 0, q2, 0, -bones.offset[to * 3], -bones.offset[to * 3 + 1], -bones.offset[to * 3 + 2], v2[0] + mx, v2[1] + stands + f.lift, v2[2] + mz)
        v1[1] += sunk(q2, v1[1] - floorAt(f, v1[0], v1[2]), f)
        this.ankle[i * 8] = v1[0]; this.ankle[i * 8 + 1] = v1[1]; this.ankle[i * 8 + 2] = v1[2]
        // Low and aiming at the floor, the left knee opens and leaves room for the Ram.
        this.ankle[i * 8 + 4] = sideX - i * this.over * 0.24; this.ankle[i * 8 + 5] = sideY; this.ankle[i * 8 + 6] = sideZ
        copy4(turn, fo * 4, q2, 0)
      }
      copy4(this.toes, i * 4, t, to * 4)
    }
    const lean_ = this.fresh ? 1 : ease(dt, 0.07), [left, right_] = feet
    this.slopeX += ((left!.ax + right_!.ax) / 2 - this.slopeX) * lean_; this.slopeZ += ((left!.az + right_!.az) / 2 - this.slopeZ) * lean_
    // The body stands as high as the floor right below it. On a slope or a step it comes down further, until the leg that stands lower reaches.
    let sink = ground >= 0.02 || state[Slide] > 0.02 ? lowest * 0.9 : 0
    if (ground >= 0.02) {
      const long = (lengths.thigh + lengths.shin) * 0.992
      for (let i = 0; i < 2; i++) if (feet[i].held) {
        const th = a.thigh[i] * 3, o = i * 8, e = this.ankle
        spin(v0, 0, turn, p * 4, bones.offset[th], bones.offset[th + 1], bones.offset[th + 2], at[p * 3], at[p * 3 + 1], at[p * 3 + 2])
        const aside = Math.hypot(e[o] - v0[0], e[o + 2] - v0[2]), within = Math.sqrt(Math.max(0, long * long - (v0[1] - e[o + 1]) ** 2))
        // On a flat floor a foot that stands too wide comes closer, so that whoever gets up is as tall as the host has them.
        if (aside > within && lowest > -0.01) {
          const x = (v0[0] - e[o]) * (1 - within / aside), z = (v0[2] - e[o + 2]) * (1 - within / aside), f = feet[i]
          e[o] += x; e[o + 2] += z; f.x += x * c + z * s; f.z += z * c - x * s
        }
        const flat = long * long - (e[o] - v0[0]) ** 2 - (e[o + 2] - v0[2]) ** 2
        sink = Math.max(Math.min(sink, e[o + 1] + Math.sqrt(Math.max(0, flat)) - v0[1]), sink - 0.12)
      }
    }
    this.drop += (sink - this.drop) * lean_
    if (ground >= 0.02) {
      const shift = this.drop * ground
      if (Math.abs(shift) > 1e-4) for (let b = p; b < bones.count; b++) if (!a.lower[b] || b === p) at[b * 3 + 1] += shift
      for (let i = 0; i < 2; i++) {
        const th = a.thigh[i], sh = a.shin[i], fo = a.foot[i], o = i * 8, e = this.ankle
        spin(at, th * 3, turn, p * 4, bones.offset[th * 3], bones.offset[th * 3 + 1], bones.offset[th * 3 + 2], at[p * 3], at[p * 3 + 1], at[p * 3 + 2])
        reach(at, turn, th, sh, lengths.thigh, lengths.shin, e[o], e[o + 1], e[o + 2], e[o + 4], e[o + 5], e[o + 6], -1, fo)
      }
    }
    // What is added to a foot of the clip, for the floor or for anything else, changes only so fast while somebody slides or swims, whatever the reason.
    const share = state[Slide] + state[Swim] + state[Tread], may = share > 0.01 && !this.fresh ? CHANGE * dt / share : Infinity
    for (let i = 0; i < 2; i++) {
      const th = a.thigh[i], sh = a.shin[i], fo = a.foot[i], e = this.added, o = i * 3
      mul(q0, 0, turn, p * 4, t, th * 4); mul(q1, 0, q0, 0, t, sh * 4)
      spin(v0, 0, turn, p * 4, bones.offset[th * 3], bones.offset[th * 3 + 1], bones.offset[th * 3 + 2], at[p * 3], at[p * 3 + 1], at[p * 3 + 2])
      spin(v1, 0, q0, 0, bones.offset[sh * 3], bones.offset[sh * 3 + 1], bones.offset[sh * 3 + 2], v0[0], v0[1], v0[2])
      spin(v2, 0, q1, 0, bones.offset[fo * 3], bones.offset[fo * 3 + 1], bones.offset[fo * 3 + 2], v1[0], v1[1], v1[2])
      const dx = at[fo * 3] - v2[0] - e[o], dy = at[fo * 3 + 1] - v2[1] - e[o + 1], dz = at[fo * 3 + 2] - v2[2] - e[o + 2], far = Math.hypot(dx, dy, dz), k = far > may ? may / far : 1
      e[o] += dx * k; e[o + 1] += dy * k; e[o + 2] += dz * k
      if (k < 1) reach(at, turn, th, sh, lengths.thigh, lengths.shin, v2[0] + e[o], v2[1] + e[o + 1], v2[2] + e[o + 2], at[sh * 3] - (v0[0] + at[fo * 3]) / 2, at[sh * 3 + 1] - (v0[1] + at[fo * 3 + 1]) / 2, at[sh * 3 + 2] - (v0[2] + at[fo * 3 + 2]) / 2, -1, fo)
    }
    for (let i = 0; i < 2; i++) {
      const fo = a.foot[i], to = a.toe[i]
      spin(at, to * 3, turn, fo * 4, bones.offset[to * 3], bones.offset[to * 3 + 1], bones.offset[to * 3 + 2], at[fo * 3], at[fo * 3 + 1], at[fo * 3 + 2])
      mul(turn, to * 4, turn, fo * 4, this.toes, i * 4)
      // The toes bend up where the floor stops them.
      const bend = bent(turn, to * 4, at[to * 3 + 1] - floorAt(feet[i], at[to * 3], at[to * 3 + 2]), feet[i])
      if (bend > 0) { about(q0, 0, 1, 0, 0, bend); mul(turn, to * 4, turn, to * 4, q0, 0) }
    }
    // Into a slide and out of it the whole body stays above the floor with its knees and feet.
    const free = 1 - smooth(0.85, 1, ground)
    if (free > 0) {
      let deep = 0
      for (let i = 0; i < 2; i++) { const fo = a.foot[i] * 3, sh = a.shin[i] * 3, f = feet[i]; copy4(q2, 0, turn, a.foot[i] * 4); deep = Math.max(deep, KNEE + floorAt(f, at[sh], at[sh + 2]) - at[sh + 1], sunk(q2, at[fo + 1] - floorAt(f, at[fo], at[fo + 2]), f)) }
      deep *= free
      if (deep > 0) for (let b = p; b < bones.count; b++) at[b * 3 + 1] += deep
    }
    void speed
  }
  private over = 0
  private readonly ankle = new Float64Array(16)
  /** What was added to the place of each ankle in the clip. */
  private readonly added = new Float64Array(6)
  private readonly toes = new Float64Array(8)

  /** Parts that follow others: plates, twist bones and the Ram. Also used by the ragdoll. */
  loose(ram = this.base.ram, vent = true) { follow(this.anatomy, this.at, this.turn, ram, vent ? this.base.turns : null) }

  /**
   * Where a place, seen from the root, would be on a runner at rest. It stays with the nearest bone of the trunk, the legs or the head. Hands and tools are in front of them.
   * From beside the body, as the middle of a blast, it moves onto the armour of that bone.
   */
  still(place: { x: number; y: number; z: number }) {
    const { at, turn } = this, { bones: { restAt, restTurn }, trunk } = this.anatomy
    let b = 0, least = Infinity, cx = 0, cy = 0, cz = 0
    for (const [bone, end] of trunk) {
      const i = bone * 3, x = at[i]!, y = at[i + 1]!, z = at[i + 2]!, dx = at[end * 3]! - x, dy = at[end * 3 + 1]! - y, dz = at[end * 3 + 2]! - z
      const t = clamp(((place.x - x) * dx + (place.y - y) * dy + (place.z - z) * dz) / (dx * dx + dy * dy + dz * dz || 1), 0, 1), px = x + dx * t, py = y + dy * t, pz = z + dz * t
      const far = Math.hypot(place.x - px, place.y - py, place.z - pz)
      if (far < least) { least = far; b = bone; cx = px; cy = py; cz = pz }
    }
    const on = Math.min(1, THICK / (least || 1)), x = cx + (place.x - cx) * on, y = cy + (place.y - cy) * on, z = cz + (place.z - cz) * on, i = b * 3, j = b * 4
    q2[0] = -turn[j]!; q2[1] = -turn[j + 1]!; q2[2] = -turn[j + 2]!; q2[3] = turn[j + 3]!
    spin(q3, 0, q2, 0, x - at[i]!, y - at[i + 1]!, z - at[i + 2]!)
    spin(q3, 0, restTurn, j, q3[0]!, q3[1]!, q3[2]!, restAt[i]!, restAt[i + 1]!, restAt[i + 2]!)
    place.x = q3[0]!; place.y = q3[1]!; place.z = q3[2]!
  }
  /** Writes the matrices for the renderer. */
  skin(out: Float32Array) { skin(this.anatomy.bones, this.at, this.turn, out) }

  /** Place and turn of a socket in the space of the root. */
  socket(name: string, at: Float64Array, turn: Float64Array) {
    const s = this.anatomy.bones.sockets.get(name)
    if (!s) throw new Error('The runner has no socket ' + name)
    spin(at, 0, this.turn, s.bone * 4, s.at[0], s.at[1], s.at[2], this.at[s.bone * 3], this.at[s.bone * 3 + 1], this.at[s.bone * 3 + 2])
    mul(turn, 0, this.turn, s.bone * 4, s.turn, 0)
  }
}

/** How far a foot has to rise until its sole is out of the floor. `high` is the ankle over the floor. */
function sunk(q: Float64Array, high: number, { ax, az }: Foot) {
  const [x, y, z, w] = q, ny = 1 / Math.hypot(ax, 1, az), nx = -ax * ny, nz = -az * ny, far = high * ny
  // The axes of the foot along the normal of the floor.
  const side = Math.abs(nx * (1 - 2 * (y * y + z * z)) + ny * 2 * (x * y + z * w) + nz * 2 * (x * z - y * w)), up = nx * 2 * (x * y - z * w) + ny * (1 - 2 * (x * x + z * z)) + nz * 2 * (y * z + x * w), back = nx * 2 * (x * z + y * w) + ny * 2 * (y * z - x * w) + nz * (1 - 2 * (x * x + y * y))
  return Math.max(0, -far - (up * HEEL[0] + back * HEEL[1] - side * HEEL[2]), -far - (up * BALL[0] + back * BALL[1] - side * BALL[2]), -far - (up * TIP[0] + back * TIP[1])) / ny
}
/** The angle by which toes have to bend up until they are out of the floor. `high` is their joint over the floor. */
function bent(turn: Float64Array, i: number, over: number, { ax, az }: Foot) {
  const x = turn[i], y = turn[i + 1], z = turn[i + 2], w = turn[i + 3], ny = 1 / Math.hypot(ax, 1, az), nx = -ax * ny, nz = -az * ny, high = over * ny
  const up = nx * 2 * (x * y - z * w) + ny * (1 - 2 * (x * x + z * z)) + nz * 2 * (y * z + x * w), back = nx * 2 * (x * z + y * w) + ny * 2 * (y * z - x * w) + nz * (1 - 2 * (x * x + y * y))
  let most = 0
  for (const [h, b] of TOES) {
    const c = up * h + back * b, s = back * h - up * b
    if (high + c < 0) most = Math.max(most, Math.asin(clamp(-high / Math.hypot(c, s), -1, 1)) - Math.atan2(c, s))
  }
  return Math.min(most, 1.1)
}

/** Twist about the bone inside a turn, in radians. */
const twist = (q: Float64Array, i: number) => 2 * Math.atan2(q[i + 1], q[i + 3])
const f0 = new Float64Array(4), f1 = new Float64Array(4), f2 = new Float64Array(4)

/** From the hip out to the drum on which the hip plate turns. */
const LUG = 0.145
/** The outside of the thigh plate: how far down the leg, then its radius from straight outward to straight ahead, every 30 degrees and starting 30 behind. Zero where the plate has no steel. */
const THIGH = [[0.118, 0.131, 0.131, 0.132, 0, 0], [0.150, 0.130, 0.131, 0.132, 0.135, 0.131], [0.190, 0.124, 0.126, 0.127, 0.131, 0.131], [0.240, 0.114, 0.116, 0.112, 0.122, 0.122], [0.290, 0.103, 0.107, 0.104, 0.113, 0.113], [0.340, 0, 0, 0.100, 0.104, 0.103]]
const STEEL = Float64Array.from(THIGH.flatMap(([down, ...r]) => r.flatMap((x, i) => x ? [x * Math.cos((i - 1) * Math.PI / 6), -down, -x * Math.sin((i - 1) * Math.PI / 6)] : [])))
/** The Ram is a sleeve around the forearm. It is rolled down, so it hides the tool neither from ahead nor from the left. */
const ROLL = 0.78
/** How far the left elbow swings in, in radians, aiming down, level and up: the head of the Ram then passes the tool instead of standing in it. The wider the tool, the further. */
const TUCK = [[0.30, 0, 0], [0.70, 0.30, 0.34], [0.26, 0, -0.30], [0.58, 0.16, 0.30], [0.30, 0, 0]] as const
/** Metres that the long tools are held further ahead, so that their end stays clear of the collar. Low and aiming at the floor it is more. */
const AHEAD = [0, 0.03, 0, 0.03, 0.03] as const
/** Metres that each tool comes up when the runner is low, over the knees. The Arc is at the cheek already and would stand before the glass. */
const LIFT = [0.15, 0.15, 0, 0.15, 0.15] as const
/** Turn of a wrist for the forearm to share. Beyond 120 degrees it goes back to none at half a turn, where left and right are the same, so the forearm never snaps round. */
const wring = (a: number) => Math.abs(a) < Math.PI * 2 / 3 ? a : Math.sign(a) * (Math.PI - Math.abs(a)) * 2
const slid = new Float64Array(3)
/**
 * The hip plate for a thigh turned by `q`, into `f1` and `slid`. It hangs from a drum on the hip. It swings ahead a good third as far as a leg that goes straight,
 * and all the way with a leg that also goes out, and it tilts out a little more than the leg. Then it leaves the drum along its own face, just far enough to lie on
 * the thigh plate and never in it. A leg that goes very far out covers the drum itself. Then the plate goes along with the thigh.
 */
function hinge(q: Float64Array, side: number) {
  const x = q[0], y = q[1], z = q[2], w = q[3], out = Math.max(0, -2 * (x * y - w * z) * side), ahead = 2 * (y * z + w * x), down = 1 - 2 * (x * x + z * z), m = smooth(0.5, 0.8, out)
  about(f1, 0, 1, 0, 0, (0.38 + 0.62 * smooth(0, 0.3, out)) * Math.atan2(ahead, down) * (1 - out * out * out * out)); about(f2, 0, 0, 0, 1, 1.25 * side * Math.asin(Math.min(1, out))); mul(f1, 0, f1, 0, f2, 0)
  const near = f1[0] * x + f1[1] * y + f1[2] * z + f1[3] * w < 0 ? -1 : 1
  for (let k = 0; k < 4; k++) f1[k] += (q[k] * near - f1[k]) * m
  normal4(f1, 0)
  // Where the lug is, seen from the plate, and the thigh as the plate sees it.
  const lug = side * LUG; spin(slid, 0, q, 0, lug * m, 0, 0, lug * (1 - m)); f2[0] = -f1[0]; f2[1] = -f1[1]; f2[2] = -f1[2]; f2[3] = f1[3]; spin(slid, 0, f2, 0, slid[0], slid[1], slid[2], -lug)
  mul(f2, 0, f2, 0, q, 0)
  const ax = f2[0], ay = f2[1], az = f2[2], aw = f2[3], xx = 1 - 2 * (ay * ay + az * az), xy = 2 * (ax * ay - aw * az), xz = 2 * (ax * az + aw * ay), yx = 2 * (ax * ay + aw * az), yy = 1 - 2 * (ax * ax + az * az), yz = 2 * (ay * az - aw * ax), zx = 2 * (ax * az - aw * ay), zy = 2 * (ay * az + aw * ax), zz = 1 - 2 * (ax * ax + ay * ay)
  let off = 0
  for (let k = 0; k < STEEL.length; k += 3) {
    const px = STEEL[k] * side, py = STEEL[k + 1], pz = STEEL[k + 2], deep = slid[1] - yx * px - yy * py - yz * pz, wide = Math.abs(zx * px + zy * py + zz * pz - slid[2])
    if (wide > 0.11 || deep < -0.05 || deep > 0.24) continue
    // The inner face of the plate bends in at its edges and at its lower end.
    const face = LUG - 0.009 - 0.27 * Math.max(0, wide - 0.028) - 0.12 * Math.max(0, deep - 0.115)
    off = Math.max(off, ((xx * px + xy * py + xz * pz - slid[0]) * side - face + 0.002) * (1 - smooth(0.07, 0.11, wide)) * smooth(-0.05, -0.02, deep) * (1 - smooth(0.2, 0.24, deep)))
  }
  slid[0] += side * off
}

/** Moves the bones that follow others. tools/forge/runner/motion.py does the same for the pictures. */
export function follow(a: Anatomy, at: Float64Array, turn: Float64Array, ram: number, clip: Float64Array | null) {
  const { bones } = a
  const local = (o: Float64Array, b: number) => { mul(f2, 0, turn, bones.parent[b] * 4, bones.turn, b * 4); mulInv(o, 0, f2, 0, turn, b * 4) }
  const put = (b: number, q: Float64Array) => {
    const p = bones.parent[b], i = b * 3
    spin(at, i, turn, p * 4, bones.offset[i], bones.offset[i + 1], bones.offset[i + 2], at[p * 3], at[p * 3 + 1], at[p * 3 + 2])
    mul(f2, 0, turn, p * 4, bones.turn, b * 4)
    mul(turn, b * 4, f2, 0, q, 0)
  }
  for (let s = 0; s < 2; s++) {
    local(f0, a.upper[s])
    const t = Math.abs(wrap(twist(f0, 0))) < 3 ? wrap(twist(f0, 0)) : 0
    about(f1, 0, 0, 1, 0, -0.65 * t); put(a.armtwist[s], f1)
    about(f1, 0, 0, 1, 0, -t); mul(f0, 0, f0, 0, f1, 0); part4(f1, 0, f0, 0, 0.55); put(a.pauldron[s], f1)
    local(f0, a.hand[s]); about(f1, 0, 0, 1, 0, 0.62 * wring(wrap(twist(f0, 0)))); put(a.foretwist[s], f1)
    local(f0, a.shin[s]); part4(f1, 0, f0, 0, 0.5); put(a.knee[s], f1)
    local(f0, a.thigh[s]); hinge(f0, s ? -1 : 1); put(a.skirt[s], f1); const i = a.skirt[s] * 3
    spin(at, i, turn, a.skirt[s] * 4, slid[0], slid[1], slid[2], at[i], at[i + 1], at[i + 2])
  }
  about(f1, 0, 0, 1, 0, ROLL); put(a.ram, f1); turnTo(f1, 0, 0, 0, 0, 1); put(a.ramhead, f1); push(at, turn, a.ramhead, ram)
  if (clip) { mulInv(f1, 0, bones.turn, a.ramvent * 4, clip, a.ramvent * 4); normal4(f1, 0) }
  put(a.ramvent, f1)
}
