// The glow of a lens around bright light. A chain of ever smaller pictures. After Jimenez, "Next Generation Post Processing in Call of Duty".
import { HalfFloatType, LinearFilter, RenderTarget, Vector2, type Texture, type WebGPURenderer } from 'three/webgpu'
import { float, uniform, uv, vec2, vec3, vec4, texture } from 'three/tsl'
import { luminance, type Scalar, type Vec2, type Vec3, type Vec4 } from '../tsl.ts'
import { Pass } from './pass.ts'

const LEVELS = 6

export class Bloom {
  private readonly levels = Array.from({ length: LEVELS }, (_, i) => {
    const map = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
    map.texture.name = 'Bloom ' + i
    return map
  })
  /** One texel of the picture that each step reads. */
  private readonly texels = Array.from({ length: LEVELS + 1 }, () => uniform(new Vector2()))
  private readonly source = texture(this.levels[0]!.texture)
  private readonly down: Pass[]
  private readonly up: Pass[]

  constructor() {
    this.down = this.levels.map((_, i) => new Pass('Bloom down', smaller(i ? texture(this.levels[i - 1]!.texture) : this.source, this.texels[i] as unknown as Vec2, i === 0)))
    this.up = this.levels.slice(1).map((level, i) => {
      const pass = new Pass('Bloom up', larger(texture(level.texture), this.texels[i + 2] as unknown as Vec2))
      pass.material.transparent = true
      return pass
    })
  }
  get texture(): Texture { return this.levels[0]!.texture }

  resize(width: number, height: number): void {
    this.texels[0]!.value.set(1 / width, 1 / height)
    this.levels.forEach((level, i) => {
      const w = Math.max(1, width >> i + 1), h = Math.max(1, height >> i + 1)
      level.setSize(w, h)
      this.texels[i + 1]!.value.set(1 / w, 1 / h)
    })
  }
  draw(renderer: WebGPURenderer, picture: Texture): void {
    this.source.value = picture
    this.down.forEach((pass, i) => pass.draw(renderer, this.levels[i]!))
    // Every level keeps a part of its own and takes the rest from the wider glow below it.
    renderer.autoClear = false
    for (let i = this.up.length - 1; i >= 0; i--) this.up[i]!.draw(renderer, this.levels[i]!)
    renderer.autoClear = true
  }
  dispose(): void { for (const part of [...this.levels, ...this.down, ...this.up]) part.dispose() }
}

function smaller(source: any, texel: Vec2, first: boolean): Vec4 {
  const at = uv() as unknown as Vec2
  const read = (x: number, y: number) => source.sample(at.add(texel.mul(vec2(x, y)))).level(float(0)).rgb.min(vec3(200)).toConst() as Vec3
  const inner = [read(-1, -1), read(1, -1), read(-1, 1), read(1, 1)], centre = read(0, 0)
  const corner = [read(-2, -2), read(2, -2), read(-2, 2), read(2, 2)], side = [read(0, -2), read(-2, 0), read(2, 0), read(0, 2)]
  const [top, left, right, bottom] = side as [Vec3, Vec3, Vec3, Vec3], [a, b, c, d] = corner as [Vec3, Vec3, Vec3, Vec3]
  const groups: [Vec3, number][] = [
    [inner[0]!.add(inner[1]!).add(inner[2]!).add(inner[3]!).div(4), 0.5],
    [a.add(top).add(left).add(centre).div(4), 0.125], [top.add(b).add(centre).add(right).div(4), 0.125],
    [left.add(centre).add(c).add(bottom).div(4), 0.125], [centre.add(right).add(bottom).add(d).div(4), 0.125]
  ]
  // In the first step one glittering pixel must not light up half the screen.
  let sum: Vec3 = vec3(0), total: Scalar = float(0)
  for (const [color, part] of groups) {
    const weight = first ? float(part).div(luminance(color).add(1)) : float(part)
    sum = sum.add(color.mul(weight))
    total = total.add(weight)
  }
  return vec4(sum.div(total), 1)
}
function larger(source: any, texel: Vec2): Vec4 {
  const at = uv() as unknown as Vec2
  let sum: Vec3 = vec3(0)
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) sum = sum.add(source.sample(at.add(texel.mul(vec2(x, y)))).level(float(0)).rgb.mul((2 - Math.abs(x)) * (2 - Math.abs(y)) / 16))
  return vec4(sum, 0.62)
}
