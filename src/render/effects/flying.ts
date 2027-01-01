// Everything on its way: chips of the Breaker, the puck, the slug, hot rivets and thrown charges. The body, its light and its trail.
import { CylinderGeometry, LatheGeometry, Mesh, Vector2, Vector3, type BufferGeometry } from 'three/webgpu'
import type { Frame } from '../../net/client.ts'
import { Blocks, createTrace } from '../../sim/solids.ts'
import { tools } from '../../sim/tuning.ts'
import type { GameEvent, ProjectileKind } from '../../sim/types.ts'
import type { LitMaterial } from '../material/lit.ts'
import { edgeOf } from './shots.ts'
import type { Kit } from './kit.ts'
import { air, heat, light, random } from './looks.ts'
import type { RibbonLook } from './ribbons.ts'
import { sheet } from './sheet.ts'
import type { SpriteLook } from './sprites.ts'
import { spark, strike } from './strike.ts'
import { Tracks, type Track } from './tracks.ts'

const chipTrail: RibbonLook = { kind: 'heat', life: 0.06, width: [0.015, 0.003], core: heat.straw, edge: heat.copper, share: 0.45, fade: 1.3 }
const puckTrail: RibbonLook = { kind: 'heat', life: 0.2, width: [0.1, 0.03], core: heat.copper, edge: light('#d08a62', 1), share: 0.3, fade: 1.6 }
const slugFog: RibbonLook = { kind: 'fog', life: 0.42, width: [0.045, 0.17], core: [0, 0, 0], edge: air.plain, share: 0, cover: 0.42 }
const slugCore: RibbonLook = { kind: 'heat', life: 0.24, width: [0.034, 0.012], core: heat.straw, edge: [0, 0, 0], share: 0.35, fade: 2 }
const rivetTrail: RibbonLook = { kind: 'heat', life: 0.16, width: [0.03, 0.006], core: heat.straw, edge: heat.copper, share: 0.4, fade: 1.6 }
const chargeTrail: RibbonLook = { kind: 'heat', life: 0.26, width: [0.03, 0.008], core: [0, 0, 0], edge: [0, 0, 0], share: 0.2, fade: 1.5 }
const trails: Record<ProjectileKind, RibbonLook> = { fragment: chipTrail, puck: puckTrail, slug: slugCore, rivet: rivetTrail, charge: chargeTrail }

// Lights that ride on something are added for one picture at a time, and stand still within it. They must not live longer.
const ember: SpriteLook = { cells: sheet.glow, round: 0.05, life: [0.001, 0.001], size: [0.075, 0.075], vary: 0, from: heat.straw, fade: 0, soft: 0.04 }
/** Gas that burns behind the slug. Every picture shows another flame. */
const tail: readonly SpriteLook[] = sheet.flames.map(cells => ({ cells, life: [0.001, 0.001], size: [0.075, 0.075], vary: 0.25, from: [0.03, 0.026, 0.022], heat: 0.95, cool: 1, cover: 0.4, root: 0.05, fade: 0, soft: 0.05 }))
const lamp: SpriteLook = { cells: sheet.glow, round: 0.6, life: [0.001, 0.001], size: [0.2, 0.2], vary: 0, from: [1, 1, 1], fade: 0, soft: 0.05 }

type Body = Exclude<ProjectileKind, 'fragment'>
interface Model { mesh: Mesh; light: Mesh; free: boolean }

export class Flying {
  readonly tracks: Tracks
  private readonly kit: Kit
  private readonly bodies: Record<Body, Model[]>
  private readonly held = new Map<Track, Model>()
  private readonly trace = createTrace()
  private readonly at = new Vector3()
  private readonly spot = new Vector3()

  constructor(kit: Kit) {
    this.kit = kit
    const { materials, scene } = kit.engine
    const steel = materials.lit({ color: '#4a4e50', roughness: 0.34, metalness: 0.9, name: 'Shot steel' })
    const dark = materials.lit({ color: '#26292b', roughness: 0.55, metalness: 0.4, name: 'Shot dark' })
    const glowing = (color: string, power: number): LitMaterial => {
      const material = materials.lit({ color: '#201c1a', roughness: 0.6, name: 'Shot glow' })
      material.emissive.set(color); material.emissiveIntensity = power
      return material
    }
    const hot = glowing('#ffc890', 5), base = glowing('#ff8a3c', 1.6)
    const model = (shape: BufferGeometry, material: LitMaterial, part: BufferGeometry, lit: LitMaterial): Model => {
      const mesh = new Mesh(shape, material), inner = new Mesh(part, lit)
      mesh.castShadow = true
      mesh.add(inner)
      mesh.visible = false
      mesh.name = 'Shot'
      scene.add(mesh)
      return { mesh, light: inner, free: true }
    }
    const make = (count: number, build: () => Model) => Array.from({ length: count }, build)
    const slug = turned([[0, -0.17], [0.05, -0.17], [0.056, -0.14], [0.048, -0.12], [0.048, -0.05], [0.058, -0.03], [0.058, 0.05], [0.046, 0.1], [0.02, 0.135], [0, 0.14]])
    const slugBack = new CylinderGeometry(0.044, 0.044, 0.012, 16).translate(0, -0.172, 0)
    const puck = turned([[0, -0.042], [0.09, -0.042], [0.105, -0.03], [0.126, -0.03], [0.126, 0.03], [0.105, 0.03], [0.09, 0.042], [0, 0.042]])
    const puckRim = new CylinderGeometry(0.129, 0.129, 0.022, 28, 1, true)
    const rivet = turned([[0, -0.05], [0.018, -0.05], [0.018, 0.016], [0.034, 0.02], [0.034, 0.034], [0.02, 0.046], [0, 0.05]])
    const charge = turned([[0, -0.1], [0.05, -0.1], [0.066, -0.088], [0.066, -0.05], [0.058, -0.042], [0.058, -0.02], [0.07, -0.014], [0.07, 0.014], [0.058, 0.02], [0.058, 0.042], [0.066, 0.05], [0.066, 0.088], [0.05, 0.1], [0.022, 0.1], [0.022, 0.122], [0, 0.122]])
    const chargeRing = new CylinderGeometry(0.0715, 0.0715, 0.02, 20, 1, true)
    this.bodies = {
      slug: make(8, () => model(slug, steel, slugBack, base)),
      puck: make(6, () => model(puck, dark, puckRim, hot)),
      rivet: make(12, () => { const m = model(rivet, steel, rivet, glowing('#ffc890', 9)); m.light.scale.setScalar(1.04); return m }),
      charge: make(10, () => model(charge, dark, chargeRing, glowing('#ffffff', 6))),
    }
    this.tracks = new Tracks({
      begin: track => this.begin(track),
      corner: (track, x, y, z, time, nx, ny, nz) => this.corner(track, x, y, z, time, nx, ny, nz),
      move: track => this.move(track),
      end: track => this.end(track),
    }, (slot, out) => { kit.options.muzzle(slot, this.at); out.x = this.at.x; out.y = this.at.y; out.z = this.at.z })
  }

  update(frame: Frame): void { this.tracks.follow(frame.projectiles, frame.time) }

  /** A bounce of a puck or a charge, as the authority saw it. */
  bounce(e: Extract<GameEvent, { type: 'impact' | 'bounce' }>): void {
    if (e.kind === 'fragment') return
    const heavy = e.kind === 'puck' ? 3 : e.kind === 'charge' ? 0.5 : 1.2
    strike(this.kit, e.surface, e.x - e.nx * 0.1, e.y - e.ny * 0.1, e.z - e.nz * 0.1, e.nx, e.ny, e.nz, -e.nx, -e.ny, -e.nz, heavy, e.kind !== 'charge')
    if (e.kind === 'puck') {
      this.kit.rings.add('air', e.x - e.nx * 0.08, e.y - e.ny * 0.08, e.z - e.nz * 0.08, e.nx, e.ny, e.nz, 0.12, 0.5, 0.18, 0.03, air.bright)
      this.kit.flash(e.x, e.y, e.z, '#ffd2a0', 1.6, 5, 0.08)
    }
  }

  private begin(track: Track): void {
    if (track.kind !== 'fragment') {
      const model = this.bodies[track.kind].find(m => m.free)
      if (model) { model.free = false; model.mesh.visible = true; this.held.set(track, model) }
    }
    if (track.stuck === -1) this.open(track)
  }

  private edge(track: Track) {
    const wear = this.kit.wears[track.owner]
    return wear && (track.kind === 'slug' || track.kind === 'charge') ? edgeOf(wear, track.kind === 'charge' ? 1.6 : 3) : undefined
  }

  private open(track: Track): void {
    track.piece = this.kit.ribbons.add(trails[track.kind], track.sx, track.sy, track.sz, track.st, track.x, track.y, track.z, track.time, track.along, this.edge(track), 0.3)
  }

  private close(track: Track, x: number, y: number, z: number, time: number): void {
    const { ribbons } = this.kit
    ribbons.move(track.piece, track.sx, track.sy, track.sz, track.st, x, y, z, time, track.along)
    if (track.kind === 'slug') ribbons.add(slugFog, track.sx, track.sy, track.sz, track.st, x, y, z, time, track.along, undefined, 0.3)
    track.along += Math.hypot(x - track.sx, y - track.sy, z - track.sz)
    track.sx = x; track.sy = y; track.sz = z; track.st = time
  }

  private corner(track: Track, x: number, y: number, z: number, time: number, nx: number, ny: number, nz: number): void {
    if (track.piece >= 0) { this.close(track, x, y, z, time); this.open(track) }
    if (track.kind === 'fragment') this.chip(track, x, y, z, nx, ny, nz)
  }

  /** A chip of the Breaker meets a wall. */
  private chip(track: Track, x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    const { kit, trace } = this
    kit.space.ray(trace, x + nx * 0.1, y + ny * 0.1, z + nz * 0.1, x - nx * 0.2, y - ny * 0.2, z - nz * 0.2, Blocks.shots)
    const surface = trace.t < 1 ? trace.solid?.surface ?? null : null
    const s = Math.hypot(track.vx, track.vy, track.vz) || 1
    strike(kit, surface, x - nx * 0.04, y - ny * 0.04, z - nz * 0.04, nx, ny, nz, track.vx / s, track.vy / s, track.vz / s, 0.6)
  }

  private move(track: Track): void {
    const { kit } = this, now = track.time
    if (track.piece >= 0) {
      if (track.stuck !== -1) { this.close(track, track.x, track.y, track.z, now); track.piece = -1 }
      else {
        const length = Math.hypot(track.x - track.sx, track.y - track.sy, track.z - track.sz)
        const bent = track.far < 8 || track.kind === 'charge' || track.kind === 'puck'
        kit.ribbons.move(track.piece, track.sx, track.sy, track.sz, track.st, track.x, track.y, track.z, now, track.along)
        if (length > (bent ? 0.45 : track.kind === 'slug' ? 1.2 : 1e3)) { this.close(track, track.x, track.y, track.z, now); this.open(track) }
      }
    }
    const model = this.held.get(track)
    // A rivet on the own body would sit on the eye.
    const mine = track.stuck === kit.options.self && track.stuck >= 0
    if (model) model.mesh.visible = !mine
    if (mine) return
    const age = now - track.born
    if (track.kind === 'fragment') { kit.sprites.add(ember, track.x, track.y, track.z, 0, 0, 0, 0.42); return }
    if (!model) return
    const { mesh, light: lit } = model, speed = Math.hypot(track.vx, track.vy, track.vz)
    mesh.position.set(track.x, track.y, track.z)
    this.spot.set(track.vx, track.vy, track.vz)
    if (track.kind === 'slug' || (track.kind === 'rivet' && track.stuck === -1)) {
      if (speed > 0.1) mesh.quaternion.setFromUnitVectors(up, this.spot.divideScalar(speed))
      if (track.kind === 'slug') {
        const { x, y, z } = this.spot, back = -(6 + random() * 5)
        mesh.rotateY(age * 22)
        kit.sprites.add(ember, track.x - x * 0.18, track.y - y * 0.18, track.z - z * 0.18, 0, 0, 0, 0.6)
        kit.sprites.add(tail[Math.floor(random() * 3)]!, track.x - x * 0.16, track.y - y * 0.16, track.z - z * 0.16, x * back, y * back, z * back)
      }
      else kit.sprites.add(ember, track.x, track.y, track.z, 0, 0, 0, 0.85)
    } else if (track.kind === 'puck') {
      mesh.rotation.set(age * 7, age * 31, 0)
      kit.sprites.add(ember, track.x, track.y, track.z, 0, 0, 0, 1.6, dim)
    } else if (track.kind === 'charge') {
      mesh.rotation.set(age * 9, 0, age * 5.3)
      const left = Math.max(0, tools.charge.life / 120 - track.age / 120)
      // The lamp blinks faster and faster, from two to nine times a second. It is far too small to count as a flash.
      const beat = 0.5 * Math.sin(2 * Math.PI * (2 * age + 2.6 * age * age)) + 0.5, on = beat > 0.45 || left < 0.12 ? 1 : 0.07
      const wear = kit.wears[track.owner] ?? air.bright
      const material = lit.material as LitMaterial
      material.emissive.setRGB(wear[0], wear[1], wear[2]); material.emissiveIntensity = 14 * on
      if (on === 1) kit.sprites.add(lamp, track.x, track.y, track.z, 0, 0, 0, 1 + 0.5 * age, edgeOf(wear, 2.2))
    } else {
      // A rivet that sticks. It beats slowly like something under pressure and cools towards the end, when nothing will happen any more.
      const left = Math.max(0, 1 - track.age / tools.riveter.alt.life), warm = Math.min(1, left * 3)
      const beat = Math.exp(-((age * 2.2) % 1) * 4)
      ;(lit.material as LitMaterial).emissiveIntensity = (3 + 9 * beat) * warm
      kit.sprites.add(ember, track.x, track.y, track.z, 0, 0, 0, (1.1 + beat * 0.9) * (0.4 + 0.6 * warm), warm > 0.99 ? undefined : dim)
      if ((age * 2.2) % 1 < this.frameBeat(track)) kit.rings.add('air', track.x, track.y, track.z, kit.eye.x - track.x, kit.eye.y - track.y, kit.eye.z - track.z, 0.05, 0.2, 0.3, 0.012, edgeOf(kit.wears[track.owner] ?? air.bright, 2.5 * warm))
    }
  }

  dispose(): void {
    for (const models of Object.values(this.bodies)) for (const { mesh, light } of models) {
      mesh.removeFromParent()
      for (const part of [mesh, light]) { part.geometry.dispose(); (part.material as LitMaterial).dispose() }
    }
  }

  private last = 0
  /** Part of a beat that passed since the previous picture. */
  private frameBeat(track: Track): number { const part = Math.min(0.2, (track.time - this.last) * 2.2); return part }
  settle(time: number): void { this.last = time }

  private end(track: Track): void {
    const model = this.held.get(track)
    if (model) { model.free = true; model.mesh.visible = false; this.held.delete(track) }
    if (track.kind !== 'fragment') return
    // Chips end without an event. A wall within the next moment is the reason, or a body, or their time is over.
    const { kit, trace } = this, reach = 0.03
    kit.space.ray(trace, track.x, track.y, track.z, track.x + track.vx * reach, track.y + track.vy * reach, track.z + track.vz * reach, Blocks.shots)
    if (track.bounces > 0 && trace.t < 1 && !trace.inside) {
      const x = track.x + track.vx * reach * trace.t, y = track.y + track.vy * reach * trace.t, z = track.z + track.vz * reach * trace.t
      kit.ribbons.move(track.piece, track.sx, track.sy, track.sz, track.st, x, y, z, track.time + reach * trace.t, track.along)
      this.chip(track, x + trace.nx * 0.04, y + trace.ny * 0.04, z + trace.nz * 0.04, trace.nx, trace.ny, trace.nz)
    } else kit.sprites.spray(spark, 1, track.x, track.y, track.z, track.vx * 0.01, track.vy * 0.01, track.vz * 0.01, 3, 8, 0.4)
  }
}
const up = new Vector3(0, 1, 0)
const dim = [0.45, 0.4, 0.4] as const

function turned(points: [number, number][]): BufferGeometry {
  // Hard edges between the parts, as on a lathe.
  const shape = new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), 24).toNonIndexed()
  shape.computeVertexNormals()
  return shape
}
