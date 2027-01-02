import { alive } from '../render/trace.ts'
import { levels, type Bus } from './mix.ts'
import type { Load } from './engine.ts'

interface Entry {
  file: string
  starts: number[]
  length: number
  loop: boolean
  /** A loop without a beat, such as water or wind. It goes on at another place of its round now and then. */
  loose?: boolean
  bus: Bus
}
export interface Sample extends Entry { buffer: AudioBuffer; last: number }

async function decode(ctx: BaseAudioContext, bytes: ArrayBuffer, file: string, deadline: number, hangs: () => void, signal?: AbortSignal) {
  const remaining = deadline - performance.now()
  let timer: ReturnType<typeof setTimeout> | undefined, stop = () => {}
  try {
    const timeout = new Promise<never>((_, reject) => {
      // Shader compilation can keep both an answer and the timer waiting.
      // Let an already queued decode callback run before declaring a stall.
      timer = setTimeout(() => {
        timer = setTimeout(() => { hangs(); reject(Error('Sound decode timed out')) }, 1)
      }, Math.max(0, remaining))
      stop = () => reject(Error('Nobody listens any more'))
      signal?.addEventListener('abort', stop)
    })
    // The SDK may reuse the same bytes. Only the winner can publish a buffer.
    return await Promise.race([ctx.decodeAudioData(bytes.slice(0)), timeout])
  } catch (error) {
    if (!signal?.aborted) console.warn('Arena cannot decode ' + file, error)
    return undefined
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

/** After the signal nothing more is read or decoded, no timer goes on, and what was found so far comes back. */
export async function loadSounds(ctx: BaseAudioContext, core: Load, map?: Load, budget = 30_000, signal?: AbortSignal) {
  const samples = new Map<string, Sample>(), ids = new Set<string>()
  let missed = false
  /** A map may have no sounds of its own. */
  async function bank(load: Load, empty = false) {
    if (signal?.aborted) return
    const index = JSON.parse(new TextDecoder().decode(await load('sound/bank.json'))) as Record<string, Entry>
    if (signal?.aborted) return
    if (!index || typeof index !== 'object' || Array.isArray(index)) throw Error('Invalid Arena sound bank')
    const entries = Object.entries(index)
    if (!entries.length && !empty) throw Error('Empty Arena sound bank')
    for (const [id, cue] of entries) {
      if (!id || ids.has(id) || !cue || typeof cue.file !== 'string' || !/^[\w-]+$/.test(cue.file) ||
          typeof cue.bus !== 'string' || !Object.hasOwn(levels, cue.bus) || typeof cue.loop !== 'boolean' ||
          !Number.isFinite(cue.length) || cue.length <= 0 || !Array.isArray(cue.starts) || !cue.starts.length ||
          cue.starts.some(t => !Number.isFinite(t) || t < 0)) throw Error('Invalid Arena sound bank entry ' + id)
      ids.add(id)
    }
    const files = [...new Set(entries.map(([, cue]) => cue.file))]
    // Decode as files arrive. Two decoders share one budget per bank.
    const active = new Set<Promise<AudioBuffer | undefined>>()
    let deadline: number | undefined, hung = false
    await Promise.all(files.map(async file => {
      const bytes = await load('sound/' + file + '.ogg')
      while (active.size >= 2) await Promise.race(active)
      deadline ??= performance.now() + budget
      // A decoder that hangs still holds its place in the browser, so it gets no more work. Only its timer decides that: a timer can run before the clock says so.
      if (hung || signal?.aborted) return
      const job = decode(ctx, bytes, file, deadline, () => { hung = true }, signal)
      active.add(job)
      const buffer = await job
      active.delete(job)
      alive('sound ' + file)
      if (!buffer) { missed = true; return }
      for (const [id, cue] of entries) {
        if (cue.file !== file) continue
        if (buffer.numberOfChannels !== 1 || cue.starts.some(t => t + cue.length > buffer.duration)) {
          throw Error('Invalid decoded Arena sound bank entry ' + id)
        }
        samples.set(id, { ...cue, buffer, last: -1 })
      }
    }))
  }
  await Promise.all([bank(core), map && bank(map, true)])
  return { samples, missed }
}
