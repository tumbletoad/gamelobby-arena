// Bundled only by ears.mjs, for the engine of this checkout or of another one.
import { createAudio, createHearing } from 'audio'
import { Space } from '../../src/sim/space.ts'
import * as maps from 'maps'

const rate = 48000, files = {}, decoded = new Map(), spaces = {}
export function receive(list) { for (const [path, data] of Object.entries(list)) files[path] = Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer }
const load = name => async path => { const file = files[name + '/' + path]; if (!file) throw Error('No ' + path); return file }
function pack(buffer) {
  const both = new Float32Array(buffer.length * 2)
  for (let ear = 0; ear < 2; ear++) both.set(buffer.getChannelData(ear), ear * buffer.length)
  const bytes = new Uint8Array(both.buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}

/**
 * Renders what one pair of ears gets. `click` puts a single click in the place of every sound, so the answer is that of the engine and the room alone.
 * `tone` makes every sound a steady tone of that many hertz, in which each click shows.
 * `path`: the ears over time, with the `yaw` and, if any, the `pitch` of the head in degrees. `sounds`: what plays when. With `loop` it goes on to the end.
 */
export async function hear({ map: id, path, sounds, seconds, click, tone, headphones = true }) {
  const map = maps[id], ctx = new OfflineAudioContext(2, Math.round(seconds * rate), rate), decode = ctx.decodeAudioData.bind(ctx)
  ctx.decodeAudioData = async data => {
    const size = data.byteLength, key = (click ? 'click' : tone ?? '') + size
    if (decoded.has(key)) return decoded.get(key)
    const buffer = await decode(data)
    if (click) {
      const own = buffer.getChannelData(0)
      own.fill(0)
      for (const name of ['core', id]) {
        const index = JSON.parse(new TextDecoder().decode(files[name + '/sound/bank.json']))
        for (const cue of Object.values(index)) if (files[name + '/sound/' + cue.file + '.ogg'].byteLength === size) for (const at of cue.starts) own[Math.round(at * rate) + 2] = 1
      }
    }
    if (tone) { const own = buffer.getChannelData(0); for (let i = 0; i < own.length; i++) own[i] = .25 * Math.sin(2 * Math.PI * tone * i / rate) }
    decoded.set(key, buffer)
    return buffer
  }
  const space = spaces[id] ??= new Space(map.level)
  map.rules({ settings: {}, slots: 8, level: map.level, random: () => .5 }).machine(0, space.machine)
  const audio = createAudio(load('core'), { context: ctx, mapLoad: load(id), headphones, map, level: map.level, machine: () => space.machine })
  await audio.ready
  const ears = t => {
    let k = 0
    while (k < path.length - 2 && path[k + 1].t <= t) k++
    const a = path[k], b = path[k + 1] ?? a, w = b === a ? 0 : Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)))
    const at = key => (a[key] ?? 0) + ((b[key] ?? 0) - (a[key] ?? 0)) * w
    audio.listener({ x: at('x'), y: at('y'), z: at('z') }, at('yaw') * Math.PI / 180, at('pitch') * Math.PI / 180)
  }
  const waiting = [...sounds].sort((a, b) => a.t - b.t), moving = path.length > 1, step = .02
  ears(0)
  const tell = t => { while (waiting.length && waiting[0].t <= t + 1e-6) { const s = waiting.shift(); audio[s.loop ? 'loop' : 'play'](s.id, { position: s.at, gain: s.gain, owner: s.owner, obscured: s.obscured, runner: s.runner }) } }
  tell(0)
  const started = performance.now()
  if (moving || waiting.length) {
    let next = ctx.suspend(step)
    const done = ctx.startRendering(), count = Math.floor(seconds / step)
    for (let i = 1; i < count; i++) {
      await next
      ears(i * step); tell(i * step)
      if (i + 1 < count) next = ctx.suspend((i + 1) * step)
      await ctx.resume()
    }
    const buffer = await done
    audio.dispose()
    return { ms: performance.now() - started, pcm: pack(buffer) }
  }
  const buffer = await ctx.startRendering()
  audio.dispose()
  return { ms: performance.now() - started, pcm: pack(buffer) }
}

/** Eight runners who run, fire, hit and throw in the middle of a map, in real time and muted. Returns what it cost the page. `each` comes before every picture. */
export async function fight({ map: id, seconds, headphones = true }) {
  const map = maps[id], ctx = new AudioContext({ latencyHint: 'interactive' })
  const space = new Space(map.level)
  map.rules({ settings: {}, slots: 8, level: map.level, random: () => .5 }).machine(0, space.machine)
  const audio = createAudio(load('core'), { context: ctx, mapLoad: load(id), headphones, map, level: map.level, machine: () => space.machine })
  const began = performance.now()
  await audio.ready
  const loaded = performance.now() - began, hearing = createHearing(audio)
  // Everybody circles between two starts of the map.
  const starts = [...map.level.free ?? [], ...map.level.spawns].map(s => s.at), ways = Array.from({ length: 8 }, (_, i) => [starts[i * 3 % starts.length], starts[(i * 3 + 5) % starts.length]])
  const runners = ways.map(([a], slot) => ({ slot, x: a[0], y: a[1], z: a[2], vx: 0, vy: 0, vz: 0, eye: 1.62, yaw: 0, pitch: 0, alive: true, grounded: true, sliding: false, water: 0, tether: false, surface: 'concrete', team: slot % 2, tool: 0, held: 0 }))
  const view = { self: 0, runners, projectiles: [] }, costs = [], before = { underrunEvents: ctx.playbackStats?.underrunEvents ?? 0 }
  const loops = Object.keys(JSON.parse(new TextDecoder().decode(files[id + '/sound/bank.json']))).filter(name => /^pump.*idle|^hall$|^sea$|^desert$|^thermal$|^cw\.shaft$|^light$/.test(name))
    .map((name, i) => audio.loop(name, /sea|desert|shaft/.test(name) ? {} : { position: { x: -8 + 5 * i, y: 2, z: 4 } }))
  let last = performance.now(), n = 0
  const end = last + seconds * 1000
  while (last < end) {
    await new Promise(next => setTimeout(next, 8))
    const now = performance.now(), dt = (now - last) / 1000, t = (now - began) / 1000
    last = now; n++
    for (const r of runners) {
      const [a, b] = ways[r.slot], far = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, w = .5 - .5 * Math.cos(t * 8 / far * 2 + r.slot), x = a[0] + (b[0] - a[0]) * w, z = a[2] + (b[2] - a[2]) * w
      r.vx = (x - r.x) / dt; r.vz = (z - r.z) / dt; r.x = x; r.z = z; r.y = a[1] + (b[1] - a[1]) * w
    }
    const from = performance.now()
    for (const r of runners) {
      if ((n + r.slot * 5) % 16 === 0) { hearing.hear({ type: 'fire', slot: r.slot, tool: r.slot % 5, alt: false, tick: n }, view); hearing.hear({ type: 'shot', slot: r.slot, tool: 0, surface: 'concrete', tx: r.x + 4, ty: 1, tz: r.z - 6, tick: n }, view) }
      if ((n + r.slot * 23) % 190 === 0) hearing.hear({ type: 'explode', slot: r.slot, kind: 'slug', x: r.x + 5, y: r.y, z: r.z, tick: n }, view)
    }
    const me = runners[0]
    audio.listener({ x: me.x, y: me.y + 1.62, z: me.z }, t * .7, 0, { x: me.vx, y: 0, z: me.vz })
    hearing.frame(view, dt)
    costs.push(performance.now() - from)
  }
  const stats = ctx.playbackStats
  const result = { loaded, frames: costs.length, main: costs.sort((a, b) => a - b), underruns: (stats?.underrunEvents ?? 0) - before.underrunEvents, lost: stats?.underrunDuration ?? 0 }
  for (const loop of loops) loop.stop()
  hearing.dispose(); audio.dispose()
  await ctx.close()
  return result
}
