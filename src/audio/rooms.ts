import type { Level, MapSim } from '../map/contract.ts'
import type { Vec } from '../sim/math.ts'
import { Space } from '../sim/space.ts'
import type { Shape } from './shape.ts'

/** Metres per second. */
export const speed = 343
/** Middle of the four bands in which a space is heard, in Hz. */
export const bands = [250, 1000, 4000, 9000]
/** Limits of the time slots of an echo, in seconds. Short ones first, because there the ear is finest. */
export const slots = 40
export const edgeOf = Array.from({ length: slots + 1 }, (_, k) => .04 * (1.13 ** k - 1))

/** Each space costs an echo of its own, so a level has no more of them. */
export const limit = 12

/** What tools/sound/rooms.ts heard in a level. */
export interface Rooms {
  /** Of the shape it was heard in, and of everything else that decided the result. */
  print: string
  recipe: string
  /** Places in the air: x, y, z and the number of their space. */
  probes: [number, number, number, number][]
  /** For each place the later ones that it hears straight and nearby. */
  links: number[][]
  /** `free`: metres from wall to wall on average. `echo`: per band and slot the energy per second in dB, where 0 is the direct sound at one metre. */
  spaces: { free: number; echo: number[][] }[]
}

export function fingerprint(value: unknown) {
  // The last digits of a sine differ from one browser to the next.
  const text = JSON.stringify(value, (_, v) => typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)
  let a = 2166136261, b = 5381
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) + c | 0 }
  return (a >>> 0).toString(16) + (b >>> 0).toString(16)
}
/** The machine as it stands when a match begins. */
export function start(map: MapSim, { machine } = new Space(map.level)) {
  map.rules({ settings: {}, slots: 8, level: map.level, random: () => .5 }).machine(0, machine)
  return machine
}
/** Changes when a wall moves or gets another surface, and when a match begins in other places or with the machine elsewhere. */
export function printOf(map: MapSim) {
  const part = (list: Level['solids']) => list.map(s => [s.planes, s.min, s.max, s.blocks, s.surface])
  const { level } = map
  return fingerprint([part(level.solids), level.movers.map(m => part(m.solids)), level.min, level.max, level.spawns.map(s => s.at), level.free?.map(s => s.at), start(map).poses])
}

/** Throws when the file is broken or belongs to another map. An echo from the wrong walls is worse than none. */
export function check(rooms: Rooms, map: MapSim) {
  const { probes, links, spaces } = rooms, whole = (v: unknown, below: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < below
  if (rooms.print !== printOf(map)) throw Error('The map changed since it was heard')
  if (!spaces.length || spaces.length > limit || !probes.length || links.length !== probes.length ||
      !spaces.every(s => s.free > 0 && s.free < 1e3 && s.echo.length === bands.length && s.echo.every(row => row.length === slots && row.every(v => Number.isFinite(v) && v < 40))) ||
      !probes.every(p => p.length === 4 && p.every(Number.isFinite) && whole(p[3], spaces.length)) ||
      !links.every(list => list.every(b => whole(b, probes.length)))) throw Error('Broken rooms.json')
}

/**
 * How far an opening turns a sound aside, in radians. Zero is straight ahead and positive is to the right.
 * `a` is where the sound truly is, `c` the way from there to the opening, and the result stays `least` away from the middle it turns to.
 * So everybody is heard on their own side. Towards the middle the pull fades evenly, and no turn of the head moves a sound more than three times as far.
 */
export function aside(a: number, c: number, least: number) {
  const way = Math.sign(c), far = Math.abs(c), ahead = way * a > 0 ? Math.PI - way * a : -way * a
  // An opening right behind the sound could turn it either way, and turns it nowhere.
  return way * Math.max(0, Math.min(far, 2 * (Math.PI - far), 2 * (Math.PI - ahead), ahead - least))
}

/** How sound comes around the corners: metres, the turns it takes in radians, and a unit vector from the ear to where it comes in. */
export interface Way { length: number; bend: number; x: number; y: number; z: number }

interface Link { a: number; b: number; far: number; /** Something moved into it. */ shut: boolean }

/** Finds the ways between the ear and everything else. All of them start at the ear, so one search serves every sound until it moves on. Every sound asks in every picture, so nothing here leaves garbage behind. */
export class Ways {
  private readonly shape: Shape
  private readonly probes: readonly (Vec & { space: number })[]
  private readonly links: Link[][]
  private readonly every: Link[] = []
  private next = 0
  private readonly far: Float64Array
  private readonly from: Int32Array
  private readonly open: Int32Array
  private readonly ear = { x: 0, y: 0, z: 0 }
  private at = -1
  /** What `near` found last: places and their distances. */
  private readonly found = new Int32Array(15)
  private readonly away = new Float64Array(15)
  /** Share of each space at the ear. Sums up to one and moves smoothly through a door. */
  readonly here: Float64Array

  constructor(rooms: Rooms, shape: Shape) {
    this.shape = shape
    this.probes = rooms.probes.map(([x, y, z, space]) => ({ x, y, z, space }))
    this.links = rooms.probes.map(() => [])
    rooms.links.forEach((list, a) => {
      for (const b of list) {
        const p = this.probes[a], q = this.probes[b], far = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)
        const link = { a, b, far, shut: false }
        this.links[a].push(link)
        this.links[b].push(link)
        this.every.push(link)
      }
    })
    this.far = new Float64Array(rooms.probes.length).fill(Infinity)
    this.from = new Int32Array(rooms.probes.length).fill(-1)
    this.open = new Int32Array(rooms.probes.length)
    this.here = new Float64Array(rooms.spaces.length)
  }

  /** Looks for the nearest places that hear a point, best first, and returns how many it found. With `blind` the nearest ones count, for a point that is only roughly known and may lie in a wall. */
  private near(p: Vec, most: number, blind = false) {
    const { found, away, probes } = this, tries = blind ? most : most * 3
    let n = 0
    for (let i = 0; i < probes.length; i++) {
      const q = probes[i], dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, d = dx * dx + dy * dy + dz * dz
      if (d >= 81 || (n === tries && d >= away[n - 1])) continue
      let k = n < tries ? n++ : n - 1
      for (; k > 0 && away[k - 1] > d; k--) { away[k] = away[k - 1]; found[k] = found[k - 1] }
      away[k] = d; found[k] = i
    }
    if (blind) return n
    let kept = 0
    for (let k = 0; k < n && kept < most; k++) {
      const q = probes[found[k]]
      if (this.shape.open(p.x, p.y, p.z, q.x, q.y, q.z)) { found[kept] = found[k]; away[kept++] = away[k] }
    }
    return kept
  }

  /** The space of a point, or -1 where nobody gets. */
  space(p: Vec, blind = false) {
    return this.near(p, 1, blind) ? this.probes[this.found[0]].space : -1
  }

  /** Parts of the machine move slowly through the links, so in every picture a few of these get another look. Returns whether the ways have to be found again. */
  watch() {
    if (this.shape.moves && this.every.length) for (let k = 0; k < 12; k++) {
      const link = this.every[this.next = (this.next + 1) % this.every.length], shut = !this.linked(this.probes[link.a], this.probes[link.b])
      if (shut !== link.shut) { link.shut = shut; this.at = -1 }
    }
    return this.at < 0
  }

  listen(ear: Vec) {
    this.ear.x = ear.x; this.ear.y = ear.y; this.ear.z = ear.z
    const { far, from, links, open, found, here } = this, n = this.near(ear, 5)
    // Nobody is here. The last place still tells more than none.
    if (!n) return
    here.fill(0)
    let sum = 0, same = false
    for (let k = 0; k < n; k++) { const w = 1 / (this.away[k] + .6); here[this.probes[found[k]].space] += w; sum += w; same ||= found[k] === this.at }
    for (let s = 0; s < here.length; s++) here[s] /= sum
    if (same) return
    far.fill(Infinity); from.fill(-1)
    far[open[0] = this.at = found[0]] = 0
    for (let count = 1; count > 0;) {
      let best = 0
      for (let k = 1; k < count; k++) if (far[open[k]] < far[open[best]]) best = k
      const next = open[best]
      open[best] = open[--count]
      for (let k = 0; k < links[next].length; k++) {
        const link = links[next][k], to = link.a === next ? link.b : link.a, way = far[next] + link.far
        if (link.shut || way >= far[to]) continue
        if (far[to] === Infinity) open[count++] = to
        far[to] = way; from[to] = next
      }
    }
  }

  /** The place of a space that is nearest to the ear on foot, so to speak. */
  entry(space: number): Vec | undefined {
    let best = -1
    for (let i = 0; i < this.probes.length; i++) if (this.probes[i].space === space && this.far[i] < (best < 0 ? Infinity : this.far[best])) best = i
    return this.probes[best]
  }

  private clear(a: Vec, b: Vec) { return this.shape.open(a.x, a.y, a.z, b.x, b.y, b.z) }
  /** Between two places. A ray that grazes an edge may pass in one direction only, and a link that `watch` opens and a way closes would blink for ever. */
  private linked(a: Vec, b: Vec) { return this.clear(a, b) || this.clear(b, a) }

  /** The shortest way around the walls to a point that the ear does not hear straight. `blind` is a point that is only roughly known: then only a way that fits what is known counts, because a wrong side is worse than a dull sound through the wall. */
  way(to: Vec, blind = false): Way | undefined {
    if (!blind) return this.near(to, 1) ? this.tight([to, ...this.chain(this.found[0])], 0) : undefined
    const x = to.x - this.ear.x, y = to.y - this.ear.y, z = to.z - this.ear.z, d = Math.hypot(x, y, z), reach = Math.max(3, Math.min(5, d / 2))
    const ends = [...this.found.subarray(0, this.near(to, 6, true))].filter((_, k) => this.away[k] <= reach * reach)
    let way: Way | undefined
    for (const end of ends) {
      const next = this.tight(this.chain(end), .8)
      // Nobody hears around a corner what would be nearer straight on.
      if (!next || next.length < d) { if (way) continue; return }
      way ??= next
      // Somewhere around here is all that is known. A way that turns aside counts only if it is the same one for the whole neighbourhood.
      if ((way.x * x + way.y * y + way.z * z) / d > .5) break
      if (way.x * next.x + way.y * next.y + way.z * next.z < .5) return
    }
    return way
  }

  /** The places from one of them back to the ear. */
  private chain(end: number) {
    const list: Vec[] = []
    if (this.far[end] < Infinity) for (let i = end; i >= 0; i = this.from[i]) list.push(this.probes[i])
    return list
  }

  /** Closes the link between two places, and the next search takes another one. */
  private close(a: Vec, b: Vec) {
    const i = this.probes.indexOf(a as never), link = this.links[i]?.find(l => this.probes[l.a === i ? l.b : l.a] === b)
    if (link) link.shut = true
    this.at = -1
  }

  /** Pulls the string tight from the ear on: every corner is the last point of the chain in view of the one before. Nothing when something has moved into it. */
  private tight(chain: Vec[], bend: number): Way | undefined {
    let p: Vec = this.ear, k = chain.length - 1, length = 0, lx = 0, ly = 0, lz = 0
    if (k < 0) return
    if (!this.clear(p, chain[k])) { this.at = -1; return }
    const out: Way = { length: 0, bend: 0, x: 0, y: 0, z: 0 }
    for (let corner = 0; corner < 7; corner++) {
      let last = k
      while (last > 0 && this.clear(p, chain[last - 1])) last--
      let q = chain[last]
      if (last > 0) {
        let lo = 0, hi = 1
        const a = chain[last], b = chain[last - 1]
        for (let i = 0; i < 4; i++) {
          const m = (lo + hi) / 2, c = { x: a.x + (b.x - a.x) * m, y: a.y + (b.y - a.y) * m, z: a.z + (b.z - a.z) * m }
          if (this.clear(p, c)) { lo = m; q = c } else hi = m
        }
      }
      const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (d > .01) {
        if (!length) { out.x = dx / d; out.y = dy / d; out.z = dz / d }
        else bend += Math.acos(Math.max(-1, Math.min(1, (dx * lx + dy * ly + dz * lz) / d)))
        lx = dx / d; ly = dy / d; lz = dz / d
        length += d
      }
      if (last === 0) { out.length = length; out.bend = bend; return out }
      p = q
      k = last - 1
      // The point between two places may not see the next one from the edge. Then the place itself does, unless something moved in between.
      if (!this.clear(p, chain[k])) {
        p = chain[last]
        if (!this.linked(p, chain[k])) { this.close(p, chain[k]); return }
      }
    }
    // Around more corners than anybody can tell apart.
    for (; k > 0; k--) {
      if (!this.linked(chain[k], chain[k - 1])) { this.close(chain[k], chain[k - 1]); return }
      length += Math.hypot(chain[k].x - chain[k - 1].x, chain[k].y - chain[k - 1].y, chain[k].z - chain[k - 1].z)
    }
    out.length = length; out.bend = bend + 1.5
    return out
  }
}
