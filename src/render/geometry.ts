import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const steel = '#334659', dark = '#1c2b38', white = '#edf1e9', yellow = '#ffbc20'
export const charge = { pulse: '#49e8ff', rocket: '#ff9740', rail: '#c78dff', dash: '#66ffbc' }

// One draw per rigid assembly. Coordinates are local to the current face.
export class Batch {
  private parts: T.BufferGeometry[] = []
  private transform = new T.Matrix4()

  face(x: number, y: number, z: number, yaw: number) {
    this.transform.makeRotationY(yaw).setPosition(x, y, z)
  }

  add(shape: T.BufferGeometry, color: string, x: number, y: number, z: number, roll = 0) {
    const g = shape.index ? shape.toNonIndexed() : shape
    const pose = new T.Matrix4().makeRotationZ(roll).setPosition(x, y, z)
    g.applyMatrix4(pose.premultiply(this.transform))
    const rgb = new T.Color(color)
    const colors = new Float32Array(g.getAttribute('position').count * 3)
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i)
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    g.deleteAttribute('uv')
    this.parts.push(g)
  }

  box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, bevel = 0, roll = 0) {
    this.add(bevel ? new RoundedBoxGeometry(w, h, d, 1, bevel) : new T.BoxGeometry(w, h, d), color, x, y, z, roll)
  }

  mesh() {
    const mesh = new T.Mesh(mergeGeometries(this.parts), new T.MeshLambertMaterial({ vertexColors: true }))
    mesh.receiveShadow = true
    return mesh
  }
}

export function texture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
