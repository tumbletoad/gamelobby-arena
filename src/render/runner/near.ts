// What becomes of a body right before the eye. Two who touch would otherwise look into each other's suits, or at nothing but black.
// It first takes on the flat colour of its paint, as bright as what lies behind. Then that colour opens from the aim outwards, and a thin veil around the picture is left.
// While a shot of the Riveter or the Arc would meet one of those bodies, a small ring stays close around the aim and never on it. Where shots pass, the middle is clear.
// Only the picture of a body changes. It stays where it is, with its shadow and sound, because what one sees is what one hits.
import { behind, meetRunner, type Meeting } from '../../sim/shapes.ts'
import { Blocks, createTrace } from '../../sim/solids.ts'
import type { Space } from '../../sim/space.ts'
import { tools } from '../../sim/tuning.ts'
import { Tool, type Projectile, type Runner } from '../../sim/types.ts'
import { clamp, ease, smooth } from './pose.ts'
import type { RunnerInput, RunnerRig } from './rig.ts'

/** Metres from the eye to the axis of a body. From FREE on it looks as ever. At SHUT the flat colour covers all of it and the body goes, and at INSIDE only the thin veil is left. */
export const FREE = 0.44, SHUT = 0.32, INSIDE = 0.2
/** A friend and the dead shut and open this much further out, because shots pass them. */
export const EARLY = 0.05
/** Seconds in which somebody who dies becomes one of those. */
export const SOON = 0.1
/** A tool that has gone comes back this much further out, so it does not come and go in the hand of somebody who stands right at SHUT. */
export const AGAIN = 0.04
/** How strong the veil is at the edge of the picture: a rival, and somebody whom shots pass, which is a friend or the dead. A rival begins like a friend. */
export const RIVAL = 0.42, FRIEND = 0.22
/** Strength a second by which that changes. A rival who runs past is gone after four pictures, before the veil is as strong as that of one who stays. */
const GROWS = 1.7
/** Metres a second by which the distance changes for the dead, who fall out of the axis that they had. */
const CALM = 3
/** The top of the helmet over the eye. */
const CROWN = 0.2
/** With the eye further than this from the pelvis, no bone of somebody who lies comes within FREE of it. */
const LONG = 1.7

export interface Point { x: number; y: number; z: number }

/** Metres from an eye to the axis of a body, and FREE for all that are not right before it. `last` is the answer for the picture before, or null when there is none that counts. */
export function away(r: RunnerInput, rig: Pick<RunnerRig, 'at' | 'anatomy'>, eye: Point | null, dt: number, last: number | null): number {
  const far = eye ? Math.min(FREE, r.alive ? toAxis(r, eye) : toBones(r, rig, eye)) : FREE
  return r.alive || last === null ? far : last + clamp(far - last, -CALM * dt, CALM * dt)
}
/** How much of a body the flat colour covers, from 0 to 1. At 1 the body itself is not drawn. `early` is up to EARLY for somebody whom shots pass. */
export const covers = (far: number, early = 0) => 1 - smooth(SHUT + early, FREE, far)
/** How far that colour has opened, from 0 to 1. */
export const opens = (far: number, early = 0) => 1 - smooth(INSIDE + early, SHUT + early, far)
/** The strength at the edge of the picture after `dt` seconds. */
export const grows = (last: number, passes: boolean, dt: number) => last + clamp((passes ? FRIEND : RIVAL) - last, -GROWS * dt, GROWS * dt)

/** Whoever shoots and whoever stands there, as the picture shows them. */
export type Shooter = Pick<Runner, 'slot' | 'team' | 'alive' | 'x' | 'y' | 'z' | 'eye' | 'tool'>
export type Target = Pick<Runner, 'slot' | 'team' | 'alive' | 'x' | 'y' | 'z' | 'eye'> & { safeLeft?: number }
/** What flies or lies around, as the picture shows it. */
export type Loose = Pick<Projectile, 'kind' | 'age' | 'x' | 'y' | 'z'>
/** How thick a shot is for `World.line`, for the tools whose shot meets one runner in the moment in which it leaves. A Plumbline goes through everybody, and shards and slugs fly for a while. For those nobody says anything. */
const THICK: Partial<Record<number, number>> = { [Tool.riveter]: 0, [Tool.arc]: 0.06 }
/** How thick a hot rivet and a charge are for `World.shootable`. */
const LOOSE = 0.24
/** Metres along the aim that reach down to the boots of all who are this close. */
const BOOTS = 2.5
const wall = createTrace(), met: Meeting = { t: 2, head: false }
/**
 * Who of those right before the eye stops a shot that leaves now along the aim of the picture, or null. The shapes and the rules are those of the shot itself, asked about what
 * the picture shows. The host goes by what it knows, so this is no promise. `close` has the order of the slots. `view` is where the picture is seen from.
 */
export function stops<T extends Target>(by: Shooter, view: Point & { yaw: number; pitch: number }, close: readonly T[], { space, projectiles }: { space: Space; projectiles: readonly Loose[] }): T | null {
  const thick = THICK[by.tool], { yaw, pitch } = view
  if (!by.alive || thick === undefined) return null
  const flat = Math.cos(pitch) * BOOTS, dx = -Math.sin(yaw) * flat, dy = Math.sin(pitch) * BOOTS, dz = -Math.cos(yaw) * flat, { x, z } = by, y = by.y + by.eye
  let first: T | null = null, least = space.ray(wall, x, y, z, x + dx, y + dy, z + dz).t
  for (const r of close) {
    if (r.slot === by.slot || !r.alive || r.safeLeft || by.team !== -1 && by.team === r.team) continue
    if (!meetRunner(x, y, z, dx, dy, dz, r.x, r.y, r.z, r.eye, thick, met) || met.t >= least) continue
    // An eye inside a rival meets only one who stands before it.
    if (met.t === 0 && behind(x, z, dx, dz, r.x, r.z)) continue
    first = r; least = met.t
  }
  // A shot of the Riveter sets off what it meets before them, and goes no further. And whoever cannot see the spot where the shot ends is told nothing.
  if (!first || by.tool === Tool.riveter && projectiles.some(p => takes(p, x, y, z, dx, dy, dz, least))) return null
  return space.sees(view.x, view.y, view.z, x + dx * least, y + dy * least, z + dz * least) ? first : null
}
/** Whether a line meets a hot rivet or a charge before that part of it. */
function takes(p: Loose, x: number, y: number, z: number, dx: number, dy: number, dz: number, limit: number): boolean {
  if (p.kind !== 'charge' && (p.kind !== 'rivet' || p.age < tools.riveter.alt.fuse)) return false
  const ox = x - p.x, oy = y - p.y, oz = z - p.z, a = dx * dx + dy * dy + dz * dz, b = ox * dx + oy * dy + oz * dz, root = b * b - a * (ox * ox + oy * oy + oz * oz - LOOSE * LOOSE)
  return b < 0 && root >= 0 && Math.max(0, (-b - Math.sqrt(root)) / a) < limit
}

/** Where the picture is seen from, as the engine has it. */
interface Looking extends Point { yaw: number; pitch: number; fov: number; zoom: number }
/** The light of a place, as `Light` has it. */
interface Shine { readonly volume: { level(x: number, y: number, z: number): number }; readonly towardsSun: Point; readonly color: { value: { r: number; g: number; b: number } } }
/** Places in the picture, from -1 to 1. */
const LOOKS = [[0, 0], [0.6, 0.4], [-0.6, 0.4], [0.6, -0.4], [-0.6, -0.4], [0, 0.6], [0, -0.6]] as const
/** How far these looks go in metres, and how much of its light a wall or a floor gives back in the middle. */
const RANGE = 40, SURFACE = 0.3
/** How bright the place behind everybody is, from a few looks into the picture. Infinity as long as a place has no probes. */
export function brightness({ x, y, z, yaw, pitch, fov, zoom }: Looking, space: Space, { volume, towardsSun: to, color: { value: { r, g, b } } }: Shine): number {
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch), wide = Math.tan(fov / 2) / zoom, sun = (0.2126 * r + 0.7152 * g + 0.0722 * b) / Math.PI
  let sum = 0
  for (const [across, up] of LOOKS) {
    const u = across * wide, v = up * wide * 9 / 16, dx = (cy * u + sy * sp * v - sy * cp) * RANGE, dy = (cp * v + sp) * RANGE, dz = (cy * sp * v - sy * u - cy * cp) * RANGE
    const { t, nx, ny, nz } = space.ray(wall, x, y, z, x + dx, y + dy, z + dz, Blocks.sight)
    // The light is asked for a little before what was met. The open sky is as bright as the light that comes from everywhere.
    const px = x + dx * t + nx * 0.2, py = y + dy * t + ny * 0.2, pz = z + dz * t + nz * 0.2, level = volume.level(px, py, pz)
    if (t === 1) { sum += level; continue }
    const facing = nx * to.x + ny * to.y + nz * to.z
    sum += SURFACE * (level + (facing > 0 && space.sees(px, py, pz, px + to.x * RANGE, py + to.y * RANGE, pz + to.z * RANGE) ? sun * facing : 0))
  }
  return sum / LOOKS.length
}
/** The least and the most light on the flat colour, and that of a place without probes. It never goes out, and does not dazzle in the sun. */
const DIM = 0.04, BRIGHT = 0.5, HALL = 0.17
/** The light on the flat colour. The first picture has that of the place at once. After it the light goes along slowly, because a look can jump from a wall to the sky. `last` is that of the picture before, or 0. */
export function shines(level: number, dt = 0, last = 0): number {
  const light = level < Infinity ? clamp(level, DIM, BRIGHT) : HALL
  return last ? last + (light - last) * ease(dt, 0.2) : light
}

/** Metres to the axis of somebody who lives, from the soles to the top of the helmet. The hits count from the same one. */
function toAxis(r: RunnerInput, eye: Point): number {
  const up = eye.y - r.y
  return Math.hypot(eye.x - r.x, eye.z - r.z, up - clamp(up, 0, r.eye + CROWN))
}

/** Metres to the nearest line from the pelvis to the head or to a foot. */
function toBones(r: RunnerInput, { at, anatomy }: Pick<RunnerRig, 'at' | 'anatomy'>, eye: Point): number {
  const s = Math.sin(r.yaw), c = Math.cos(r.yaw), dx = eye.x - r.x, dz = eye.z - r.z, a = anatomy.pelvis * 3
  const vx = dx * c - dz * s - at[a]!, vy = eye.y - r.y - at[a + 1]!, vz = dx * s + dz * c - at[a + 2]!
  let least = Infinity
  // Most of the dead lie too far away to ask for each bone.
  if (Math.hypot(vx, vy, vz) > LONG) return least
  for (const bone of [anatomy.head, ...anatomy.foot]) {
    const b = bone * 3, ux = at[b]! - at[a]!, uy = at[b + 1]! - at[a + 1]!, uz = at[b + 2]! - at[a + 2]!
    const part = clamp((ux * vx + uy * vy + uz * vz) / (ux * ux + uy * uy + uz * uz || 1), 0, 1)
    least = Math.min(least, Math.hypot(vx - ux * part, vy - uy * part, vz - uz * part))
  }
  return least
}
