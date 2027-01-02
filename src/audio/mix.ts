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
  scene:     [14, 6,  5,  42, .8, .3,  0, 1, 1],
  bed:       [10, 4,  7,  33, .27, .38, 0, 0, 0],
} as const
export type Bus = keyof typeof levels
/** How far each group gives way while a step lands nearby, at least. Guns keep the weight they have under any threat, and what somebody has to hear at once never gives way. */
const aside: Partial<Record<Bus, number>> = { feet: 1, confirm: 1, tool: 1, blast: 1, alarm: 1, objective: 1, score: .5, body: .5, injury: .35 }
/** Guns step back further for a signal than for a step. */
const under: Partial<Record<Bus, number>> = { tool: .3, blast: .28 }
/** Seconds that everything stays back for a step and for a signal, and that the contact band stays open for a step. */
const hold = { step: .136, signal: .2, contact: .074 }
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

/** Seconds on the clock of the device during which others stay back. */
type Gap = [from: number, to: number]
/** One gap for each start, in order. Those that touch become one. */
function gaps(starts: readonly number[], length: number): Gap[] {
  const row: Gap[] = []
  for (const t of starts) {
    const last = row.at(-1)
    if (last && t <= last[1]) last[1] = t + length
    else row.push([t, t + length])
  }
  return row
}
/** Plans a value again from now on: as low as the lowest open gap asks, and back to `rest` after the last one. A glide that is under way goes on as it was, but for the last trace of one that is over for more than a second, .00007 in gain. */
function follow(param: AudioParam, rest: number, asks: (readonly [Gap[], number])[], fall: number, rise: number, now: number) {
  const turns = asks.flatMap(([gaps]) => gaps.flat()).sort((a, b) => a - b)
  // The device goes on meanwhile. Where a gap is taken back that it has just begun, this brings the value back up.
  let value = rest, tau = rise, due = true
  param.cancelScheduledValues(now)
  for (const t of turns) {
    if (t > now && due) { approach(param, value, now, tau); due = false }
    const next = asks.reduce((low, [gaps, v]) => gaps.some(([from, to]) => from <= t && t < to) ? Math.min(low, v) : low, rest)
    if (next === value) continue
    tau = next < value ? fall : rise
    value = next
    if (t > now) approach(param, value, t, tau)
    else due = true
  }
  if (due) approach(param, value, now, tau)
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
  // Your own feet and those of your friends. Under fire they cover more of a rival's step than the guns do.
  const kin = ctx.createGain()
  kin.connect(buses.feet)
  /** Who gives way, and by how much for a step and for a signal. */
  const giving = names.map(name => {
    const [, , , , gain, threat] = levels[name]
    return { fader: buses[name].gain, gain, step: Math.min(threat, aside[name] ?? .28), signal: under[name] ?? threat }
  }).filter(({ step, signal }) => step < 1 || signal < 1)
  /** When each of them is heard, for as long as its gap still counts. Everything makes room for a heavy step and a signal, and only your own feet and those of friends for any move of a rival. */
  const asked = { step: [] as number[], signal: [] as number[], rival: [] as number[] }
  let submerged = false
  function dive(underwater: boolean) {
    if (submerged === underwater) return
    submerged = underwater
    approach(water.frequency, submerged ? 884 : 19600, ctx.currentTime, .023)
  }
  function plan(what: keyof typeof asked, now: number) {
    if (what === 'rival') return follow(kin.gain, 1, [[gaps(asked.rival, hold.contact), .4]], .002, .041, now)
    if (what === 'step') for (const [cut, depth] of [[world, -9], [feedback, -4]] as const) follow(cut.gain, 0, [[gaps(asked.step, hold.contact), depth]], .002, .041, now)
    const step = gaps(asked.step, hold.step), signal = gaps(asked.signal, hold.signal)
    follow(back.gain, 1, [[step, .2], [signal, .2]], .005, .12, now)
    for (const to of giving) follow(to.fader, to.gain, [[step, to.gain * to.step], [signal, to.gain * to.signal]], .005, .12, now)
  }
  /** Opens a gap for something that is heard `late` seconds from now. Whatever asks later may be heard earlier, so every gap that is still open or to come counts, in any order. Returns how to take it back, which does nothing once it has begun. */
  function duck(what: keyof typeof asked, late = 0) {
    const starts = asked[what], now = ctx.currentTime, t = now + late
    while (starts[0] < now - 1.2) starts.shift()
    const again = starts.includes(t)
    starts.push(t)
    starts.sort((a, b) => a - b)
    if (!again) plan(what, now)
    return () => {
      const now = ctx.currentTime
      if (now >= t) return
      starts.splice(starts.indexOf(t), 1)
      if (!starts.includes(t)) plan(what, now)
    }
  }
  return { master, buses, back, kin, dive, duck, disconnect: () => ceiling.disconnect() }
}
