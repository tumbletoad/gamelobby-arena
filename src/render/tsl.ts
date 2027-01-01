// Small shader helpers that several parts of the renderer share.
import { clamp, float, Fn, fract, ivec2, Loop, mix, renderGroup, uniform, vec2, vec3 } from 'three/tsl'
import type { Color, Matrix4, Node, Vector2, Vector3, Vector4 } from 'three/webgpu'

export type Scalar = Node<'float'>
export type Vec2 = Node<'vec2'>
export type Vec3 = Node<'vec3'>
export type Vec4 = Node<'vec4'>

/** A uniform that is the same for everything in one pass, so it is uploaded once and not per object. */
export function shared(value: number): ReturnType<typeof uniform<'float', number>>
export function shared(value: Vector2): ReturnType<typeof uniform<'vec2', Vector2>>
export function shared(value: Vector3): ReturnType<typeof uniform<'vec3', Vector3>>
export function shared(value: Vector4): ReturnType<typeof uniform<'vec4', Vector4>>
export function shared(value: Color): ReturnType<typeof uniform<'color', Color>>
export function shared(value: Matrix4): ReturnType<typeof uniform<'mat4', Matrix4>>
export function shared(value: any): any {
  return uniform(value).setGroup(renderGroup)
}

/** Whether a shader is made in the simple way, for graphics inside the processor of a laptop. The engine says so in the context of all shaders. */
export const simply = (builder: any): boolean => !!builder.context.simple
/** Two ways to a value. Only the one that the quality level asks for gets into the shader. */
export const either = <T>(full: () => T, simple: () => T): T => (Fn as any)((builder: any) => simply(builder) ? simple() : full())() as T

/** A colour uniform as a plain vector. The types of three.js keep the two apart. */
export const rgb = (color: unknown): Vec3 => vec3(color as Vec3)
export const luminance = (color: Vec3): Scalar => color.dot(vec3(0.2126, 0.7152, 0.0722))
export const highest = (color: Vec3): Scalar => color.x.max(color.y).max(color.z)

/** Keeps a pixel inside a picture of `size` pixels. */
export const within = (pixel: Node<'ivec2'>, size: Vec2): Node<'ivec2'> => (clamp as any)(pixel, ivec2(0), ivec2(size).sub(1))

/** Packs a direction into a square from -1 to 1. +Y is the centre, so the horizon and the sky get even detail. */
export const octahedral = Fn(([direction]: [Vec3]) => {
  const n = direction.div(direction.x.abs().add(direction.y.abs()).add(direction.z.abs())).toVar()
  const folded = vec2(n.z.abs().oneMinus(), n.x.abs().oneMinus()).mul(signs(n.xz))
  return n.y.greaterThanEqual(0).select(n.xz, folded)
}, { direction: 'vec3', return: 'vec2' })

export const fromOctahedral = Fn(([square]: [Vec2]) => {
  const y = square.x.abs().add(square.y.abs()).oneMinus().toVar()
  const folded = vec2(square.y.abs().oneMinus(), square.x.abs().oneMinus()).mul(signs(square))
  const xz = y.greaterThanEqual(0).select(square, folded)
  return vec3(xz.x, y, xz.y).normalize()
}, { square: 'vec2', return: 'vec3' })

const signs = (v: Vec2): Vec2 => vec2(v.x.greaterThanEqual(0).select(float(1), float(-1)), v.y.greaterThanEqual(0).select(float(1), float(-1)))

export const hash = Fn(([p]: [Vec3]) => {
  const q = fract(p.mul(0.1031)).toVar()
  q.addAssign(q.dot(q.zyx.add(31.32)))
  return fract(q.x.add(q.y).mul(q.z))
}, { p: 'vec3', return: 'float' })

/** Smooth noise from 0 to 1 with one cell per unit. */
export const noise = Fn(([p]: [Vec3]) => {
  const cell = p.floor().toVar(), f = p.fract().toVar()
  const w = f.mul(f).mul(f.mul(-2).add(3)).toVar()
  const at = (x: number, y: number, z: number) => hash(cell.add(vec3(x, y, z)))
  const low = mix(mix(at(0, 0, 0), at(1, 0, 0), w.x), mix(at(0, 1, 0), at(1, 1, 0), w.x), w.y)
  const high = mix(mix(at(0, 0, 1), at(1, 0, 1), w.x), mix(at(0, 1, 1), at(1, 1, 1), w.x), w.y)
  return mix(low, high, w.z)
}, { p: 'vec3', return: 'float' })

/** Several sizes of noise in one, from 0 to 1. All of it is loops: written out, the same sum takes Direct3D four times as long to compile. */
export const fractal = Fn(([p, octaves, gain]: [Vec3, Node<'int'>, Scalar]) => {
  const sum = float(0).toVar(), total = float(0).toVar(), weight = float(1).toVar(), size = float(1).toVar()
  Loop({ start: 0, end: octaves, type: 'int', condition: '<', name: 'octave' } as any, ({ octave }: any) => {
    const at = p.mul(size).add(float(octave).mul(17.3)).toConst(), cell = at.floor().toConst(), f = at.fract().toConst()
    const w = f.mul(f).mul(f.mul(-2).add(3)).toConst()
    Loop({ start: 0, end: 8, type: 'int', condition: '<', name: 'corner' } as any, ({ corner }: any) => {
      const k = vec3(corner.bitAnd(1), corner.shiftRight(1).bitAnd(1), corner.shiftRight(2)).toConst(), share = mix(w.oneMinus(), w, k).toConst()
      sum.addAssign(hash(cell.add(k)).mul(share.x).mul(share.y).mul(share.z).mul(weight))
    })
    total.addAssign(weight)
    weight.mulAssign(gain)
    size.mulAssign(2.03)
  })
  return sum.div(total)
}, { p: 'vec3', octaves: 'int', gain: 'float', return: 'float' })
