import type { WebGPURenderer } from 'three/webgpu'

/**
 * Tells when the card has done what it was asked so far, or with false when nobody can say. That is a mark in the queue, no driver is asked for a time.
 * What comes back takes the question back: `tell` is not called any more, and WebGL gets its mark back while its context is still there. It is null when
 * the question could not even be asked.
 */
export function whenDone(renderer: WebGPURenderer, tell: (done: boolean) => void): (() => void) | null {
  // The guarded context knows of a loss, also when the browser has given the real one back by then.
  const { device, guarded: gl } = renderer.backend as unknown as { device?: { queue: { onSubmittedWorkDone(): Promise<unknown> } }; guarded: WebGL2RenderingContext }
  let hear: typeof tell | null = tell, mark: WebGLSync | null = null, timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => {
    if (!hear) return
    // The browser keeps the question until the card answers, which may be never. It must not keep the engine with it.
    hear = null
    clearTimeout(timer)
    try { if (mark) gl.deleteSync(mark) } catch {}
  }
  const end = (done: boolean) => { const heard = hear; cancel(); heard?.(done) }
  const look = () => {
    let state: unknown = null
    try { state = gl.getSyncParameter(mark!, gl.SYNC_STATUS) } catch {}
    // Only a mark that still waits is worth another look. A context that is gone has no answer.
    if (state === gl.UNSIGNALED) timer = setTimeout(look, 1)
    else end(state === gl.SIGNALED)
  }
  try {
    if (device) device.queue.onSubmittedWorkDone().then(() => end(true), () => end(false))
    else {
      mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      if (!mark) return null
      gl.flush()
      timer = setTimeout(look, 1)
    }
    return cancel
  } catch {
    cancel()
    return null
  }
}
