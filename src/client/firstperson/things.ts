// The tools in the hands of the others and the things that lie in the arena. All copies share their geometry and materials.
import { Box3, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, LOD, Matrix4, Mesh, Object3D, type Material } from 'three/webgpu'
import { attribute, float, mix, uv } from 'three/tsl'
import type { ItemKind } from '../../map/contract.ts'
import type { Load } from '../../render/assets.ts'
import type { Engine, LitMaterial } from '../../render/engine.ts'
import { items as rules, TICK } from '../../sim/tuning.ts'
import { toolNames, type ToolName } from '../../sim/types.ts'
import { dress, ringLight, type Grips } from './models.ts'
import { Slots } from './slots.ts'
import { ramp } from './springs.ts'

const deg = Math.PI / 180

/** How things lie in the arena. Metres, seconds and radians. */
export const display = {
  /** Height of the middle above the floor, how far it floats up and down, and how fast it does that and turns. */
  height: 0.86, float: 0.035, floatRate: 1.6, spin: 0.85,
  /** A tool shows its long side to whoever looks and swings about that view, so it is never seen from the end. */
  swing: 20 * deg, swingRate: 1.15,
  /** Seconds in which it follows somebody who walks around it, and the distance within which it stops doing so. */
  follow: 0.12, close: 0.8,
  /** Distances at which a tool changes to its next model. */
  near: 0, middle: 14, far: 9999,
  /** Enlargement on the floor, so shapes read from afar. Nobody finds a Riveter: everybody has one. */
  tool: { breaker: 1.85, arc: 1.7, piledriver: 1.55, plumbline: 1.35 },
  /** The same for the other things. */
  thing: { health: 1, 'health-large': 1, plate: 1.05, charges: 1.4 },
  /** Between these distances a tool grows to `by` times its size, so one still knows it across a hall. It rises by `lift` metres for that. */
  grow: { from: 6, to: 24, by: 1.55, lift: 0.22 },
  /**
   * The Piledriver lies in the middle, where two sides look at each other across it. At half the way a thing hides twice its own height, so this one
   * lies low and hardly grows: whoever stands on the other side shows from the shins up.
   */
  low: { piledriver: { height: 0.5, by: 1.2, lift: 0 } } as Partial<Record<ItemKind, { height: number; by: number; lift: number }>>,
  /** Colour of the ring under each tool. White means supplies. None comes near the colours of the teams or of what a Ram can work. */
  tint: { breaker: '#98dc8e', arc: '#a08cf4', piledriver: '#e893b0', plumbline: '#8adad4' },
  /**
   * What the ring throws on the thing above it, and between `near` and `far` metres a stripe of light on all its upper edges, `crown` strong, that takes
   * `tinted` of the colour of the ring. The body stays dark: dark steel with a bright line stands out from pale concrete, from water and from shade.
   */
  light: { white: '#dfeef2', tinted: 0.55, body: 0.35, sheen: 0.012, rim: 0.03, near: 5, far: 14, crown: 0.95 },
  /** Nose up, so the outline shows from every side and from above. */
  lean: 24 * deg,
  /** Seconds in which a thing grows when it is back, and its size while it is away. A slot cannot be empty. */
  appear: 0.28, gone: 1e-4,
  /** The ring in the floor, a thin line that is never louder than the thing above it. While that is away only a faint clock runs, so the place looks empty from afar. `width` is its part of the groove, `plate` how much paler the plate is than its paint. */
  ring: { white: '#dfeef2', filling: 0.07, ready: 0.62, empty: 0.0, front: 0.8, edge: 0.012, width: 0.5, plate: 1.8 },
} as const

/** Everything that lies somewhere. */
export interface Lying {
  readonly root: Object3D
  /** `things` tells for each one how many ticks it still stays away, 0 while it is there. Below 0 nobody knows, and it keeps its look. */
  update(time: number, things: readonly { wait: number }[]): void
}

export interface Things {
  /** A tool for the hand of a runner. Its origin is the palm of the right hand, x right, y up, -z ahead. The node `muzzle` marks where shots leave. */
  tool(name: ToolName): Object3D
  /** A thrown charge. Its middle is the origin and its axis is Y. */
  charge(): Object3D
  /** Puts things on the floor. `seed` lets each one float and turn in its own time, and is its place in the list if nobody says so. */
  lay(items: readonly { kind: ItemKind; at: readonly [number, number, number]; seed?: number }[]): Lying
}

type Found = Extract<ItemKind, ToolName>
const nodeOf: Record<Exclude<ItemKind, ToolName>, string> = { health: 'health_small', 'health-large': 'health_large', plate: 'shield', charges: 'charges' }

type Spot = readonly [number, number, number]
/** The numbers of the places in four sets that lie apart: cut in halves along the longer side, and each half again. */
function quarters(at: readonly Spot[], some = at.map((_, i) => i), cuts = 2): number[][] {
  if (!cuts || some.length < 2) return [some]
  const along = (k: 0 | 2) => some.map(i => at[i]![k]), length = (k: 0 | 2) => Math.max(...along(k)) - Math.min(...along(k)), k = length(0) >= length(2) ? 0 : 2
  const sorted = [...some].sort((a, b) => at[a]![k] - at[b]![k]), middle = sorted.length >> 1
  return [sorted.slice(0, middle), sorted.slice(middle)].flatMap(part => quarters(at, part, cuts - 1))
}

export async function createThings(engine: Engine, load: Load): Promise<Things> {
  const { assets, materials } = engine
  const [grips, pickups, ...tools] = await Promise.all([assets.data<Grips>('tools/grips.json'), ...['pickups', ...toolNames].map(async name => {
    const { scene } = await assets.model(await load(`tools/${name}.glb`))
    dress(engine, scene)
    return scene
  })])
  const find = (root: Object3D, name: string) => {
    const node = root.getObjectByName(name)
    if (!node) throw new Error(`assets/tools has no ${name}`)
    return node
  }

  const shown = new Map<string, Map<Material, Material>>(), eye = engine.light.air.eye.value
  // One material for all rings. Each ring has its own colour and, as the fourth number, its filling: from 0 to 1, or 2 while the thing is there.
  const ring = materials.lit({ color: '#30383b', roughness: 0.25, name: 'ring' }), look = display.ring
  const gauge = attribute('gauge', 'vec4') as any, tint = gauge.xyz, fill = gauge.w
  const filled = fill.sub(uv().x).div(look.edge).clamp(0, 1), front = fill.sub(uv().x).abs().div(0.02).oneMinus().clamp(0, 1).mul(fill.lessThan(1).select(float(1), float(0)))
  const across = uv().y.sub(0.5).abs().mul(2).smoothstep(look.width - 0.15, look.width + 0.1).oneMinus()
  ring.emissiveNode = tint.mul(mix(float(look.empty), fill.greaterThan(1.5).select(float(look.ready), float(look.filling)), filled).add(front.mul(look.front))).mul(across) as any

  const plates = new Map<Material, Material>()
  function pale(own: Material): Material {
    let plate = plates.get(own)
    if (!plate) { plates.set(own, plate = own.clone()); (plate as LitMaterial).color?.multiplyScalar(look.plate) }
    return plate
  }

  function tool(name: ToolName): Object3D {
    const source = tools[toolNames.indexOf(name)]!, lod = new LOD()
    lod.name = name
    ;[display.near, display.middle].forEach((distance, i) => {
      const level = find(source, `lod${i + 1}`).clone()
      level.traverse(node => { node.castShadow = node.receiveShadow = true })
      lod.addLevel(level, distance, 0.08)
    })
    const muzzle = new Object3D()
    muzzle.name = 'muzzle'
    muzzle.position.fromArray(grips.tools[name]!.muzzle)
    lod.add(muzzle)
    return lod
  }

  return {
    tool,
    charge: () => find(pickups!, 'charge').clone(),
    lay(items) {
      const root = new Group(), marker = find(pickups!, 'marker').clone(), gauges = new InstancedBufferAttribute(new Float32Array(items.length * 4), 4).setUsage(DynamicDrawUsage)
      root.name = 'Things'
      // The plate rises less above the floor than the shadows of the sun step off a surface, so nobody would see one.
      marker.traverse(node => { if (node instanceof Mesh) { node.material = pale(node.material as Material); node.castShadow = false } })
      const loop = find(marker, 'marker_ring')
      loop.traverse(node => { if (node instanceof Mesh) { node.material = ring; node.geometry = node.geometry.clone().setAttribute('gauge', gauges) } })
      const rings = new Slots(loop, items.length, false), rows = new Map<ItemKind, Slots>(), taken = new Map<ItemKind, number>()
      loop.removeFromParent()
      // A set is drawn whole as soon as one of it is in sight, and a plate has 5,560 triangles.
      const plateSets = quarters(items.map(item => item.at)).map(near => {
        const slots = new Slots(marker, near.length, false)
        near.forEach((i, slot) => slots.put(slot, new Matrix4().makeTranslation(...items[i]!.at)))
        return slots
      })
      root.add(...[...plateSets, rings].flatMap(slots => slots.meshes))

      /** Supplies of one kind are drawn together. There are only one or two of each tool, and those change their model with the distance. */
      function row(kind: Exclude<ItemKind, ToolName>, known: Map<Material, Material>): Slots {
        let slots = rows.get(kind)
        if (slots) return slots
        const made = find(pickups!, nodeOf[kind]).clone()
        made.scale.setScalar(display.thing[kind])
        ringLight(made, { ...display.light, tint: look.white }, known)
        rows.set(kind, slots = new Slots(made, items.filter(item => item.kind === kind).length, true))
        root.add(...slots.meshes)
        return slots
      }
      function lie(kind: ItemKind, at: readonly [number, number, number], seed: number, mark: number) {
        const body = new Group(), place = new Matrix4().makeTranslation(...at), whole = new Matrix4()
        const { height, by, lift } = display.low[kind] ?? { height: display.height, ...display.grow }
        const isTool = kind in display.tool, color = isTool ? display.tint[kind as Found] : look.white
        if (!shown.has(color)) shown.set(color, new Map())
        const known = shown.get(color)!
        rings.put(mark, place)
        gauges.setXYZW(mark, ...new Color(color).toArray() as [number, number, number], 2)
        let move = () => {}
        if (isTool) {
          const stand = new Group(), held = new Group(), made = tool(kind as Found), size = display.tool[kind as Found]
          stand.name = kind
          stand.position.set(...at)
          // It turns about its middle, not about its handle.
          new Box3().setFromObject(find(made, 'lod1')).getCenter(made.position).multiplyScalar(-size)
          made.scale.setScalar(size)
          held.add(made)
          held.rotation.x = display.lean
          ringLight(held, { ...display.light, tint: color }, known)
          root.add(stand.add(body.add(held)))
        } else {
          const slots = row(kind as Exclude<ItemKind, ToolName>, known), slot = taken.get(kind) ?? 0
          taken.set(kind, slot + 1)
          move = () => { body.updateMatrix(); slots.put(slot, whole.multiplyMatrices(place, body.matrix)) }
          move()
        }
        let since = 1, last = 0, before = 0, toward: number | null = null
        /** `left` is the time in seconds until it returns, 0 while it is there. */
        return (time: number, left: number): void => {
          if (left > 0) {
            // It waits where it will come up again, because the smoothing over time would draw a way from anywhere else.
            if (since > 0) { body.visible = false; body.scale.setScalar(display.gone); body.position.y = height * 0.35; move() }
            since = 0; toward = null
          } else {
            // Comes up out of the floor with one small bounce.
            if (since === 0) last = time
            since = Math.max(1e-3, time - last)
            const t = Math.min(1, since / display.appear), grow = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2
            const x = eye.x - at[0], z = eye.z - at[2], afar = isTool ? ramp(display.grow.from, display.grow.to, Math.hypot(x, eye.y - at[1], z)) : 0
            body.visible = true
            body.scale.setScalar(Math.max(0.01, grow * (1 + (by - 1) * afar)))
            body.position.y = height * Math.min(1, 0.35 + 0.65 * grow) + lift * afar + Math.sin(time * display.floatRate + seed) * display.float
            if (isTool) {
              const way = Math.atan2(x, z)
              if (toward === null) toward = way
              else if (Math.hypot(x, z) > display.close) toward += Math.atan2(Math.sin(way - toward), Math.cos(way - toward)) * (1 - Math.exp(-Math.max(0, time - before) / display.follow))
              body.rotation.y = toward + Math.PI / 2 + display.swing * Math.sin(time * display.swingRate + seed * 1.7)
            } else body.rotation.y = time * display.spin + seed
            move()
          }
          before = time
          const fill = Math.fround(left > 0 ? 1 - left / (rules[kind].wait / TICK) : 2)
          if (fill !== gauges.getW(mark)) { gauges.setW(mark, fill); filled = true }
        }
      }

      let filled = true
      const all = items.map(({ kind, at, seed }, i) => lie(kind, at, seed ?? i, i))
      const send = () => {
        for (const slots of [...plateSets, rings, ...rows.values()]) slots.send()
        if (filled) gauges.needsUpdate = true
        filled = false
      }
      send()
      return { root, update(time, things) { things.forEach(({ wait }, i) => { if (wait >= 0) all[i]?.(time, wait / TICK) }); send() } }
    },
  }
}
