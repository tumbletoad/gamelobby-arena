// Every number that decides how the tools move in the own hands. Metres, seconds and radians, in the axes of the eye: x right, y up, z back.
const deg = Math.PI / 180

/** One push. `back` in metres, the others in radians. `heave` is the slow part that a heavy tool adds. */
export interface Recoil { back: number; climb: number; roll: number; heave: number }
/** How the left arm carries a tool. The housing of the Ram follows the forearm, so the elbow decides where it hangs. */
export interface Support {
  /** Moves the hand on its grip, in the frame of the tool, and turns it there: pitch, yaw, roll. */
  shift: number[]; turn: number[]
  /** Where the elbow points and where the shoulder stands, from the eye. */
  elbow: number[]; shoulder: number[]
}
export interface ToolFeel { fire: Recoil; alt: Recoil; /** How far a turn and a step move it. 1 is the Riveter. */ weight: number; left: Support }

export const feel = {
  /** Vertical angle of view of the hands. The holds in assets/tools/grips.json are arranged for it. */
  view: 55 * deg,

  /** The faint light that keeps dark steel readable in the shade: where it stands, in the axes of the eye, and how strong its parts are. */
  eyeLight: { from: [-0.5, 0.75, 0.45], body: 0.15, sheen: 0.014, rim: 0.005 },

  /** The tool trails behind a turn. */
  sway: { rate: 17, mostYaw: 2.4 * deg, mostPitch: 1.8 * deg, shift: 0.16, roll: 0.5 },
  /** One step per stride, on the same metre as the sound of the feet. Fades above running speed, where the feet hardly matter. */
  bob: { stride: 1.87, x: 0.0044, y: 0.0036, roll: 0.55 * deg, from: 0.6, full: 7, fade: 8.5, gone: 14, left: 0.3, rate: 9 },
  lean: { rate: 11, x: 0.0010, z: 0.0008, roll: 0.3 * deg },
  air: { rate: 12, y: 0.0014, most: 0.016, pitch: 0.12 * deg },
  land: { rate: 14, perSpeed: 0.0017, most: 0.024, pitch: 0.7 },
  slide: { rate: 12, x: -0.010, y: -0.014, z: 0.018, pitch: 1.5 * deg, roll: -11 * deg },
  kick: { rate: 13, x: 0.016, roll: 4.5 * deg },
  breath: { x: 0.0007, y: 0.0012, x1: 0.9, y1: 1.7 },

  /** Rates of the springs that carry a shot. The fast ones peak after 1/rate: 20 ms back, 32 ms up. */
  recoil: { back: 50, climb: 31, roll: 26, heave: 10, heaveY: -0.35, heavePitch: 0.9 },

  /** The simulation keeps the hands busy for 0.25 s. The new tool stands still when that time is over. */
  change: { down: 0.085, up: 0.165, x: 0.035, y: -0.21, z: 0.05, pitch: -34 * deg, roll: 10 * deg },

  /** The Ram. The fist is out after 45 ms, before the push is felt. The tool makes room for it. */
  ram: { cock: 0.014, out: 0.045, stay: 0.09, back: 0.28, jolt: 0.014, asideRate: 24, x: 0.034, y: -0.034, z: 0.03, yaw: -3 * deg, roll: 8 * deg },
  /** A charge is on its way when the event comes, so the hand is already out. */
  throw: { out: 0.035, back: 0.29 },

  /** What is left of all movement while looking through the lens of the Plumbline, and where that lens is held. */
  zoom: { full: 2.6, calm: 0.12, recoil: 0.45, z: -0.27 },
  /** What is left of a shot when the player asked for a calm picture. Everything else stands still. */
  quiet: 0.35,

  /** Needles run from -sweep to sweep. */
  needle: { sweep: 125 * deg, rate: 15, damping: 0.42, flick: 1.5 },
  heat: { perShot: 0.09, cool: 0.55 },
  bob3: { rate: 11, damping: 0.13, pull: 0.9, most: 0.9 },

  arms: {
    /** Shoulders, from the eye. Lower and wider than real ones, so sleeves leave the picture at its corners. */
    shoulder: [0.215, -0.30, 0.10],
    /** Size of the left arm in the own picture, and of the Ram on it. Close to the eye the true housing would hide the tool. */
    left: 0.80, housing: 0.68,
    /** Where the right elbow points: out, up, back. */
    elbow: [0.62, -0.78, 0.10],
    /** The left arm while it rams or throws. */
    ramFrom: { elbow: [-0.70, -0.70, 0.12], shoulder: [-0.215, -0.30, 0.10] }, throwFrom: { elbow: [-0.70, -0.70, 0.12], shoulder: [-0.215, -0.30, 0.10] },
    /** Palm of the left hand on its way, from the eye. */
    ramCock: [-0.23, -0.25, -0.20], ramOut: [-0.115, -0.135, -0.56], ramTurn: [0, -5 * deg, -60 * deg],
    throwCock: [-0.24, -0.20, -0.30], throwOut: [-0.105, -0.12, -0.55], throwTurn: [-24 * deg, -14 * deg, -28 * deg],
    /** Index, middle, ring and thumb, from open to closed. */
    curlRight: [0.52, 0.93, 0.93, 0.80], curlLeft: [0.90, 0.92, 0.92, 0.80], curlUnder: [0.70, 0.74, 0.74, 0.50], curlOpen: [0.16, 0.20, 0.26, 0.15], curlFist: [1, 1, 1, 0.95, 1],
  },
} as const

/** In the order of the slots. */
export const tools: readonly ToolFeel[] = [
  { weight: 1.0, fire: { back: 0.0085, climb: 0.55 * deg, roll: 0.25 * deg, heave: 0 }, alt: { back: 0.026, climb: 2.4 * deg, roll: -1.0 * deg, heave: 0.004 }, left: { shift: [0, 0.011, -0.01], turn: [0.02, -0.99, -0.51], elbow: [-0.06, -1, 0.15], shoulder: [-0.1, -0.38, 0.3] } },
  { weight: 1.35, fire: { back: 0.040, climb: 4.2 * deg, roll: 1.4 * deg, heave: 0.014 }, alt: { back: 0.034, climb: 3.0 * deg, roll: -1.6 * deg, heave: 0.016 }, left: { shift: [0, 0.01, -0.009], turn: [-0.46, -0.28, -0.61], elbow: [0.4, -0.91, 0.15], shoulder: [0.08, -0.25, 0.3] } },
  { weight: 1.1, fire: { back: 0.0022, climb: 0.10 * deg, roll: 0.14 * deg, heave: 0 }, alt: { back: 0, climb: 0, roll: 0, heave: 0 }, left: { shift: [0, 0.011, -0.01], turn: [-0.45, -0.36, -0.55], elbow: [0.07, -1, 0.15], shoulder: [0.08, -0.25, 0.17] } },
  { weight: 1.5, fire: { back: 0.036, climb: 3.0 * deg, roll: 1.0 * deg, heave: 0.022 }, alt: { back: 0.006, climb: 0.5 * deg, roll: 0, heave: 0 }, left: { shift: [0, 0.007, -0.002], turn: [-0.33, 0.08, -0.61], elbow: [0.47, -0.88, 0.15], shoulder: [0.14, -0.27, 0.03] } },
  { weight: 1.2, fire: { back: 0.030, climb: 3.4 * deg, roll: -0.8 * deg, heave: 0.012 }, alt: { back: 0, climb: 0, roll: 0, heave: 0 }, left: { shift: [0, -0.03, 0.01], turn: [0.38, 0.38, -0.17], elbow: [0.37, -0.93, 0.15], shoulder: [-0.21, -0.25, 0.26] } },
]
