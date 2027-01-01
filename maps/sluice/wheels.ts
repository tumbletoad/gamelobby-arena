import type { LitMaterial } from '../../src/render/engine.ts'
import type { ViewKit } from '../../src/map/view.ts'

// The paint of the three wheels. Yellow is what a Ram works, so a wheel tells everybody what the next Ram does to it. Shut it is all yellow, and one Ram
// opens it. While the others hold it, blocks of their colour lie on its yellow rim, and a Ram strikes them off. The own one has no yellow, for a Ram does
// nothing to it. The three differ in shape as well as in colour.

// Shader code is untyped, as in the effects of the core.
type N = any

export interface Coat {
  /** How much of the rim wears the colour of the holder: nothing, every second block or all of it. */
  rim: 'yellow' | 'blocks' | 'full'
  /** Whether the arms are yellow. */
  works: boolean
}
/** What somebody of the side `own` sees on a wheel that `holder` has, or -1. */
export const coatOf = (holder: number, own: number): Coat => holder < 0 ? { rim: 'yellow', works: true } : holder === own ? { rim: 'full', works: false } : { rim: 'blocks', works: true }

/** The dark green of the iron in the hall: what no Ram works. */
const calm = '#3f4d44'

export interface Wheel {
  material: LitMaterial
  show(holder: number): void
  /** For good: nobody can turn it, so nothing of it is yellow. */
  rest(): void
}

/** Paint on cast iron, chipped where fists and boots meet it. The marks of the recipe say where, noise in its own metres how. `reach` is the radius of the wheel without its grips. */
export async function wheelPaint({ THREE, TSL, engine, team }: ViewKit, colors: readonly string[], arms: number, reach: number): Promise<Wheel> {
  const { atan, attribute, cos, float, fwidth, mix, mx_noise_float: noise, positionLocal, uniform, vec3, vec4 } = TSL as unknown as Record<string, N>
  // The library gives everybody the same material. Every wheel needs one of its own.
  const material = (await engine.materials.surface('iron_green', { map: 'uv', roughness: 0.8, relief: 1.1 })).clone()
  const paint = (hex: string, factor = 1) => vec3(...new THREE.Color(hex).multiplyScalar(factor).toArray())
  const marks = attribute('color', 'vec4').toConst(), at = positionLocal.toConst()
  const grey = (material.colorNode as N).rgb.dot(vec3(0.2126, 0.7152, 0.0722)).div(0.0499).toConst()
  const chips = noise(at.mul(9)).mul(0.3).add(noise(at.mul(37)).mul(0.3)).add(noise(at.mul(140)).mul(0.13)).toConst()
  // Paint goes in flakes with a sharp edge. Under it the old red primer shows for a finger's breadth.
  const gone = marks.x.mul(1.25).add(chips).sub(0.5).toConst(), soft = fwidth(gone).add(0.012).toConst()
  const bare = gone.sub(0.055).smoothstep(soft.negate(), soft).toConst(), primer = gone.smoothstep(soft.negate(), soft).toConst()
  // The rim begins where the arms end. A block lies around the end of every arm, and the gaps between them are as wide.
  const holder = uniform(new THREE.Color()), rim = uniform(0), blocks = uniform(0), idle = uniform(0)
  const wave = cos(atan(at.z, at.x).mul(uniform(arms))).toConst(), edge = fwidth(wave).toConst()
  const outside = at.xz.length().greaterThan(uniform(reach - 0.09)).select(float(1), float(0)).toConst()
  const worn = mix(vec3(1), vec3(0.62, 0.5, 0.34), marks.y.clamp(0, 1)).mul(grey.clamp(0.86, 1.1))
  const under = mix(paint('#ffd02e'), paint(calm), idle.mul(outside.oneMinus()))
  const coat = mix(under, holder, outside.mul(rim).mul(mix(1, wave.smoothstep(edge.negate(), edge), blocks))).mul(worn).toConst()
  const iron = paint('#6d655f').mul(noise(at.mul(80)).mul(0.25).add(1))
  material.name = 'wheel'
  material.colorNode = vec4(mix(mix(coat, paint('#8a3f1d'), primer.mul(0.9)), iron, bare), 1)
  material.roughnessNode = mix((material.roughnessNode as N).mul(0.85), 0.42, bare)
  material.metalnessNode = bare.mul(0.75)
  material.cornerNode = marks.w
  // It stays the brightest colour of the hall in the shade as well.
  material.emissiveNode = coat.mul(primer.oneMinus()).mul(0.07)
  const own = Math.max(0, team)
  return {
    material,
    show(side) {
      const look = coatOf(side, own)
      if (side >= 0) holder.value.set(colors[side]).multiplyScalar(0.72)
      rim.value = look.rim === 'yellow' ? 0 : 1
      blocks.value = look.rim === 'blocks' ? 1 : 0
      idle.value = look.works ? 0 : 1
    },
    // The same paint as for the own side, with a rim as dark as the arms. So it needs no shader of its own.
    rest() {
      holder.value.set(calm)
      rim.value = idle.value = 1
      blocks.value = 0
    },
  }
}
