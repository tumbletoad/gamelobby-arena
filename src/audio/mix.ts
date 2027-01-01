import type { Vec } from '../sim/math.ts'

/** In order: rank, voice cap, reference distance, limit in metres, trim,
 * dip during a threat, minimum gain at long range. */
export const levels = {
  alarm:     [96, 4,  8,  58, 1,   1,   0],
  confirm:   [93, 3,  1,   0, .74, 1,   0],
  objective: [91, 4, 14, 110, .84, 1,   .42],
  feet:      [84, 8,  7,  28, .99, 1,   0],
  flight:    [80, 5,  4,  18, .66, .91, 0],
  injury:    [76, 5,  5,  36, .82, .89, 0],
  score:     [74, 2,  1,   0, .85, .91, 0],
  item:      [73, 4,  7,  34, .82, .95, 0],
  body:      [66, 3,  5,  34, .75, .83, 0],
  tool:      [62, 9,  8,  62, .75, .59, 0],
  blast:     [57, 4, 11,  75, .85, .48, 0],
  machine:   [46, 7,  8,  75, .69, .62, .16],
  impact:    [40, 6,  4,  28, .65, .49, 0],
  detail:    [32, 4,  4,  15, .55, .44, 0],
  bed:       [10, 4,  7,  33, .54, .38, 0],
} as const
export type Bus = keyof typeof levels
export const voiceLimit = 32
export type Zone = 'open' | 'hall' | 'culvert'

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

// Image-source delays for the first wall returns, then a sparse, decorrelated
// diffuse field. Low-pass the late energy as successive reflections lose treble.
function room(ctx: BaseAudioContext, distances: number[], rt60: number) {
  const rate = ctx.sampleRate
  const impulse = ctx.createBuffer(2, Math.ceil(rt60 * rate), rate)
  let seed = 19333
  for (let ear = 0; ear < 2; ear++) {
    const data = impulse.getChannelData(ear)
    for (let i = 0; i < distances.length; i++) {
      const travel = distances[i] + (i % 2 ? .18 : -.18) * ear
      data[Math.round(rate * travel / 343)] = (i % 2 ? -.38 : .51) / (1 + .26 * i)
    }
    let air = 0
    for (let i = Math.round(rate * .022); i < data.length; i++) {
      seed = Math.imul(1664525, seed) + 1013904223 | 0
      air += .36 * (seed / 2147483648 - air)
      data[i] += .066 * air * Math.exp(-6.908 * i / data.length)
    }
  }
  const reverb = ctx.createConvolver()
  reverb.normalize = false
  reverb.buffer = impulse
  return reverb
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
  const hall = ctx.createGain(), pipe = ctx.createGain()
  hall.gain.value = .046
  pipe.gain.value = 0
  hall.connect(room(ctx, [5.8, 8.3, 13, 17.1, 21.3], .94)).connect(water)
  pipe.connect(room(ctx, [1.71, 2.67, 4.12, 9.91, 16], .48)).connect(water)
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
  for (const name of names) {
    const bus = buses[name] = ctx.createGain()
    bus.gain.value = levels[name][4]
    if (name === 'score' || name === 'confirm') {
      bus.connect(feedback)
      continue
    }
    let last: AudioNode = bus
    if (name === 'tool' || name === 'blast') {
      // Leave space for studs, the seal alarm and the pilot valves.
      for (const hz of [3600, 1300, 840]) {
        const notch = ctx.createBiquadFilter()
        notch.type = 'peaking'
        notch.frequency.value = hz
        notch.Q.value = hz === 840 ? 2.5 : 3.4
        notch.gain.value = -5
        last = last.connect(notch)
      }
    }
    last.connect(name === 'feet' ? water : world)
    if (name !== 'bed' && name !== 'alarm') {
      last.connect(hall)
      last.connect(pipe)
    }
  }
  let zone: Zone = 'open', submerged = false, release = 0
  function ambience(next: Zone, underwater: boolean) {
    const t = ctx.currentTime
    if (zone !== next) {
      zone = next
      approach(hall.gain, zone === 'hall' ? .26 : .046, t, .071)
      approach(pipe.gain, zone === 'culvert' ? .33 : 0, t, .071)
    }
    if (submerged !== underwater) {
      submerged = underwater
      approach(water.frequency, submerged ? 884 : 19600, t, .023)
    }
  }
  function duck(foot: boolean) {
    const t = ctx.currentTime
    if (foot) {
      for (const cut of [world, feedback]) {
        cut.gain.cancelScheduledValues(t)
        approach(cut.gain, cut === world ? -10 : -4, t, .002)
        approach(cut.gain, 0, t + .074, .041)
      }
    }
    if (t + .066 < release) return
    release = t + .136
    for (let i = 0; i < names.length; i++) {
      const name = names[i]
      const [, , , , gain, dip] = levels[name]
      if (dip === 1) continue
      const fader = buses[name].gain
      fader.cancelScheduledValues(t)
      approach(fader, gain * dip, t, .005)
      approach(fader, gain, release, .12)
    }
  }
  return { master, buses, ambience, duck, disconnect: () => ceiling.disconnect() }
}
