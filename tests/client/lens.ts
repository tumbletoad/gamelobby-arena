// The camera of the real engine, without a card. What the display says of a place is held against its matrix.
import { PerspectiveCamera, Scene, Vector3 } from 'three/webgpu'
import { Renderer, type View } from '../../src/render/engine.ts'

/** A screen of this size. It tells where the picture has a place, in half screen heights from the middle, and how far ahead of the eyes that is. */
export function lens(width: number, height: number) {
  const camera = new PerspectiveCamera(), of = new Vector3()
  // All that the card would draw with hears of it and does nothing.
  const graph = { forget() {}, shake() {}, lens: { aim() {} } }, engine = { camera, firstCamera: new PerspectiveCamera(), first: new Scene(), stats: { width, height }, renderer: { reversedDepthBuffer: false }, firstFov: 1, settings: {}, light: { aim() {} }, graph }
  const { aim } = Renderer.prototype as unknown as { aim(this: typeof engine, view: View): void }
  return (view: View) => {
    aim.call(engine, view)
    return (x: number, y: number, z: number) => {
      const ahead = -of.set(x, y, z).applyMatrix4(camera.matrixWorldInverse).z
      of.applyMatrix4(camera.projectionMatrix)
      return { x: of.x * width / height, y: of.y, ahead }
    }
  }
}
