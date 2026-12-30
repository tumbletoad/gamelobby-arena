// Makes pipelines ahead of time, so nothing has to be compiled in the middle of a picture.
import type { Camera, Object3D, WebGPURenderer } from 'three/webgpu'

/**
 * Runs drawing code without drawing. Every picture it would take only asks for its pipelines, all of them at the same time.
 * Because this is the real drawing code, it cannot forget a pipeline that the first frame needs.
 */
export async function rehearse(renderer: WebGPURenderer, draw: () => void, progress: (done: number) => void = () => {}): Promise<void> {
  const jobs: Promise<void>[] = [], stage = renderer as any, { depth } = stage
  let done = 0
  stage.render = (scene: Object3D, camera: Camera) => {
    const target = renderer.getRenderTarget(), filter = renderer.getRenderObjectFunction()
    // three.js compiles for its own `depth` instead of the depth of the target, and leaves out the function that picks objects.
    if (target) stage.depth = target.depthBuffer
    if (filter) stage.renderObject = filter
    try { jobs.push(renderer.compileAsync(scene, camera).then(() => progress(++done / jobs.length))) } finally {
      stage.depth = depth
      if (filter) delete stage.renderObject
    }
  }
  try { draw() } finally { delete stage.render }
  await Promise.all(jobs)
}
