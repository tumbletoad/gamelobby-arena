import { alive } from '../render/trace.ts'
import type { Vec } from '../sim/math.ts'
import { TICK, vitals } from '../sim/tuning.ts'
import { approach, attenuation, doppler, levels, mixer, voiceLimit, type Bus, type Zone } from './mix.ts'
import { silent } from './silent.ts'

export type Load = (path: string) => Promise<ArrayBuffer>
export interface Settings { volume?: number; headphones?: boolean }
export interface Options extends Settings {
  mapLoad?: Load
  /** True when a solid separates these world points. */
  trace?: (from: Vec, to: Vec) => boolean
  /** For renders. A supplied context remains the caller's property. */
  context?: AudioContext | OfflineAudioContext
  destination?: AudioNode
}
export interface Params {
  /** Anonymous network cue, already known to be out of sight. */
  obscured?: boolean
  position?: Vec
  velocity?: Vec
  owner?: string | number
  gain?: number
  pitch?: number
}
export interface Body {
  health: number
  shield: number
  shieldReturning: boolean
  water: number
  ramReady: boolean
}
export interface Loop {
  update(params: Params): void
  stop(): void
}
interface Entry {
  file: string
  starts: number[]
  length: number
  loop: boolean
  bus: Bus
}
interface Sample extends Entry { buffer: AudioBuffer; last: number }
interface Voice {
  id: string
  params: Params
  clip: Sample
  source: AudioBufferSourceNode
  pan?: PannerNode
  filter?: BiquadFilterNode
  volume: GainNode
  fade: GainNode
  nextTrace: number
  blocked: boolean
  score: number
  started: number
  ended: boolean
  x: number
  y: number
  z: number
  gain: number
  pitch: number
  cutoff: number
}

async function bank(ctx: BaseAudioContext, load: Load, samples: Map<string, Sample>) {
  const index = JSON.parse(new TextDecoder().decode(await load('sound/bank.json'))) as Record<string, Entry>
  const entries = Object.entries(index)
  const buffers = new Map<string, AudioBuffer>()
  const files = [...new Set(entries.map(([, cue]) => cue.file))]
  const pending = files.map(file => load('sound/' + file + '.ogg'))
  // Read every file immediately. Two core decoders plus the independent
  // map decoder leave room for the browser's audio worker pool.
  const lanes = [Promise.resolve(), Promise.resolve()]
  await Promise.all(pending.map((data, i) => {
    const lane = i % lanes.length
    return lanes[lane] = Promise.all([data, lanes[lane]]).then(async ([bytes]) => {
      // The SDK may reuse the same bytes. Decoding consumes its argument.
      buffers.set(files[i], await ctx.decodeAudioData(bytes.slice(0)))
      alive('sound ' + files[i])
    })
  }))
  for (const [id, cue] of entries) {
    const buffer = buffers.get(cue.file)!
    if (!levels[cue.bus] || !cue.starts.length || samples.has(id) ||
        cue.starts.at(-1)! + cue.length > buffer.duration || buffer.numberOfChannels !== 1) {
      throw Error('Invalid Arena sound bank entry ' + id)
    }
    samples.set(id, { ...cue, buffer, last: -1 })
  }
}

const zero = { x: 0, y: 0, z: 0 }
const empty: Params = {}
function copy(to: Vec, from: Vec) { to.x = from.x; to.y = from.y; to.z = from.z }
function parameters(from: Params): Params {
  return { ...from, position: from.position && { x: from.position.x, y: from.position.y, z: from.position.z },
    velocity: from.velocity && { x: from.velocity.x, y: from.velocity.y, z: from.velocity.z } }
}
function silence(v: Voice, now: number) {
  if (v.ended) return
  v.ended = true
  v.fade.gain.cancelScheduledValues(now)
  approach(v.fade.gain, 0, now, .003)
  v.source.stop(now + .022)
}
function importance(bus: Bus, level: number, local: boolean) {
  return levels[bus][0] + Math.min(level, 1) * 22 + (local ? 8 : 0)
}
function range(bus: Bus, distance: number, obscured?: boolean) {
  // The host range-checks *before* rounding to 4, 12, 20, 28... metres.
  // Keep the last partial bin audible even if its centre falls outside.
  return attenuation(bus, obscured ? Math.min(distance, levels[bus][3] * .9) : distance)
}
const contact = (id: string) => id.startsWith('step.') || id === 'swim' || id === 'wade'

/** Only an absent or refused device permits a silent start. */
export function createAudio(load: Load, options: Options = {}): ArenaAudio {
  let ctx = options.context
  if (!ctx) {
    try { ctx = new AudioContext({ latencyHint: 'interactive' }) } catch { return silent }
  }
  return connect(ctx, load, options)
}

function connect(ctx: AudioContext | OfflineAudioContext, load: Load, options: Options) {
  const live = 'startRendering' in ctx ? null : ctx
  const mix = mixer(ctx, options.destination ?? ctx.destination)
  const samples = new Map<string, Sample>()
  const ear = { ...zero }, speed = { ...zero }, end = { ...zero }
  const voices: Voice[] = []
  const loops: { tick(): void }[] = []
  let headphones = options.headphones ?? true, readyToPlay = false, disposed = false
  let zone: Zone = 'open', submerged = false, traceBudget = 12
  let reportsUntil = -Infinity
  let lead = 0, lastMinute = false, lastLead = -Infinity
  let cy = 1, sy = 0, cp = 1, sp = 0
  let low: Loop | undefined, ramReady = true
  let random = 4153
  const ready = Promise.all([bank(ctx, load, samples), options.mapLoad && bank(ctx, options.mapLoad, samples)])
    .then(() => { readyToPlay = !disposed }, error => { dispose(); throw error })

  const unlock = () => {
    if (live && live.state !== 'running' && !disposed) void live.resume().catch(() => {})
  }
  if (live) {
    window.addEventListener('pointerdown', unlock, true)
    window.addEventListener('click', unlock, true)
    window.addEventListener('keydown', unlock, true)
  }
  function settings(s: Settings) {
    if (s.volume !== undefined) {
      approach(mix.master.gain, .68 * Math.max(0, Math.min(1, s.volume)), ctx.currentTime, readyToPlay ? .014 : 0)
    }
    if (s.headphones !== undefined && s.headphones !== headphones) {
      headphones = s.headphones
      for (const v of voices) if (v.pan) v.pan.panningModel = headphones ? 'HRTF' : 'equalpower'
    }
  }
  settings({ volume: options.volume ?? 1 })

  function move(v: Voice, initial: boolean) {
    const { position: p, velocity, pitch = 1, gain = 1 } = v.params
    const bus = v.clip.bus
    const t = ctx.currentTime
    let level = gain, rate = pitch
    if (p && v.pan && v.filter) {
      const dx = p.x - ear.x, dy = p.y - ear.y, dz = p.z - ear.z
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      // Stop short of the contact plane, or the wheel casing. The floor
      // beneath a boot must never be treated as a wall in front of it.
      const clearance = bus === 'machine' || bus === 'objective' ? 1.55 : .1
      if (v.params.obscured) v.blocked = true
      else if (d < clearance + .3) v.blocked = false
      else if (options.trace && traceBudget > 0 && t >= v.nextTrace && bus !== 'bed') {
        traceBudget--
        const k = clearance / d
        end.x = p.x - dx * k
        end.y = p.y - dy * k
        end.z = p.z - dz * k
        v.blocked = options.trace(ear, end)
        v.nextTrace = t + (d < 12 ? .079 : .152)
      }
      const pan = v.pan
      // Listener stays at the origin. Transform world coordinates to its axes,
      // including elevation, without touching browser-specific listener APIs.
      const z = dx * sy + dz * cy
      const tau = initial ? 0 : .008
      const x = dx * cy - dz * sy, y = dy * cp + z * sp, depth = z * cp - dy * sp
      if (x !== v.x) approach(pan.positionX, v.x = x, t, tau)
      if (y !== v.y) approach(pan.positionY, v.y = y, t, tau)
      if (depth !== v.z) approach(pan.positionZ, v.z = depth, t, tau)
      const floor = levels[bus][6]
      level *= range(bus, d, v.params.obscured)
      v.score = importance(bus, level, false)
      let hz = Math.max(3700, 18700 / (1 + d * .033))
      if (v.blocked) {
        // Recover the stud under nearby fire without opening the whole
        // wall. Quiet contacts and more distant runners keep their rolloff.
        const boot = bus === 'feet'
        const lift = boot && v.params.obscured && d < 16 && t < reportsUntil && contact(v.id)
        level *= floor ? .72 : lift ? .91 : boot ? .64 : .5
        hz = floor ? 2200 : boot ? Math.min(2540, 1850 + d * 60) + (lift ? 900 : 0) : 1320
      }
      if (Math.abs(hz - v.cutoff) > 5 || initial) approach(v.filter.frequency, v.cutoff = hz, t, initial ? 0 : .028)
      if (velocity) rate *= doppler(dx, dy, dz, d, velocity, speed)
    } else v.score = importance(bus, level, true)
    if (level !== v.gain) approach(v.volume.gain, v.gain = level, t, initial ? 0 : .018)
    if (rate !== v.pitch) {
      v.pitch = rate
      approach(v.source.playbackRate, Math.max(.45, Math.min(2.4, rate)), t, initial ? 0 : .012)
    }
    if (!initial && v.clip.loop && level < .003) silence(v, t)
  }

  function start(id: string, params: Params, looped: boolean, born = ctx.currentTime) {
    if (!readyToPlay || disposed || (live && live.state !== 'running')) return
    const clip = samples.get(id)
    if (!clip || clip.loop !== looped) return
    const t = ctx.currentTime, bus = clip.bus, p = params.position
    const distance = p ? Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z) : 0
    const level = (params.gain ?? 1) * range(bus, distance, params.obscured)
    if (level < .006) return
    const score = importance(bus, level, !p)
    let weakest = -1, same = -1, count = 0
    for (let i = 0; i < voices.length; i++) {
      const v = voices[i]
      if (v.ended) { voices.splice(i--, 1); continue }
      if (weakest < 0 || v.score < voices[weakest].score) weakest = i
      if (v.clip.bus !== bus) continue
      const prev = v.params.position
      if (p && prev && !!params.obscured !== !!v.params.obscured && t - v.started < .09 &&
          contact(id) && contact(v.id) && Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) < 6) return
      if (v.id === id && !looped && params.owner === v.params.owner && t - v.started < .023 &&
          (!params.obscured || (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) < 1))) return
      count++
      if (same < 0 || v.score < voices[same].score) same = i
    }
    const steal = count >= levels[bus][1] ? same : voices.length >= voiceLimit ? weakest : -1
    if (steal >= 0) {
      const old = voices[steal]
      if (old.score > score || (looped && old.score + 3 >= score)) return
      silence(old, t)
      voices.splice(steal, 1)
    }
    const source = ctx.createBufferSource(), fade = ctx.createGain(), volume = ctx.createGain()
    const v: Voice = { id, params: looped ? params : parameters(params), clip, source, volume, fade,
      nextTrace: 0, blocked: false, score, started: t, ended: false,
      x: NaN, y: NaN, z: NaN, gain: NaN, pitch: NaN, cutoff: NaN }
    source.buffer = clip.buffer
    source.connect(volume)
    if (p) {
      const pan = v.pan = ctx.createPanner()
      pan.panningModel = headphones ? 'HRTF' : 'equalpower'
      pan.rolloffFactor = 0
      const filter = v.filter = ctx.createBiquadFilter()
      filter.Q.value = -3
      volume.connect(filter).connect(pan).connect(fade)
    } else volume.connect(fade)
    fade.connect(mix.buses[bus])
    source.onended = () => { v.ended = true; source.disconnect(); fade.disconnect() }
    // Never repeat a take on consecutive triggers, even between owners.
    random = Math.imul(random, 1664525) + 1013904223 >>> 0
    const n = clip.starts.length
    clip.last = (clip.last + 1 + (n > 1 ? random % (n - 1) : 0)) % n
    const offset = clip.starts[clip.last]
    if ((bus === 'tool' || bus === 'blast') && level > .44) reportsUntil = t + .22
    move(v, true)
    if (looped) {
      source.loop = true
      source.loopStart = offset
      source.loopEnd = offset + clip.length
      fade.gain.value = 0
      approach(fade.gain, 1, t, bus === 'bed' ? .087 : .006)
      // Re-enter wind and runoff where their clock would be now. Starting
      // from zero on every stolen voice repeats the beginning of the bed.
      const phase = bus === 'bed' ? (t - born) * v.pitch % clip.length : 0
      source.start(t, offset + phase)
    } else source.start(t, offset, clip.length)
    voices.push(v)
    if (p && bus === 'feet' && distance < 17 && (params.gain ?? 1) > .52) mix.duck(true)
    else if (bus === 'alarm' || bus === 'objective') mix.duck(false)
    return v
  }

  function play(id: string, params: Params = empty) { start(id, params, false) }
  function loop(id: string, initial: Params = empty): Loop {
    const params = parameters(initial)
    const born = ctx.currentTime
    let recover = 0
    let voice: Voice | undefined
    const handle = {
      tick() {
        if (voice && !voice.ended) return
        if (voice?.clip.bus === 'bed') {
          voice = undefined
          recover = ctx.currentTime + .42
        }
        // Wait for space after a steal. Leave the next few places open
        // for movement and impacts instead of fighting them every frame.
        if (recover && (ctx.currentTime < recover || voices.length > voiceLimit - 4)) return
        voice = start(id, params, true, born)
      },
      update(next: Params) {
        if (next.position) {
          if (!params.position && voice) silence(voice, ctx.currentTime)
          copy(params.position ??= { ...zero }, next.position)
        }
        if (next.velocity) copy(params.velocity ??= { ...zero }, next.velocity)
        if (next.pitch !== undefined) params.pitch = next.pitch
        if (next.gain !== undefined) params.gain = next.gain
      },
      stop() {
        const i = loops.indexOf(handle)
        if (i >= 0) loops.splice(i, 1)
        if (voice) silence(voice, ctx.currentTime)
      },
    }
    if (!disposed) { loops.push(handle); handle.tick() }
    return handle
  }

  function room(next: Zone) {
    zone = next
    mix.ambience(zone, submerged)
  }

  /** Map score is always relative to the listener. Keep ties quiet. */
  function score(tick: number, ends: number, margin: number) {
    if (ends > tick && ends - tick <= 60 * TICK && !lastMinute) {
      play('minute')
      lastMinute = true
    }
    if (margin && Math.sign(margin) !== lead) {
      lead = Math.sign(margin)
      if (tick - lastLead >= 3 * TICK) {
        play(lead > 0 ? 'gained' : 'lost')
        lastLead = tick
      }
    }
  }

  function listener(position: Vec, yaw: number, pitch: number, velocity: Vec = zero, space: Zone = zone) {
    copy(ear, position)
    copy(speed, velocity)
    cy = Math.cos(yaw); sy = Math.sin(yaw); cp = Math.cos(pitch); sp = Math.sin(pitch)
    traceBudget = 12
    room(space)
    for (let i = voices.length - 1; i >= 0; i--) {
      const v = voices[i]
      if (v.ended) { voices.splice(i, 1); continue }
      if (v.pan || v.clip.loop) move(v, false)
    }
    for (let i = 0; i < loops.length; i++) loops[i].tick()
  }

  function state(body: Body) {
    submerged = body.water >= 3
    mix.ambience(zone, submerged)
    if (body.health > 0 && body.shield > 0 && body.shield <= vitals.low && !body.shieldReturning) {
      low ??= loop('shield.low', { gain: .74 })
    } else if (low) { low.stop(); low = undefined }
    if (!body.shieldReturning) {
      for (const v of voices) {
        if (!v.pan && v.id === 'shield.return' && !v.ended) silence(v, ctx.currentTime)
      }
    }
    if (!ramReady && body.ramReady && body.health > 0) play('ram.ready')
    ramReady = body.ramReady
  }

  function dispose() {
    if (disposed) return
    disposed = true
    if (live) {
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('click', unlock, true)
      window.removeEventListener('keydown', unlock, true)
    }
    for (const voice of voices) silence(voice, ctx.currentTime)
    loops.length = voices.length = 0
    samples.clear()
    mix.disconnect()
    if (live && !options.context) void live.close()
  }
  return { ready, listener, play, loop, state, settings, room, score, unlock, dispose }
}

export type ArenaAudio = ReturnType<typeof connect>
