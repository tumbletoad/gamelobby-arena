import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Vector3, WebGPUCoordinateSystem, type RenderTarget, type WebGPURenderer } from 'three/webgpu'
import { SunShadow } from '../../src/render/light/shadow.ts'

test('what lies beside the shadow map stands in the sun, also where the box cuts through a tower', () => {
  const shadow = new SunShadow(), renderer = { reversedDepthBuffer: true, coordinateSystem: WebGPUCoordinateSystem } as WebGPURenderer
  for (const size of [2048, 4096]) {
    shadow.prepare(renderer, size)
    shadow.fit(renderer, new Box3(new Vector3(-40, -4, -30), new Vector3(40, 12, 30)), new Vector3(0.5, 0.6, -0.4).normalize())
    // A lookup beside the map takes its outermost points. Nothing may be drawn there.
    const { still, moving } = shadow as unknown as Record<'still' | 'moving', RenderTarget>
    for (const { viewport } of [still, moving]) assert.deepEqual([viewport.x, viewport.y, viewport.z, viewport.w], [1, 1, size - 2, size - 2])
    // The edges of the box, as the camera of the sun sees them, are the edges of what is drawn.
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const at = new Vector3(x, y, 0.5).unproject(shadow.camera).applyMatrix4(shadow.matrix.value)
      assert.ok(Math.abs(at.x * size - (x < 0 ? 1 : size - 1)) < 0.01, `${at.x * size} of ${size}`)
      assert.ok(Math.abs(at.y * size - (y > 0 ? 1 : size - 1)) < 0.01, `${at.y * size} of ${size}`)
    }
  }
})
