import type { Vec } from '../sim/math.ts'
import { approach } from './mix.ts'
import { bands, edgeOf, slots, type Rooms } from './rooms.ts'
import type { Bounce } from './shape.ts'

/** How fast a direction follows the head. Headphones fade from one direction to the next by themselves, and only start late when the way there is smoothed as well. Speakers would click. */
export const glide = (headphones: boolean) => headphones ? 0 : .008

/** The echo of a space for both ears, from the energy that was heard in it. Single arrivals at first, as many as a room of its size gives, then more and more until they flow together. Each comes from a side, so the ears get it at different times, but equally loud. */
export function impulse(rate: number, { free, echo }: Rooms['spaces'][number], seed = 7): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const random = () => { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296 }
  const energy = echo.map(row => row.map(v => v > -99 ? 10 ** (v / 10) : 0))
  // What is 40 dB down drowns in any fight, and costs as much as the rest.
  const part = (k: number) => energy[1][k] * (edgeOf[k + 1] - edgeOf[k])
  let last = slots, total = 0, rest = 0
  for (let k = 0; k < slots; k++) total += part(k)
  while (last > 1 && (rest += part(last - 1)) < total * 1e-4) last--
  const n = Math.ceil(edgeOf[last] * rate), ears: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [new Float32Array(n), new Float32Array(n)]
  const volume = (1.5 * free) ** 3, side = .00033 * rate
  for (let i = 0; i < n;) {
    const t = i / rate, dense = Math.min(rate / 5, Math.max(500, 5.1e8 * t * t / volume))
    const a = Math.sin(random() * 2 * Math.PI), high = Math.sqrt(rate / dense) * (.5 + random()) * .93 * (random() < .5 ? -1 : 1)
    for (let ear = 0; ear < 2; ear++) {
      const s = ear ? a : -a, at = Math.round(i + side * (1 - s))
      if (at < n) ears[ear][at] += high
    }
    i += Math.max(1, Math.round(-Math.log(1 - random()) * rate / dense))
  }
  // Split at the middle between the bands, give each its own course, and add them up again.
  const splits = bands.slice(1).map((hz, b) => 1 - Math.exp(-2 * Math.PI * Math.sqrt(hz * bands[b]) / rate))
  // Long waves reach both ears alike. Without that, chance makes the first arrivals louder for one ear, and a dull shot around a corner would seem to come from there.
  const wide = [0, .2, 1, 1], even = [1.04, 1.5, 1, 1]
  const course = energy.map(row => row.map(v => Math.sqrt(v / rate)))
  const held = ears.map(() => splits.map(() => 0)), left = [0, 0], parts = [0, 0]
  for (let i = 0, k = 0; i < n; i++) {
    const t = i / rate
    while (k < last - 1 && t >= edgeOf[k + 1]) k++
    // Between the middles of two slots the level moves evenly.
    const middle = (edgeOf[k] + edgeOf[k + 1]) / 2, to = Math.max(0, Math.min(last - 1, t < middle ? k - 1 : k + 1))
    const far = Math.abs((edgeOf[to] + edgeOf[to + 1]) / 2 - middle), w = far ? Math.min(1, Math.abs(t - middle) / far) : 0
    for (let ear = 0; ear < 2; ear++) { left[ear] = ears[ear][i]; ears[ear][i] = 0 }
    for (let b = 0; b < course.length; b++) {
      for (let ear = 0; ear < 2; ear++) {
        parts[ear] = left[ear]
        if (b < splits.length) { parts[ear] = held[ear][b] += splits[b] * (left[ear] - held[ear][b]); left[ear] -= parts[ear] }
      }
      const gain = (course[b][k] + (course[b][to] - course[b][k]) * w) * Math.min(1, (n - i) / (.1 * n)) * even[b]
      const both = (parts[0] + parts[1]) / 2, apart = (parts[1] - parts[0]) / 2 * wide[b]
      ears[0][i] += (both - apart) * gain
      ears[1][i] += (both + apart) * gain
    }
  }
  return ears
}

/** Strength of an echo beside the direct sound at one metre. */
export function strength(ears: Float32Array[]) {
  let sum = 0
  for (const data of ears) for (const x of data) sum += x * x
  return Math.sqrt(sum / ears.length)
}

// The corners and the faces of a cube. First reflections come from the nearest of these, which is closer than anybody can tell for an echo.
const sides: [number, number, number][] = []
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
  const m = Math.abs(x) + Math.abs(y) + Math.abs(z)
  if (m === 1 || m === 3) sides.push([x / Math.sqrt(m), y / Math.sqrt(m), z / Math.sqrt(m)])
}

/** A part of the echo hangs in the graph only while something rings in it. Even in silence it would cost the sound thread as much as a whole fight. */
interface Ringing { awake: boolean; from: AudioNode[]; users: number; until: number }

/** Everything that comes back from the walls. Its directions stay with the place while the head turns. */
export function createEcho(ctx: BaseAudioContext, out: AudioNode, headphones: boolean) {
  const turn = { cy: 1, sy: 0, cp: 1, sp: 0 }
  const model = (): PanningModelType => headphones ? 'HRTF' : 'equalpower'
  function panner() {
    const pan = ctx.createPanner()
    pan.panningModel = model()
    pan.rolloffFactor = 0
    return pan
  }
  function aim(pan: PannerNode, x: number, y: number, z: number, tau: number) {
    const depth = x * turn.sy + z * turn.cy, t = ctx.currentTime
    approach(pan.positionX, x * turn.cy - z * turn.sy, t, tau)
    approach(pan.positionY, y * turn.cp + depth * turn.sp, t, tau)
    approach(pan.positionZ, depth * turn.cp - y * turn.sp, t, tau)
  }
  /** Spaces that ring at a time, and reflections on their way. Three spaces are more than anybody tells apart. */
  let most = 3, room = 60
  const walls = sides.map(([x, y, z]) => { const pan = panner(); return { x, y, z, pan, awake: false, from: [pan], users: 0, until: 0 } })
  const spaces: (Ringing & { input: GainNode; inside: GainNode; outside: GainNode; pan: PannerNode; share: number; through: number; tail: number; early: number; steady: number; x: number; y: number; z: number; to: Vec; known: boolean })[] = []
  let turned = 0
  function wake(part: Ringing & Vec & { pan: PannerNode }) {
    if (part.awake) return
    part.awake = true
    aim(part.pan, part.x, part.y, part.z, 0)
    for (const node of part.from) node.connect(out)
  }
  const fading: { until: number; nodes: AudioNode[] }[] = []

  return {
    /** How loud each space is heard at the ear, inside or through its opening. */
    spaces: spaces as readonly { share: number; through: number }[],
    add(room: Rooms['spaces'][number], seed: number) {
      const ears = impulse(ctx.sampleRate, room, seed), buffer = ctx.createBuffer(2, ears[0].length, ctx.sampleRate)
      // A culvert is some 10 dB louder than a hall. A little less of that leaves room for the fight.
      const level = Math.max(1e-6, strength(ears)) ** -.3
      ears.forEach((data, ear) => buffer.copyToChannel(data.map(x => x * level), ear))
      // What a door lets through of the first tenth of a second, in which the ear decides where a sound is.
      let early = 0
      for (let i = 0; i < Math.min(ears[0].length, .1 * ctx.sampleRate); i++) early += ((ears[0][i] + ears[1][i]) / 2 * level) ** 2
      // And of a sound that goes on, in the band that rings the most.
      const steady = level ** 2 * Math.max(...room.echo.map(row => row.reduce((sum, v, k) => sum + 10 ** (v / 10) * (edgeOf[k + 1] - edgeOf[k]), 0)))
      const input = ctx.createGain(), convolver = ctx.createConvolver(), inside = ctx.createGain(), outside = ctx.createGain(), dull = ctx.createBiquadFilter()
      input.channelCount = 1
      input.channelCountMode = 'explicit'
      convolver.normalize = false
      convolver.buffer = buffer
      inside.gain.value = outside.gain.value = 0
      outside.channelCount = 1
      outside.channelCountMode = 'explicit'
      dull.frequency.value = 3800
      dull.Q.value = -3
      const pan = panner()
      input.connect(convolver).connect(inside)
      convolver.connect(outside).connect(dull).connect(pan)
      spaces.push({ input, inside, outside, pan, from: [inside, pan], awake: false, users: 0, until: 0, tail: buffer.duration, early, steady, share: 0, through: 0, x: 0, y: 0, z: -1, to: { x: 0, y: 0, z: -1 }, known: false })
    },
    /** Lets a sound ring in a space until `end` is called. */
    send(s: number, from: AudioNode) {
      const space = spaces[s], node = ctx.createGain()
      wake(space)
      space.users++
      from.connect(node).connect(space.input)
      return { node, end() { from.disconnect(node); node.disconnect(); space.users--; space.until = ctx.currentTime + space.tail } }
    },
    /** Whether a sound in this space is worth an echo now. */
    heard(s: number) {
      const loud = (k: number) => Math.max(Math.sqrt(spaces[k].share), spaces[k].through), mine = loud(s)
      if (mine < .06) return false
      let before = 0
      for (let k = 0; k < spaces.length; k++) if (k !== s && (loud(k) > mine || (loud(k) === mine && k < s))) before++
      return before < most
    },
    /** How much of each space is here, and for the others from where and how far their echo comes in. */
    place(s: number, share: number, way?: { length: number; bend: number; x: number; y: number; z: number }) {
      const space = spaces[s], t = ctx.currentTime, through = way ? Math.sqrt(1 - share) * .8 / (1 + way.length / 7) * Math.exp(-.3 * way.bend) : 0
      if (Math.abs(share - space.share) > .004) { space.share = share; approach(space.inside.gain, Math.sqrt(share), t, .06) }
      if (Math.abs(through - space.through) > .004) { space.through = through; approach(space.outside.gain, through, t, .06) }
      if (!way) return
      space.to.x = way.x; space.to.y = way.y; space.to.z = way.z
      // The first opening is there at once. Only later ones take a moment.
      if (!space.known) { space.known = true; space.x = way.x; space.y = way.y; space.z = way.z }
    },
    /** How much more of the echo of another space the right ear gets through its door, beside a sound as loud as what goes in. */
    pull(s: number) { const { to: { x, z }, through, early } = spaces[s]; return through ** 2 * early * (x * turn.cy - z * turn.sy) / (Math.hypot(x, z) || 1) },
    /** How much of a sound that goes on comes through the door of another space aside from its own direction on the map, or from behind it, beside a sound as loud as what goes in. */
    aside(s: number, dx: number, dz: number) {
      const { to: { x, z }, through, steady } = spaces[s], size = Math.hypot(x, z) * Math.hypot(dx, dz) || 1, along = x * dx + z * dz
      return through ** 2 * steady * (along > 0 ? Math.abs(x * dz - z * dx) / size : 1)
    },
    /** Sends what leaves a node back from the walls it meets, each later than the direct sound by its detour. `lean` is how much more of the direct sound the right ear gets, and `doors` what comes from there through doors. Walls on the other side never outweigh it, or a dull shot around a corner would seem to come from there. */
    bounce(from: AudioNode, bounces: Bounce[], direct: number, level: number, reach: number, ends: number, lean = 0, doors = 0) {
      let sum = lean + doors
      const nodes: AudioNode[] = []
      for (const b of bounces) {
        // A real shot is so loud that a cliff a hundred metres away still answers. What comes back late and alone gets that from here.
        const strength = level * b.gain * b.length * Math.min(1, reach / b.length) * Math.max(1, Math.min(3, b.length / 35))
        let best = walls[0], most = -2
        for (const w of walls) { const dot = w.x * b.x + w.y * b.y + w.z * b.z; if (dot > most) { most = dot; best = w } }
        const pull = strength ** 2 * (best.x * turn.cy - best.z * turn.sy) / (Math.hypot(best.x, best.z) || 1)
        if (lean && (sum + pull) * lean < .5 * lean * lean) continue
        sum += pull
        const late = Math.max(0, b.length - direct) / 343
        const delay = ctx.createDelay(late + .01), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
        delay.delayTime.value = late
        filter.Q.value = -3
        filter.frequency.value = Math.max(900, b.edge / (1 + b.length / 60))
        gain.gain.value = strength
        wake(best)
        best.until = Math.max(best.until, ends + .7)
        from.connect(delay).connect(filter).connect(gain).connect(best.pan)
        nodes.push(gain)
      }
      if (nodes.length) fading.push({ until: ends + .7, nodes })
    },
    turn(cy: number, sy: number, cp: number, sp: number) {
      const t = ctx.currentTime
      for (let i = fading.length - 1; i >= 0; i--) if (fading[i].until < t) { for (const node of fading[i].nodes) node.disconnect(); fading.splice(i, 1) }
      const still = cy === turn.cy && sy === turn.sy && cp === turn.cp && sp === turn.sp
      for (const parts of [walls, spaces]) for (const part of parts) if (part.awake && !part.users && part.until < t) { part.awake = false; for (const node of part.from) node.disconnect() }
      turn.cy = cy; turn.sy = sy; turn.cp = cp; turn.sp = sp
      if (!still) for (const w of walls) if (w.awake) aim(w.pan, w.x, w.y, w.z, glide(headphones))
      // Another opening takes a moment, the turn of the head does not.
      const k = 1 - Math.exp((turned - t) / .05)
      turned = t
      for (const s of spaces) {
        s.x += (s.to.x - s.x) * k; s.y += (s.to.y - s.y) * k; s.z += (s.to.z - s.z) * k
        if (s.awake && s.through) aim(s.pan, s.x, s.y, s.z, glide(headphones))
      }
    },
    /** Whether there is room for more reflections. */
    get free() { let busy = 0; for (const f of fading) busy += f.nodes.length; return busy < room },
    /** Takes a step back on a computer that cannot keep up, at last to no echo at all. */
    calm() { [most, room] = most > 1 ? [1, 12] : [0, 0] },
    listen(on: boolean) {
      headphones = on
      for (const { pan } of [...walls, ...spaces]) pan.panningModel = model()
    },
  }
}

/** Unit vector from one point to another, and how far it is. */
export function towards(from: Vec, to: Vec) {
  const x = to.x - from.x, y = to.y - from.y, z = to.z - from.z, length = Math.sqrt(x * x + y * y + z * z), m = length || 1
  return { x: x / m, y: y / m, z: z / m, length }
}
