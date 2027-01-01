// Movement of the working parts, per tool. Tool axes as in the models: X right, Y forward, Z up, millimetres, degrees and seconds.
// A track is a function of time. assemble.mjs samples it into the GLB.
//   move: offset from rest   turn: [axis, degrees]   size: scale   morph: weight of a shape key
// `fire` starts at the shot and leads with its strongest movement: the first 50 ms carry it.

const clamp = (t, a = 0, b = 1) => Math.min(b, Math.max(a, t))
const ease = {
  linear: t => t,
  in: t => t * t * t,
  out: t => 1 - (1 - t) ** 3,
  snap: t => 1 - (1 - t) ** 5,
  io: t => t * t * (3 - 2 * t),
  step: t => (t < 1 ? 0 : 1),
  /** Arrives, passes the end a little and settles. */
  settle: t => 1 - Math.exp(-6.5 * t) * Math.cos(9.5 * t) * (1 - t),
}
/** Values at times. The third entry says how that value is reached. */
export const path = (...keys) => t => {
  if (t <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) {
    const [t1, b, how = 'io'] = keys[i], [t0, a] = keys[i - 1]
    if (t < t1) {
      const f = ease[how]((t - t0) / (t1 - t0))
      return Array.isArray(a) ? a.map((v, k) => v + (b[k] - v) * f) : a + (b - a) * f
    }
  }
  return keys.at(-1)[1]
}
const along = (axis, fn) => t => { const v = [0, 0, 0]; v[axis] = fn(t); return v }
const forward = fn => along(1, fn), up = fn => along(2, fn)
const turn = (axis, fn) => t => [axis, fn(t)]
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1]
const trigger = (hold = 0.07) => ({ move: forward(path([0, -3], [hold, -3], [hold + 0.08, 0])) })
const squeeze = { move: forward(path([0, 0], [0.02, -3, 'out'], [0.09, -3], [0.16, 0])) }

const seat = 40
/** The hot seat travels around the wheel to the bore. */
const around = degrees => {
  const r = 44, a = (90 + 40 - degrees) * Math.PI / 180, b = 130 * Math.PI / 180
  return [r * (Math.cos(a) - Math.cos(b)), 0, r * (Math.sin(a) - Math.sin(b))]
}

/** The Plumbline draws its wire in twelve clicks, quick at first and heavy at the end. The last one falls just before it can fire again. */
const clicks = t => { const n = 12, f = clamp((t - 0.45) / 1.3) ** 0.8 * n, k = Math.floor(f); return Math.min(n, k + ease.snap(f - k)) / n }

export const clips = {
  riveter: {
    fire: {
      length: 0.1333, nodes: {
        hammer: { move: forward(path([0, 12], [0.017, 34, 'out'], [0.03, 32], [0.085, -3, 'io'], [0.1333, 0])) },
        wheel: { turn: turn(Y, path([0, 0], [0.045, 0], [0.105, seat + 3, 'io'], [0.1333, seat])) },
        trigger: { move: forward(() => -3) },
      },
    },
    alt: {
      length: 0.75, nodes: {
        hammer: { move: forward(path([0, 14], [0.02, 36, 'out'], [0.07, 34], [0.22, -5, 'io'], [0.3, 0])) },
        wheel: { turn: turn(Y, path([0, 20], [0.018, seat, 'out'], [0.1, seat], [0.3, seat * 3 + 5, 'out'], [0.4, seat * 3])) },
        hot: {
          move: path([0, around(20)], [0.018, around(40), 'out'], [0.035, [0, 24, 0].map((v, i) => v + around(40)[i])], [0.0351, [0, 0, 0], 'step'], [0.75, [0, 0, 0]]),
          size: path([0, 1], [0.034, 1], [0.035, 0, 'step'], [0.3, 0], [0.38, 1, 'out']),
        },
        trigger: trigger(0.1),
      },
    },
    empty: { length: 0.2, nodes: { hammer: { move: forward(path([0, 0], [0.02, 6, 'out'], [0.08, -1], [0.14, 0])) }, trigger: squeeze } },
    raise: { length: 0.25, nodes: { wheel: { turn: turn(Y, path([0, -seat * 4], [0.25, 0, 'out'])) }, hammer: { move: forward(path([0, 16], [0.12, 16], [0.2, -2, 'out'], [0.25, 0])) } } },
  },

  breaker: {
    // The sled is home early, the jaws stay open and bite when the next shot is ready.
    fire: {
      length: 0.95, nodes: {
        sled: { move: forward(path([0, -20], [0.03, -50, 'out'], [0.075, -48], [0.36, 3, 'io'], [0.44, 0])) },
        spring_l: { size: t => [1, 1 + path([0, -20], [0.03, -50, 'out'], [0.075, -48], [0.36, 3, 'io'], [0.44, 0])(t) / 106, 1] },
        spring_r: { size: t => [1, 1 + path([0, -20], [0.03, -50, 'out'], [0.075, -48], [0.36, 3, 'io'], [0.44, 0])(t) / 106, 1] },
        jaw_u: { turn: turn(X, path([0, 6], [0.03, 16, 'out'], [0.11, 13], [0.8, 13], [0.88, -2, 'in'], [0.95, 0])) },
        jaw_l: { turn: turn(X, path([0, -5], [0.03, -13, 'out'], [0.11, -11], [0.8, -11], [0.88, 2, 'in'], [0.95, 0])) },
        puck: { move: path([0, [0, 0, 0]], [0.05, [0, 1.5, 1.5]], [0.1, [0, 0, 0]], [0.4, [0, -1.2, 1]], [0.48, [0, 0, 0]]) },
        trigger: trigger(0.09),
      },
    },
    alt: {
      length: 0.95, nodes: {
        puck: {
          move: path([0, [0, 40, 0]], [0.03, [0, 92, 0], 'linear'], [0.031, [0, 0, -34], 'step'], [0.5, [0, 0, -34]], [0.68, [0, 0, 2.5], 'out'], [0.76, [0, 0, 0]]),
          turn: turn(Z, path([0, 0], [0.5, 0], [0.76, 120, 'out'])),
          size: path([0, 1], [0.03, 1], [0.031, 0, 'step'], [0.45, 0], [0.46, 1, 'step']),
        },
        sled: { move: forward(path([0, -12], [0.04, -56, 'out'], [0.1, -54], [0.42, 3, 'io'], [0.5, 0])) },
        spring_l: { size: t => [1, 1 + path([0, -12], [0.04, -56, 'out'], [0.1, -54], [0.42, 3, 'io'], [0.5, 0])(t) / 106, 1] },
        spring_r: { size: t => [1, 1 + path([0, -12], [0.04, -56, 'out'], [0.1, -54], [0.42, 3, 'io'], [0.5, 0])(t) / 106, 1] },
        jaw_u: { turn: turn(X, path([0, 12], [0.05, 19, 'out'], [0.2, 15], [0.8, 13], [0.88, -2, 'in'], [0.95, 0])) },
        jaw_l: { turn: turn(X, path([0, -8], [0.05, -13, 'out'], [0.2, -11], [0.8, -11], [0.88, 2, 'in'], [0.95, 0])) },
        trigger: trigger(0.1),
      },
    },
    empty: { length: 0.24, nodes: { jaw_u: { turn: turn(X, path([0, 0], [0.06, 5, 'out'], [0.14, -1.5, 'in'], [0.2, 0])) }, jaw_l: { turn: turn(X, path([0, 0], [0.06, -4, 'out'], [0.14, 1, 'in'], [0.2, 0])) }, trigger: squeeze } },
    raise: { length: 0.25, nodes: { jaw_u: { turn: turn(X, path([0, 15], [0.13, 15], [0.19, -2, 'in'], [0.25, 0])) }, jaw_l: { turn: turn(X, path([0, -12], [0.13, -12], [0.19, 2, 'in'], [0.25, 0])) }, sled: { move: forward(path([0, -14], [0.16, 2, 'io'], [0.25, 0])) } } },
  },

  arc: {
    // Loops while the beam burns. The electrodes open and hum.
    fire: {
      length: 0.4, loop: true, nodes: {
        beam: { turn: turn(Y, path([0, 0], [0.4, 360, 'linear'])), size: t => { const w = 1.35 + 0.25 * Math.sin(t * 5 * Math.PI * 5); return [w, 1, w] } },
        plasma: { turn: turn(Z, path([0, 0], [0.4, 360, 'linear'])), size: t => 1.06 + 0.05 * Math.sin(t * 5 * Math.PI * 3) },
        prongs: { size: t => { const w = 1.12 + 0.018 * Math.sin(t * 5 * Math.PI * 6); return [w, 1, w] } },
        trigger: { move: forward(() => -3) },
      },
    },
    alt: {
      length: 0.6, loop: true, nodes: {
        beam: { turn: turn(Y, path([0, 0], [0.6, -360, 'linear'])), size: t => { const w = 1.6 + 0.15 * Math.sin(t / 0.6 * Math.PI * 4); return [w, 1, w] } },
        plasma: { turn: turn(Z, path([0, 0], [0.6, -360, 'linear'])), size: () => 1.08 },
        prongs: { size: t => { const w = 0.80 + 0.03 * Math.sin(t / 0.6 * Math.PI * 4); return [w, 1.04, w] } },
      },
    },
    idle: { length: 6, loop: true, nodes: { plasma: { turn: t => [[0.38, 0.2, 0.9], t * 60] }, beam: { turn: turn(Y, path([0, 0], [6, 360, 'linear'])), size: t => { const w = 0.55 + 0.1 * Math.sin(t / 6 * Math.PI * 6); return [w, 1, w] } } } },
    empty: { length: 0.24, nodes: { prongs: { size: path([0, [1, 1, 1]], [0.05, [1.07, 1, 1.07], 'out'], [0.2, [1, 1, 1]]) }, trigger: squeeze } },
    raise: { length: 0.25, nodes: { prongs: { size: path([0, [0.62, 0.86, 0.62]], [0.09, [0.62, 0.86, 0.62]], [0.21, [1.07, 1.02, 1.07], 'out'], [0.25, [1, 1, 1]]) } } },
  },

  piledriver: {
    fire: {
      length: 1.15, nodes: {
        weight: {
          // Falls, bounces, waits, then the rack winds it home tooth by tooth.
          move: forward(t => t < 0.2 ? path([0, 70], [0.038, 247, 'linear'], [0.075, 232, 'out'], [0.115, 247, 'in'], [0.2, 247])(t)
            : (() => { const n = 11, f = clamp((t - 0.26) / 0.82) * n, k = Math.floor(f); return 247 * (1 - Math.min(n, k + ease.out(f - k)) / n) - 3 * path([1.06, 0], [1.09, 1, 'out'], [1.15, 0])(t) })()),
        },
        tray: { turn: turn(Y, path([0, 0], [0.18, 0], [0.32, 52, 'io'], [0.4, 52], [0.56, -78, 'io'], [0.66, -78], [0.96, 4, 'io'], [1.04, 0])) },
        slug: { size: path([0, 1], [0.38, 1], [0.39, 0, 'step'], [0.58, 0], [0.59, 1, 'step']), move: path([0, [0, 0, 0]], [0.26, [0, 0, 0]], [0.38, [20, 0, 4], 'in'], [0.39, [0, 0, 0], 'step'], [1.15, [0, 0, 0]]) },
        trigger: trigger(0.1),
      },
    },
    // Sets the slug off in the air. The rack gives a short jerk.
    alt: { length: 0.22, nodes: { weight: { move: forward(path([0, 0], [0.025, 16, 'out'], [0.12, -2], [0.2, 0])) }, trigger: squeeze } },
    empty: { length: 0.26, nodes: { weight: { move: forward(path([0, 0], [0.03, 10, 'out'], [0.12, -2], [0.2, 0])) }, tray: { turn: turn(Y, path([0, 0], [0.06, 7, 'out'], [0.2, 0])) }, trigger: squeeze } },
    raise: { length: 0.25, nodes: { weight: { move: forward(path([0, 60], [0.06, 60], [0.18, -4, 'in'], [0.25, 0])) }, tray: { turn: turn(Y, path([0, -24], [0.2, 3, 'io'], [0.25, 0])) } } },
  },

  plumbline: {
    fire: {
      length: 1.8, nodes: {
        wire: { morph: t => Math.exp(-t * 7) * Math.cos(t * 2 * Math.PI * 34) },
        drum: {
          turn: turn(X, t => t < 0.45 ? path([0, 40], [0.04, 78, 'out'], [0.12, 70], [0.45, 70])(t) : 70 - 430 * clicks(t)),
        },
        ratchet: { turn: turn(X, t => t < 0.45 ? path([0, -60], [0.05, -180, 'out'], [0.45, -180])(t) : -180 + 540 * clicks(t)) },
        sight: { turn: turn(X, path([0, 1.5], [0.05, -2.2, 'out'], [0.16, 0.7], [0.3, 0])) },
        trigger: trigger(0.1),
      },
    },
    empty: { length: 0.3, nodes: { wire: { morph: t => 0.25 * Math.exp(-t * 14) * Math.cos(t * 2 * Math.PI * 34) }, trigger: squeeze } },
    raise: { length: 0.25, nodes: { sight: { turn: turn(X, path([0, 82], [0.06, 82], [0.2, -5, 'out'], [0.25, 0])) }, drum: { turn: turn(X, path([0, 77], [0.25, 0, 'out'])) } } },
  },
}
