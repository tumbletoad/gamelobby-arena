// Every number that decides how the tools move in the own hands. Metres, seconds and radians, in the axes of the eye: x right, y up, z back.
import { DT, tools as rules } from '../../sim/tuning.ts'

const deg = Math.PI / 180

/** One push. `back` in metres, the others in radians. `heave` is the slow part that a heavy tool adds. */
export interface Recoil { back: number; climb: number; roll: number; heave: number }
/** A part inside the tool strikes, `at` seconds after the start of its clip in tools/forge/tools/clips.mjs. The hands feel it. */
export interface Beat extends Partial<Recoil> { at: number }
/**
 * `even` shots come quickly and push to changing sides. A slow tool works until its next shot: its last part catches `lock` seconds into the clip, and
 * the clip runs at the rate that brings this catch to the step in which it can fire again, `wait` seconds after the shot.
 */
export interface Shot extends Recoil { even?: boolean; lock?: number; wait?: number; beats?: readonly Beat[] }
/** How the left arm carries a tool. The housing of the Ram follows the forearm, so the elbow decides where it hangs. */
export interface Support {
  /** Moves the hand on its grip, in the frame of the tool, and turns it there: pitch, yaw, roll. */
  shift: number[]; turn: number[]
  /** Where the elbow points and where the shoulder stands, from the eye. */
  elbow: number[]; shoulder: number[]
}
export interface ToolFeel { fire: Shot; alt: Shot; raise: readonly Beat[]; /** How far a turn and a step move it, and how slowly it swings back. 1 is the Riveter. */ weight: number; left: Support }

export const feel = {
  /** Vertical angle of view of the hands. The holds in assets/tools/grips.json are arranged for it. */
  view: 55 * deg,

  /** The faint light that keeps dark steel readable in the shade: where it stands, in the axes of the eye, and how strong its parts are. */
  eyeLight: { from: [-0.5, 0.75, 0.45], body: 0.15, sheen: 0.014, rim: 0.005, /** Gloves are dull and dark, so they need more of it to show their knuckles. */ arms: 2.4 },
  /**
   * The light of a shot on upper faces: how many metres higher it seems to stand, how much steel throws back in every direction, what a smooth face adds
   * towards the eye, and the limit that strong shots come close to, so steel never burns white. It counts lights straight ahead and fades between the two
   * distances of `near` in metres from the eye. It is whole where the mean light of a place is below `dark` and gone from `bright`, the limits that the
   * effects use for the shots themselves.
   */
  flashLight: { lift: 0.6, body: 8, sheen: 12, most: 2, near: [2.5, 3.5], dark: 0.1, bright: 0.23 },

  /** The tool trails behind a turn, up to `most`. At `full` radians per second it is three quarters there, so careful aim hardly moves it. */
  sway: { rate: 16, damping: 0.62, full: 3.6, mostYaw: 2.8 * deg, mostPitch: 2.0 * deg, shift: 0.18, roll: 0.6 },
  /** One step per stride, on the same metre as the sound of the feet. Fades above running speed, where the feet hardly matter. */
  bob: { stride: 1.87, x: 0.0060, y: 0.0050, roll: 0.75 * deg, from: 0.6, full: 6.3, fade: 7.8, gone: 13, left: 0.3, rate: 9 },
  lean: { rate: 11, x: 0.0010, z: 0.0008, roll: 0.3 * deg },
  air: { rate: 13, y: 0.0022, most: 0.022, pitch: 0.16 * deg },
  land: { rate: 17, damping: 0.5, perSpeed: 0.0021, most: 0.030, pitch: 0.8 },
  /** The gauge stays in the picture. The floor rattles the tool, `rattle` metres at full speed. */
  slide: { rate: 13, x: -0.018, y: -0.002, z: 0.004, pitch: 1.2 * deg, roll: -10 * deg, rattle: 0.0011, full: 12 },
  kick: { rate: 13, x: 0.016, roll: 4.5 * deg },
  breath: { x: 0.0007, y: 0.0012, x1: 0.9, y1: 1.7 },

  /**
   * Rates of the springs that carry a shot. It is furthest back after 20 ms and highest after 40 ms. `swing` lets the front fall a little below its
   * rest before it lies still. `heave` is slow: it holds the tool back during a burst and lets it come home afterwards.
   */
  recoil: { back: 50, climb: 30, roll: 27, swing: 0.55, heave: 9, heaveY: -0.35, heavePitch: 0.9 },

  /** The simulation keeps the hands busy for 0.25 s. The new tool comes to rest when that time is over, and its parts catch then: `lock` seconds into the `raise` clips. */
  change: { down: 0.085, up: 0.165, lock: 0.21, x: 0.035, y: -0.21, z: 0.05, pitch: -34 * deg, roll: 10 * deg },

  /** The Ram. The fist is out after 45 ms, before the push is felt, and gives a little of its way back. The tool makes room for it. `jolt` is what the other hand feels when the fist meets something. */
  ram: { out: 0.045, stay: 0.1, back: 0.29, give: 0.09, jolt: { back: 0.017, climb: 2.2 * deg, roll: -1.6 * deg, heave: 0.007 }, asideRate: 24, x: 0.034, y: -0.034, z: 0.03, yaw: -3 * deg, roll: 8 * deg },
  /** A charge is on its way when the event comes, so the hand is already out. */
  throw: { out: 0.035, back: 0.29 },

  /** What is left of all movement while looking through the lens of the Plumbline, and where that lens is held. */
  zoom: { full: 2.6, calm: 0.12, recoil: 0.45, z: -0.27 },
  /** What is left of a shot when the player asked for a calm picture. Everything else stands still. */
  quiet: 0.35,

  /** Needles run from -sweep to sweep. */
  needle: { sweep: 125 * deg, rate: 15, damping: 0.42, flick: 1.5 },
  heat: { perShot: 0.09, cool: 0.55 },
  /** The level of the Plumbline tells its tension. After a shot its bubble goes to the end and dims. It comes back with the wire and lights up when the next shot is ready. Metres and seconds. */
  level: { slack: 0.0085, dim: 0.07, near: 0.3, flash: 1.3, fade: 0.4 },
  bob3: { rate: 11, damping: 0.13, pull: 0.9, most: 0.9 },

  arms: {
    /** Shoulders, from the eye. Lower and wider than real ones, so sleeves leave the picture at its corners. */
    shoulder: [0.215, -0.30, 0.10],
    /** Size of the left arm in the own picture, and of the Ram on it. Close to the eye the true housing would hide the tool. */
    left: 0.80, housing: 0.72,
    /** Where the right elbow points: out, up, back. */
    elbow: [0.62, -0.78, 0.10],
    /** The left arm while it rams or throws. */
    ramFrom: { elbow: [-0.70, -0.70, 0.12], shoulder: [-0.215, -0.30, 0.10] }, throwFrom: { elbow: [-0.70, -0.70, 0.12], shoulder: [-0.215, -0.30, 0.10] },
    /** Palm of the left hand on its way, from the eye. */
    ramCock: [-0.23, -0.25, -0.20], ramOut: [-0.100, -0.128, -0.60], ramTurn: [0, -5 * deg, -60 * deg],
    throwCock: [-0.24, -0.20, -0.30], throwOut: [-0.105, -0.12, -0.55], throwTurn: [-24 * deg, -14 * deg, -28 * deg],
    /** Degrees of the first and the middle knuckle of the right index finger: on the trigger, and with the trigger pulled. */
    trigger: { rest: [13, 60], pulled: [15, 68], rate: 70 },
    /** The least light from all sides that the baked occlusion leaves. The housing of the Ram is smaller here, so sleeve shows that it covers in the bake. */
    open: 0.3,
    /** Degrees of the right thumb: its first joint, how far it lies out, its knuckle, and how much more that bends with the trigger. It is what one sees of the right hand. */
    thumb: { first: 34, out: 14, second: 66, firm: 5 },
    /** Index, middle, ring and thumb, from open to closed. Of the right hand only the two in the middle, see `trigger` and `thumb`. */
    curlRight: [0, 0.93, 0.93, 0], curlLeft: [0.90, 0.92, 0.92, 0.80], curlUnder: [0.70, 0.74, 0.74, 0.50], curlOpen: [0.16, 0.20, 0.26, 0.15], curlFist: [1, 1, 1, 0.95, 1],
  },
} as const

/** Steps of a winding rack or drum: `count` small jolts from `from` to `to`, to one side and the other. */
const teeth = (count: number, from: number, to: number, roll: number, back = 0): Beat[] => Array.from({ length: count }, (_, i) => ({ at: from + (to - from) * (i + 1) / count, roll: i % 2 ? roll : -roll, back }))

/** In the order of the slots. The beats follow the clips: a part that arrives pushes the tool the way it was moving. */
export const tools: readonly ToolFeel[] = [
  {
    weight: 1.0,
    fire: { back: 0.0105, climb: 1.7 * deg, roll: 0.55 * deg, heave: 0.0024, even: true, beats: [{ at: 0.075, back: -0.0035, climb: -0.5 * deg }] },
    alt: { back: 0.028, climb: 3.0 * deg, roll: -1.3 * deg, heave: 0.010, beats: [{ at: 0.2, back: -0.006, climb: -0.8 * deg }, { at: 0.36, back: 0.0015, roll: 0.6 * deg }] },
    raise: [{ at: 0.2, back: -0.004, climb: -0.6 * deg }],
    left: { shift: [0, 0.011, -0.01], turn: [0.02, -0.99, -0.51], elbow: [-0.06, -1, 0.15], shoulder: [-0.1, -0.38, 0.3] },
  },
  {
    weight: 1.35,
    fire: { back: 0.042, climb: 4.6 * deg, roll: 1.7 * deg, heave: 0.018, lock: 0.89, wait: rules.breaker.wait * DT, beats: [{ at: 0.33, back: -0.010, climb: -1.3 * deg, roll: -0.5 * deg }, { at: 0.87, back: -0.0035, climb: -0.6 * deg, roll: 0.3 * deg }] },
    alt: { back: 0.036, climb: 3.4 * deg, roll: -1.9 * deg, heave: 0.019, lock: 0.89, wait: rules.breaker.alt.wait * DT, beats: [{ at: 0.4, back: -0.010, climb: -1.3 * deg, roll: 0.5 * deg }, { at: 0.62, climb: 0.7 * deg, roll: -0.4 * deg }, { at: 0.87, back: -0.0035, climb: -0.6 * deg, roll: 0.3 * deg }] },
    raise: [{ at: 0.19, back: -0.003, climb: -0.8 * deg }],
    left: { shift: [0, 0.01, -0.009], turn: [-0.46, -0.28, -0.61], elbow: [0.4, -0.91, 0.15], shoulder: [0.08, -0.25, 0.3] },
  },
  {
    // It pushes as long as it burns and trembles with every step of the beam.
    weight: 1.1,
    fire: { back: 0.0020, climb: 0.16 * deg, roll: 0.30 * deg, heave: 0.0014, even: true },
    alt: { back: 0, climb: 0, roll: 0, heave: 0 },
    raise: [{ at: 0.21, roll: -0.6 * deg, climb: 0.3 * deg }],
    left: { shift: [0, 0.003, -0.01], turn: [-0.45, -0.36, -0.55], elbow: [0.07, -1, 0.15], shoulder: [0.08, -0.25, 0.17] },
  },
  {
    weight: 1.5,
    fire: { back: 0.038, climb: 3.4 * deg, roll: 1.2 * deg, heave: 0.026, lock: 1.1, wait: rules.piledriver.wait * DT, beats: [...teeth(11, 0.26, 1.07, 0.13 * deg, 0.0005), { at: 1.08, back: 0.007, climb: 0.9 * deg, roll: -0.5 * deg }] },
    alt: { back: 0.006, climb: 0.5 * deg, roll: 0, heave: 0 },
    raise: [{ at: 0.18, back: 0.006, climb: 0.9 * deg }],
    left: { shift: [0, 0.007, -0.002], turn: [-0.33, 0.08, -0.61], elbow: [0.47, -0.88, 0.15], shoulder: [0.14, -0.27, 0.03] },
  },
  {
    weight: 1.2,
    fire: { back: 0.031, climb: 3.8 * deg, roll: -1.1 * deg, heave: 0.016, lock: 1.66, wait: rules.plumbline.wait * DT, beats: [...teeth(11, 0.5, 1.6, 0.10 * deg, 0.0004), { at: 1.65, back: 0.0045, climb: 0.55 * deg, roll: 0.4 * deg }] },
    alt: { back: 0, climb: 0, roll: 0, heave: 0 },
    raise: [{ at: 0.2, back: 0.002, climb: -0.6 * deg, roll: -0.4 * deg }],
    left: { shift: [0, -0.026, 0.009], turn: [0.33, 0.375, -0.075], elbow: [0.065, -0.89, 0.18], shoulder: [-0.206, -0.222, 0.306] },
  },
]
