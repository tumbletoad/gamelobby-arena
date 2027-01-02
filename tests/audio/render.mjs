// Bundled only by check.mjs, injected into a network-free sandbox.
import { createAudio, createHearing, silent } from '../../src/audio/index.ts'
import { sim as sluice } from '../../maps/sluice/sim.ts'
import { Space } from '../../src/sim/space.ts'

const rate = 48000
const origin = { x: 0, y: 1.6, z: 0 }
const right = { x: 4, y: 1.6, z: -2 }
const bytes = {}
export function receive(files) {
  for (const [path, data] of Object.entries(files)) {
    const binary = atob(data)
    bytes[path] = Uint8Array.from(binary, c => c.charCodeAt(0)).buffer
  }
}
const core = path => Promise.resolve(bytes['core/' + path])
const map = id => path => Promise.resolve(bytes[id + '/' + path])

function info(buffer) {
  const sums = [0, 0]
  let first = Infinity
  for (let ear = 0; ear < 2; ear++) {
    const data = buffer.getChannelData(ear)
    for (let i = 0; i < data.length; i++) {
      sums[ear] += data[i] ** 2
      if (Math.abs(data[i]) > .001 && i < first) first = i
    }
  }
  return { onsetMs: Math.round(first * 10000 / rate) / 10, energy: sums.map(x => Math.round(x * 100) / 100) }
}

// Reuse decoded buffers on repeats. The fight below decodes from scratch.
const warmed = new Map()
export async function probe({ host, headphones, blocked }) {
  const context = new OfflineAudioContext(2, rate * .48, rate)
  const decode = context.decodeAudioData.bind(context)
  const pending = new Set()
  let phase = 'decode'
  context.decodeAudioData = async data => {
    const key = data.byteLength
    pending.add(key)
    if (!warmed.has(key)) warmed.set(key, await decode(data))
    pending.delete(key)
    return warmed.get(key)
  }
  const audio = createAudio(core, { context, mapLoad: map(host ? 'sluice' : 'heliostat'), headphones })
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error('Audio ' + phase + ' timed out. Pending bytes ' + [...pending])), 20000)
  })
  await Promise.race([audio.ready, timeout])
  phase = 'render'
  audio.listener(origin, host ? 0 : Math.PI, 0)
  audio.play('riveter.fire', { position: right, obscured: blocked })
  const buffer = await Promise.race([context.startRendering(), timeout])
  clearTimeout(timer)
  audio.dispose()
  return info(buffer)
}

export async function handoff(headphones) {
  const context = new OfflineAudioContext(2, rate * .6, rate)
  let count = 0, pending = 0, simultaneous = 0
  const make = context.createBufferSource.bind(context)
  context.createBufferSource = () => { count++; return make() }
  const decode = context.decodeAudioData.bind(context)
  context.decodeAudioData = async data => {
    simultaneous = Math.max(simultaneous, ++pending)
    const result = await decode(data)
    pending--
    return result
  }
  const start = performance.now()
  const audio = createAudio(core, { context, mapLoad: map('counterweight'), headphones })
  await audio.ready
  const loadMs = performance.now() - start
  audio.listener(origin, 0, 0)
  const hearing = createHearing(audio)
  hearing.cue({ ...right, id: 'step.concrete' }, { self: 0, ear: origin, runners: [] })
  const first = count
  // Firefox renders offline in one pass. Check two simultaneous reports
  // there and use another direction as the independent contact.
  const timed = typeof context.suspend === 'function'
  const step = timed && context.suspend(.05)
  let rendering = timed && context.startRendering()
  if (step) await step
  audio.play('step.grate', { position: right, owner: 2 })
  const reveal = count
  if (timed) {
    const next = context.suspend(.19)
    await context.resume()
    await next
  }
  audio.play('step.grate', { position: timed ? right : { ...right, z: -11 }, owner: 2 })
  const stride = count
  if (timed) await context.resume()
  else rendering = context.startRendering()
  const result = await rendering
  hearing.dispose()
  audio.dispose()
  return { first, reveal, stride, timed, simultaneous, loadMs, ...info(result) }
}

/** How loud 100 ms are at four moments: on a page that is put away between the first and the last, and on one that stays. Both are turned up to twice as loud meanwhile. */
export async function away() {
  const levels = []
  for (const gone of [true, false]) {
    const context = new OfflineAudioContext(2, rate * 2, rate)
    if (typeof context.suspend !== 'function') return null
    const audio = createAudio(core, { context, mapLoad: map('sluice'), trace: () => false, volume: .5 })
    await audio.ready
    audio.listener(origin, 0, 0)
    audio.loop('beam', {})
    audio.state({ health: 100, shield: 20, shieldReturning: false, water: 0, ramReady: true })
    const steps = [[.5, () => audio.mute(gone)], [1, () => audio.settings({ volume: 1 })], [1.5, () => audio.mute(false)]]
    for (const [at, act] of steps) void context.suspend(at).then(() => { act(); return context.resume() })
    const data = (await context.startRendering()).getChannelData(0)
    audio.dispose()
    levels.push([.35, .85, 1.35, 1.85].map(at => Math.hypot(...data.subarray(at * rate, (at + .1) * rate)) / Math.sqrt(.1 * rate)))
  }
  return levels
}

export async function unlockProbe() {
  // Detached destination and zero master, even if a browser ignores its mute flag.
  const context = new AudioContext({ latencyHint: 'interactive' })
  const audio = createAudio(core, { context, destination: context.createGain(), volume: 0 })
  await audio.ready
  await context.suspend()
  const button = document.createElement('button')
  button.textContent = 'Unlock'
  document.body.append(button)
  button.onclick = async () => {
    for (let i = 0; i < 80 && context.state !== 'running'; i++) {
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    const latency = {
      state: context.state, sampleRate: context.sampleRate, baseLatency: context.baseLatency,
      outputLatency: context.outputLatency, secure: isSecureContext, worklet: !!context.audioWorklet,
      origin: self.origin,
    }
    audio.dispose()
    latency.callerRetained = context.state === 'running'
    await context.close()
    button.remove()
    window.latency = latency
  }
}

// Exercise the live constructor in a muted frame with no sources. Closing
// twice must be harmless, even after a rejected bank closes the device.
export async function ownership() {
  const close = AudioContext.prototype.close, closing = []
  AudioContext.prototype.close = function () {
    const done = close.call(this)
    closing.push(done)
    return done
  }
  try {
    const ok = createAudio(core, { volume: 0 })
    await ok.ready
    ok.dispose()
    ok.dispose()
    await Promise.all(closing)
    const disposed = closing.length
    const failure = Error('missing bank')
    const bad = createAudio(async () => { throw failure }, { volume: 0 })
    const rejected = await bad.ready.then(() => false, reason => reason === failure)
    const released = closing.length - disposed
    bad.dispose()
    await Promise.all(closing)
    return { audible: ok !== silent && bad !== silent, disposed, rejected, released, total: closing.length }
  } finally { AudioContext.prototype.close = close }
}

function silence(context, id) {
  const root = id.startsWith('valve') ? 'sluice/' : 'core/'
  const cue = JSON.parse(new TextDecoder().decode(bytes[root + 'sound/bank.json']))[id]
  const target = bytes[root + 'sound/' + cue.file + '.ogg']
  const decode = context.decodeAudioData.bind(context)
  context.decodeAudioData = async data => {
    const bytes = data.byteLength
    const buffer = await decode(data)
    if (bytes === target.byteLength) {
      for (const start of cue.starts) {
        buffer.getChannelData(0).fill(0, Math.round(start * rate) - 48, Math.round((start + cue.length) * rate) + 48)
      }
    }
    return buffer
  }
}

function pcm(buffer) {
  const channels = [buffer.getChannelData(0), buffer.getChannelData(1)]
  const interleaved = new Float32Array(buffer.length * 2)
  for (let i = 0; i < buffer.length; i++) {
    interleaved[2 * i] = channels[0][i]
    interleaved[2 * i + 1] = channels[1][i]
  }
  const bytes = new Uint8Array(interleaved.buffer)
  let result = ''
  for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(result)
}

export async function fight(mute) {
  const context = new OfflineAudioContext(2, rate * 6.4, rate)
  if (mute) silence(context, mute)
  const { machine } = new Space(sluice.level)
  sluice.rules({ settings: {}, slots: 8, level: sluice.level, random: () => .5 }).machine(0, machine)
  const audio = createAudio(core, { context, mapLoad: map('sluice'), map: sluice, machine: () => machine })
  await audio.ready
  const hearing = createHearing(audio)
  const positions = [[0, 0], [13, -2], [-7, -9], [6, 8], [-15, 3], [3, -13], [-5, -6], [8, -8]]
  const runners = positions.map(([x, z], slot) => ({
    x, y: 0, z, slot, alive: true, grounded: true, vx: 0, vy: 0, vz: 0, water: 0,
    sliding: false, tether: false, surface: slot === 1 ? 'concrete' : 'grate',
  }))
  const view = { self: 0, runners }
  const fire = (slot, tool) => hearing.hear({ slot, type: 'fire', tool, alt: false }, view)
  const pumps = [-10, -3, 10].map((x, i) => ({ x, y: 1.9, z: i === 1 ? -7 : 4 }))
  audio.listener(origin, 0, 0)
  const loops = pumps.map((position, i) => audio.loop('pump.' + i + '.idle', { position }))
  audio.scene([{ id: 'drip', at: pumps, every: [.4, 1.5] }, { id: 'lap', at: pumps, every: [1, 3] }])
  let flight
  // Suspend at render quanta to run the real frame loop on the audio timeline.
  // 20 ms frames, with continuous fire spanning all three scoring windows.
  function frame(n) {
    const t = n * .02
    audio.listener(origin, 0, 0)
    audio.state({ health: 100, shield: n < 107 ? 85 : n < 156 ? 19 : 0,
      shieldReturning: false, water: 0, ramReady: true })
    const approach = runners[1]
    approach.vx = n < 170 ? -3.4 : 0
    approach.x = 13 - Math.min(170, n) * .068
    runners[7].vx = 4.2
    runners[7].x = 8 + Math.sin(t * 1.3) * 3.2
    if (n > 12 && n < 260 && n % 7 === 0) fire(0, 0)
    if (n % 7 === 3 && n < 245) fire(2, 0)
    if (n % 49 === 8) fire(3, 1)
    if (n % 76 === 17) fire(4, 4)
    if (n % 43 === 12) {
      fire(5, 3)
      flight = audio.loop('fly.slug', { position: runners[5], velocity: { x: 0, y: 0, z: 26 } })
    }
    if (flight) flight.update({ position: { x: 3, y: 1.4, z: -13 + (n % 43 - 12) * .52 } })
    if (n % 43 === 40) {
      flight.stop()
      flight = undefined
      audio.play('explode.slug', { position: { x: 3, y: .2, z: 1.6 }, owner: 5 })
    }
    if (n % 3 === 1 && n % 80 < 51) fire(6, 2)
    if (n % 53 === 21) fire(7, 1)
    if (n % 7 === 4) audio.play('impact.iron', { position: runners[2] })
    if (n % 27 === 6) audio.play('confirm', { pitch: .86 })
    if (n === 98) audio.play('ram.surface', { position: runners[7] })
    if (n === 129) {
      loops[1].stop()
      loops[1] = audio.loop('pump.1.tide', { position: pumps[1] })
      audio.play('valve.1.tide', { position: pumps[1] })
    }
    if (n === 156) audio.play('shield.break')
    if (n === 236) audio.play('eliminate')
    hearing.frame(view, .02)
  }
  frame(0)
  let step = context.suspend(.02)
  const rendering = context.startRendering()
  for (let i = 1; i < 320; i++) {
    await step
    frame(i)
    if (i < 319) step = context.suspend((i + 1) * .02)
    await context.resume()
  }
  const result = await rendering
  hearing.dispose()
  audio.dispose()
  return pcm(result)
}
