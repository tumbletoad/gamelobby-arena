import type { Vec } from '../sim/math.ts'

/** In order: rank, voice cap, reference distance, limit in metres, trim,
 * dip during a threat, minimum gain at long range, echo of the space, first reflections. */
export const levels = {
  alarm:     [96, 4,  8,  58, 1,   1,   0, 0, 0],
  confirm:   [93, 3,  1,   0, .92, 1,   0, 0, 0],
  objective: [91, 4, 14, 110, .84, 1,   .42, .8, 3],
  feet:      [84, 12, 7,  28, 1.15, 1,  0, .5, 3],
  flight:    [80, 5,  4,  18, .66, .91, 0, .35, 0],
  injury:    [76, 5,  5,  36, .82, .89, 0, .7, 2],
  score:     [74, 2,  1,   0, .85, .91, 0, 0, 0],
  item:      [73, 4,  7,  34, .82, .95, 0, .7, 1],
  body:      [66, 3,  5,  34, .75, .83, 0, .8, 3],
  tool:      [62, 9,  8,  62, .63, .42, 0, 1.4, 6],
  blast:     [57, 4, 11,  75, .85, .38, 0, 2, 6],
  machine:   [46, 7,  8,  75, .69, .62, .16, 1, 0],
  impact:    [40, 6,  4,  28, .65, .38, 0, .7, 1],
  detail:    [32, 4,  4,  15, .55, .44, 0, .4, 1],
  bed:       [10, 4,  7,  33, .27, .38, 0, 0, 0],
} as const
export type Bus = keyof typeof levels
/** How far each group gives way while a step lands nearby, at least. Guns keep the weight they have under any threat, and what somebody has to hear at once never gives way. */
const aside: Partial<Record<Bus, number>> = { feet: 1, confirm: 1, tool: 1, blast: 1, alarm: 1, objective: 1, score: .5, body: .5, injury: .35 }
/** Guns step back further for a signal than for a step, and everything stays back for so many seconds. */
const under: Partial<Record<Bus, number>> = { tool: .3, blast: .28 }, hold = .2
export const voiceLimit = 32

export function attenuation(bus: Bus, distance: number) {
  const [, , near, far, , , floor] = levels[bus]
  if (!far || distance <= near) return 1
  const edge = Math.max(0, Math.min(1, (far - distance) / (.3 * far)))
  return floor + (1 - floor) * edge * (near / distance) ** (bus === 'feet' ? .96 : 1.16)
}

/** Vector points from the ear to the source. Positive velocity is receding. */
export function doppler(dx: number, dy: number, dz: number, d: number, source: Vec, ear: Vec) {
  if (d < .05) return 1
  const speed = (dx * (source.x - ear.x) + dy * (source.y - ear.y) + dz * (source.z - ear.z)) / d
  return 343 / (343 + Math.max(-90, Math.min(90, speed)))
}

export function approach(param: AudioParam, value: number, time: number, tau: number) {
  if (tau === 0) param.value = value
  else param.setTargetAtTime(value, time, tau)
}

export function mixer(ctx: BaseAudioContext, destination: AudioNode) {
  const master = ctx.createGain()
  // Instantaneous soft ceiling. No compressor look-ahead on direct sound.
  const ceiling = ctx.createWaveShaper()
  ceiling.curve = Float32Array.from({ length: 4097 }, (_, i) => .93 * Math.tanh((i - 2048) / 1905))
  master.connect(ceiling).connect(destination)
  const water = ctx.createBiquadFilter()
  water.frequency.value = 19600
  water.Q.value = -3
  water.connect(master)
  const buses = {} as Record<Bus, GainNode>
  const names = Object.keys(levels) as Bus[]
  // Open the contact band only while a nearby runner plants a boot.
  // Keep the dry alert path independent of the underwater filter.
  const world = ctx.createBiquadFilter(), feedback = ctx.createBiquadFilter()
  for (const cut of [world, feedback]) {
    cut.type = 'peaking'
    cut.frequency.value = 3570
    cut.Q.value = 2.4
  }
  world.connect(water)
  feedback.connect(master)
  // What the walls give back makes room for a step like everything else.
  const back = ctx.createGain()
  back.connect(world)
  for (const name of names) {
    const bus = buses[name] = ctx.createGain()
    bus.gain.value = levels[name][4]
    if (name === 'score' || name === 'confirm') {
      bus.connect(feedback)
      continue
    }
    bus.connect(name === 'feet' ? water : world)
  }
  /** When a step, and when a signal, stops holding the others down. */
  let submerged = false, step = 0, signal = 0
  function dive(underwater: boolean) {
    if (submerged === underwater) return
    submerged = underwater
    approach(water.frequency, submerged ? 884 : 19600, ctx.currentTime, .023)
  }
  /** Opens a gap for something that is heard `late` seconds from now. */
  function duck(foot: boolean, late = 0) {
    const t = ctx.currentTime + late
    if (foot) {
      for (const cut of [world, feedback]) {
        cut.gain.cancelScheduledValues(t)
        approach(cut.gain, cut === world ? -9 : -4, t, .002)
        approach(cut.gain, 0, t + .074, .041)
      }
    }
    if (t + .066 < (foot ? step : signal)) return
    if (foot) step = t + .136
    else signal = t + hold
    const end = Math.max(step, signal)
    approach(back.gain, .2, t, .005)
    approach(back.gain, 1, end, .12)
    for (let i = 0; i < names.length; i++) {
      const name = names[i]
      const [, , , , gain, threat] = levels[name], held = under[name] ?? threat, low = Math.min(threat, aside[name] ?? .28, signal > t ? held : 1)
      if (low === 1) continue
      const fader = buses[name].gain
      fader.cancelScheduledValues(t)
      if (t < step) approach(fader, gain * low, t, .005)
      // What a step held down further comes back to where the signal keeps it.
      if (signal > step) approach(fader, gain * held, Math.max(t, step), t < step ? .12 : .005)
      approach(fader, gain, end, .12)
    }
  }
  return { master, buses, back, dive, duck, disconnect: () => ceiling.disconnect() }
}
