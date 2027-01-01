import type { WebGPURenderer } from 'three/webgpu'

/**
 * Starts three.js, which asks the browser for an adapter, then for a device, and for a context of WebGL if one of them is missing. Nobody can call that off,
 * so each step first asks whether it is still wanted. A device that was on its way by then goes back at once.
 */
export function init(renderer: WebGPURenderer, wanted: () => boolean): Promise<unknown> {
  const own = renderer as any, { _getFallback: fallback, dispose } = own
  const check = () => { if (!wanted()) throw new Error('Nobody waits for the graphics any more') }
  check()
  // three.js reads this between the adapter and the device.
  Object.defineProperty(own.backend.parameters, 'requiredLimits', { get: check })
  if (fallback) own._getFallback = (error: Error) => { check(); return fallback(error) }
  let ended: Promise<void> | undefined
  own.dispose = () => ended ??= dispose.call(own)
  const done = own.init() as Promise<unknown>
  done.then(() => { if (!wanted()) own.dispose().catch(() => {}) }, () => {})
  return done
}
