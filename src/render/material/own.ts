// Materials that are built alike share one shader. What differs between them, their numbers and pictures, lies with the material and is handed to the
// shader for each thing that is drawn. A map with forty surfaces so asks for a handful of shaders, and three.js writes each of them once.
import { Color, Vector2, Vector4, type Material, type Texture } from 'three/webgpu'
import { texture, uniform } from 'three/tsl'
import type { Scalar, Vec2, Vec3, Vec4 } from '../tsl.ts'

/** What a material brings along, in the order in which its shader asks for it. */
export interface Own { numbers: Vector4[]; pictures: Texture[] }
type Carrier = Material & { own?: Own | null }

/** Nodes that read from the material of the thing that is drawn. */
const mine = new WeakSet<object>()
export const isOwn = (node: object): boolean => mine.has(node)

/** Hands out places for the numbers and pictures of one material, and the nodes that read them. The nodes also serve every other material with the same places. */
export class Places {
  readonly own: Own = { numbers: [], pictures: [] }
  private row: any = null
  private used = 4

  private take(values: number[]): { row: any; at: number } {
    const { numbers } = this.own
    if (this.used + values.length > 4) {
      const index = numbers.push(new Vector4()) - 1
      this.row = uniform(numbers[index]!).onObjectUpdate((({ material }: { material: Carrier }) => material.own?.numbers[index]) as any)
      mine.add(this.row)
      this.used = 0
    }
    const at = this.used
    values.forEach((value, i) => numbers.at(-1)!.setComponent(at + i, value))
    this.used += values.length
    return { row: this.row, at }
  }
  number(value: number): Scalar { const { row, at } = this.take([value]); return row['xyzw'[at]!] }
  pair(value: Vector2): Vec2 { const { row, at } = this.take([value.x, value.y]); return row['xyzw'.slice(at, at + 2)] }
  color(value: Color): Vec3 { const { row, at } = this.take([value.r, value.g, value.b]); return row['xyzw'.slice(at, at + 3)] }

  /** Reads a picture at a place, or with `slopes` as if the place changed that fast from pixel to pixel. */
  picture(value: Texture): (at: Vec2, slopes?: [Vec2, Vec2]) => Vec4 {
    const index = this.own.pictures.push(value) - 1, whole = texture(value) as any
    // Two pictures may be the same in one material and differ in the next.
    whole.mergeable = false
    return (at, slopes) => {
      const read = slopes ? whole.sample(at).grad(...slopes) : whole.sample(at)
      mine.add(read)
      return read.onObjectUpdate(({ material }: { material: Carrier }) => { const picture = material.own?.pictures[index]; if (picture) whole.value = picture })
    }
  }
}

/** What of a picture gets into the shader that reads it. */
export const kindOf = (picture: Texture | null): string => picture ? [picture.format, picture.type, picture.colorSpace, picture.minFilter, picture.magFilter, picture.flipY, picture.channel].join(' ') : ''
