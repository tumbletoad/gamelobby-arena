// The surface of the two chambers as a small wave tank on the processor. Runners, blasts and pouring water push it,
// walls throw the waves back, and foam gathers where it is stirred. The result is one texture for the shader of the water.

/**
 * Metres per cell, and the part of a half that is covered. Tide's half counts along the axes of the world, `u` along x and `s` along z.
 * Ember's half is the same after half a turn.
 */
export const CELL = 0.2
export const field = { u: 4, s: -8, width: 160, depth: 80 }
const { width: W, depth: D } = field
/** The slot under the hall and the chamber. */
const areas = [{ u: [4.5, 19], s: [1.5, 6.5] }, { u: [19, 35], s: [-8, 8] }]
const SPEED = 2.3, STEP = 1 / 60
const PULL = (SPEED * STEP / CELL) ** 2

export class Ripples {
  /** Slope along u and s, and foam. One half above the other, Ember first. */
  readonly pixels = Uint8Array.from({ length: W * D * 2 * 4 }, (_, i) => i % 4 < 2 ? 128 : 0)
  private readonly sides = [new Tank(), new Tank()]
  private rest = 0

  /** Pushes the surface at a place in the world. `foam` is 0 to 1. */
  push(x: number, z: number, radius: number, down: number, foam: number): void {
    const side = x < 0 ? 0 : 1, sign = side ? 1 : -1
    this.sides[side].push(x * sign, z * sign, radius, down, foam)
  }
  /** Tells whether there is a new picture. `stir` is called once per step. */
  run(dt: number, stir: () => void): boolean {
    this.rest = Math.min(this.rest + dt, STEP * 3)
    let ran = false
    for (; this.rest >= STEP; this.rest -= STEP) {
      stir()
      for (const side of this.sides) side.step()
      ran = true
    }
    let changed = false
    if (ran) this.sides.forEach((side, i) => { changed = side.write(this.pixels, i * W * D * 4) || changed })
    return changed
  }
}

/** The wet areas as whole cells: first and last column, first and last row. */
const rooms = areas.map(({ u, s }) => {
  const [i0, i1, j0, j1] = [u[0] - field.u, u[1] - field.u, s[0] - field.s, s[1] - field.s].map(v => Math.round(v / CELL))
  return { i0: Math.max(1, i0), i1: Math.min(W - 1, i1), j0: Math.max(1, j0), j1: Math.min(D - 1, j1) }
})

class Tank {
  private readonly height = new Float32Array(W * D)
  private readonly speed = new Float32Array(W * D)
  private readonly foam = new Float32Array(W * D)
  /** Pairs of a dry cell and the wet one beside it. A dry cell copies its neighbour, so walls throw waves back. */
  private readonly walls: Int32Array
  /** Steps until a tank that nobody touches is flat. */
  private awake = 0
  private written = false

  constructor() {
    const wet = (i: number, j: number) => rooms.some(r => i >= r.i0 && i < r.i1 && j >= r.j0 && j < r.j1), walls: number[] = []
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
      if (wet(i, j)) continue
      const beside = [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].find(([a, b]) => wet(a, b))
      if (beside) walls.push(j * W + i, beside[1] * W + beside[0])
    }
    this.walls = Int32Array.from(walls)
  }

  push(u: number, s: number, radius: number, down: number, foam: number): void {
    const ci = (u - field.u) / CELL - 0.5, cj = (s - field.s) / CELL - 0.5, r = radius / CELL, reach = Math.ceil(r * 2)
    this.awake = 900
    for (let j = Math.max(0, Math.round(cj) - reach); j <= Math.min(D - 1, Math.round(cj) + reach); j++) {
      for (let i = Math.max(0, Math.round(ci) - reach); i <= Math.min(W - 1, Math.round(ci) + reach); i++) {
        const far = ((i - ci) ** 2 + (j - cj) ** 2) / (r * r), part = Math.exp(-far)
        if (part < 0.02) continue
        const at = j * W + i
        this.speed[at] -= down * part
        this.foam[at] = Math.min(1, this.foam[at] + foam * part)
      }
    }
  }

  step(): void {
    if (this.awake === 0) return
    this.awake--
    const { height, speed, foam, walls } = this
    for (let n = 0; n < walls.length; n += 2) { height[walls[n]] = height[walls[n + 1]]; foam[walls[n]] = foam[walls[n + 1]] }
    for (const { i0, i1, j0, j1 } of rooms) for (let j = j0; j < j1; j++) for (let at = j * W + i0, end = j * W + i1; at < end; at++) {
      speed[at] = (speed[at] + (height[at - 1] + height[at + 1] + height[at - W] + height[at + W] - 4 * height[at]) * PULL) * 0.988
      // Foam spreads a little while it falls apart.
      foam[at] = (foam[at] + ((foam[at - 1] + foam[at + 1] + foam[at - W] + foam[at + W]) * 0.25 - foam[at]) * 0.03) * 0.9925
    }
    for (const { i0, i1, j0, j1 } of rooms) for (let j = j0; j < j1; j++) for (let at = j * W + i0, end = j * W + i1; at < end; at++) height[at] = (height[at] + speed[at]) * 0.998
  }

  write(to: Uint8Array, start: number): boolean {
    if (this.awake === 0 && this.written) return false
    this.written = this.awake === 0
    const { height, foam } = this
    if (this.written) { height.fill(0); this.speed.fill(0); foam.fill(0) }
    for (const { i0, i1, j0, j1 } of rooms) for (let j = j0; j < j1; j++) for (let at = j * W + i0, end = j * W + i1; at < end; at++) {
      const p = start + at * 4
      to[p] = byte(128 + (height[at + 1] - height[at - 1]) * SLOPE)
      to[p + 1] = byte(128 + (height[at + W] - height[at - W]) * SLOPE)
      to[p + 2] = byte(foam[at] * 255)
    }
    return true
  }
}
/** A slope of 1 fills the byte. */
const SLOPE = 127 / (2 * CELL)
const byte = (value: number) => value < 0 ? 0 : value > 255 ? 255 : value

/** Pipes through which `pump` fills the chamber of the side that does not hold it. `way` is their direction along s. */
export const mouths = [
  { pump: 0, u: 11.6, s: 1.5, way: 1 },
  { pump: 1, u: 20.9, s: 8, way: -1 },
  { pump: 2, u: 24.3, s: 8, way: -1 },
] as const
export const mouthHeight = -1.35
/** What each of them pours on while the chamber is dry: twice the floor, and the ramp of the slot. */
export const mouthFloor = [-4.1, -4.1, -3.88]
