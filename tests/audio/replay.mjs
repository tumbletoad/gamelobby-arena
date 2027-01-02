import { createAudio, createHearing } from '../../src/audio/index.ts'
import { Space } from '../../src/sim/space.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { returning } from '../../src/sim/runner.ts'
import { move, TICK } from '../../src/sim/tuning.ts'
import { sim as sluice } from '../../maps/sluice/sim.ts'
import { sim as heliostat } from '../../maps/heliostat/sim.ts'
import { createMachineSound as hall } from '../../maps/sluice/sound/index.ts'
import { createMachineSound as sun } from '../../maps/heliostat/sound/index.ts'
import { sim as counterweight } from '../../maps/counterweight/sim.ts'
import { createMachineSound as tower } from '../../maps/counterweight/sound/index.ts'
import { machineScene } from './machinery.mjs'
import { places } from './places.mjs'

const rate = 48000
const dt = 1 / 30
const paths = {}
export function receive(files) {
  for (const [path, data] of Object.entries(files)) paths[path] = Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer
}
const load = name => async path => paths[name + '/' + path]

// Meter the real voices before the master ceiling. Each subset gets the
// identical mixer, duck envelopes and room sends. No additional panners,
// voice decisions or random draws. Only the test bundle includes these taps.
const common = ['hidden', 'enemy', 'confirm', 'shield', 'ready']
function category(id, p, desert) {
  if (id.startsWith('step.') || id === 'wade' || id === 'swim') {
    if (p.obscured || (p.position && p.owner === undefined)) return 'hidden'
    if (desert ? p.owner > 0 : p.owner % 2 === 1) return 'enemy'
  }
  if (id === 'confirm' || id === 'head') return 'confirm'
  if (id === 'explode.charge') return 'charge'
  if (id === 'shield.low' || (id === 'shield.break' && !p.position)) return 'shield'
  if (id.startsWith('valve.')) return 'valve'
  if (id.startsWith('gate.')) return 'gate'
  if (id.startsWith('horn.')) return 'horn'
  if (id === 'first.light') return 'dish'
  if (id.startsWith('cw.') && !['cw.chain', 'cw.sump'].includes(id)) return 'winch'
  if (id.endsWith('.ready')) return 'ready'
  if (id === 'down') return 'down'
  if (['time', 'last', 'overtime'].includes(id)) return 'clock'
  if (['call', 'next', 'travel', 'arrive', 'contest'].includes(id)) return 'station'
}
function meters(ctx, log, detailed, groups, desert) {
  const sink = ctx.createChannelMerger(ctx.destination.channelCount)
  sink.connect(ctx.destination)
  function pair(node, channel) {
    const stereo = ctx.createGain()
    stereo.channelCountMode = 'explicit'
    stereo.channelCount = 2
    const split = node.connect(stereo).connect(ctx.createChannelSplitter(2))
    for (let i = 0; i < 2; i++) split.connect(sink, i, channel * 2 + i)
  }
  let stems, echoes
  /** The group of a voice, by the node that its echo leaves from. */
  const groupOf = new WeakMap()
  window.meterMix = mixer => {
    const out = ctx.createGain()
    pair(out, 0)
    const main = mixer(ctx, out)
    if (!detailed) return main
    pair(main.master, 1)
    stems = groups.map((_, i) => {
      const stem = mixer(ctx, ctx.createGain())
      stem.master.gain.value = .68
      pair(stem.master, i + 2)
      return stem
    })
    for (const key of ['dive', 'ambience', 'duck'].filter(key => main[key])) {
      const fn = main[key]
      main[key] = (...args) => {
        // A gap comes with a way to take it back.
        const undo = [fn(...args), ...stems.map(stem => stem[key](...args))]
        return () => { for (const one of undo) one?.() }
      }
    }
    return main
  }
  // Each subset also gets the echo of its own voices.
  window.meterEcho = (create, ctx, back, headphones) => {
    const main = create(ctx, back, headphones)
    if (!detailed) return main
    echoes = stems.map(stem => create(ctx, stem.back, headphones))
    const all = key => (...args) => { for (const echo of [main, ...echoes]) echo[key](...args) }
    return { spaces: main.spaces, heard: main.heard, pull: main.pull, aside: main.aside, close: main.close, get free() { return main.free },
      add: all('add'), place: all('place'), turn: all('turn'), listen: all('listen'), calm: all('calm'),
      send(s, from) {
        const node = ctx.createGain(), sends = [main, echoes[groupOf.get(from)]].map(echo => echo?.send(s, node))
        from.connect(node)
        return { node, end() { for (const send of sends) send?.end(); from.disconnect(node) } }
      },
      bounce(from, ...args) { for (const echo of [main, echoes[groupOf.get(from)]]) echo?.bounce(from, ...args) },
    }
  }
  window.meterVoice = (id, p, last, bus, distance, late, fade) => {
    const categoryName = category(id, p, desert)
    const group = groups.includes(categoryName) ? categoryName : undefined
    log.push({ id, group, at: ctx.currentTime + late, distance, owner: p.owner, pitch: p.pitch })
    if (!detailed || !group) return
    groupOf.set(fade, groups.indexOf(group))
    last.connect(stems[groups.indexOf(group)].buses[bus])
  }
}

// Second-order bandpass. Compare the energy over each attack, allowing
// for the stronger ear. Also record absolute level to catch silent windows.
function energy(ch, others, start, end, hz, q) {
  const omega = 2 * Math.PI * hz / rate, alpha = Math.sin(omega) / (2 * q)
  const b = alpha / (1 + alpha), c = 2 * Math.cos(omega) / (1 + alpha), d = (alpha - 1) / (1 + alpha)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, power = 0
  for (let i = Math.max(0, start - 480); i < end; i++) {
    let x = ch[i]
    for (const other of others) x -= other[i]
    const y = b * (x - x2) + c * y1 + d * y2
    x2 = x1; x1 = x; y2 = y1; y1 = y
    if (i >= start) power += y * y
  }
  return 10 * Math.log10(Math.max(1e-14, power / (end - start)))
}
function margins(buffer, log, groups) {
  const bands = { hidden: [3500, 3.2, .08], enemy: [3500, 3.2, .08], confirm: [2450, 1.8, .048],
    shield: [1300, 5, .127], valve: [840, 3, .16], ready: [680, 1.6, .11],
    down: [1620, 3, .14], station: [840, 3, .17], charge: [130, 1, .18],
    gate: [150, 1, .19], horn: [160, 1, .4], winch: [480, 1, .15], dish: [426, 4, .25] }
  for (const event of log) {
    if (!event.group) continue
    function measure(hz, q, duration, offset = 0) {
      const start = Math.round((event.at + offset) * rate)
      const end = Math.min(buffer.length, start + Math.round(duration * rate))
      return [0, 1].map(ear => {
        const stem = group => buffer.getChannelData(4 + groups.indexOf(group) * 2 + ear)
        const db = energy(stem(event.group), [], start, end, hz, q)
        // A rival who steps beside you may cover a gate far away. Nothing else may.
        const apart = event.group === 'gate' ? ['gate', 'enemy'] : [event.group]
        const rest = energy(buffer.getChannelData(2 + ear), apart.map(stem), start, end, hz, q)
        return { db, margin: db - rest }
      })
    }
    // The last five points raise the warning by 19%. The shutter's air
    // attack and the settling light belong to two separate frequency bands.
    if (event.group === 'clock') event.ears = measure((event.id === 'last' ? 1020 : 381) * (event.pitch ?? 1), 4, .11)
    else if (event.id === 'gate.fall') event.ears = measure(468, 3, .7, .35)
    else if (event.id === 'gate.rise') event.ears = measure(236, 4, .5, .33)
    else event.ears = measure(...bands[event.group])
    if (event.group === 'down') event.settle = measure(426, 5, .2, .085)
  }
}

let result
export function chunk(offset) {
  const bytes = new Uint8Array(result.buffer, offset, Math.min(1024 * 1024, result.byteLength - offset))
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}
export async function render({ scene, seconds, frames, mapId }) {
  const machines = mapId === 'machines', detailed = !!frames || machines, log = []
  const desert = scene === 'heliostat' || mapId === 'heliostat', decks = mapId === 'counterweight' || (machines && !scene.startsWith('gate'))
  const map = decks ? counterweight : desert ? heliostat : sluice
  // Keep the entire match continuous. A smaller stem set limits the
  // offline buffer to 12 channels for the long recording.
  const groups = machines ? ['enemy', 'gate', 'winch', 'horn'] : scene === 'whole' ? ['hidden', 'enemy', 'charge', 'shield'] :
    common.concat(desert ? ['down', 'station', 'clock', 'dish'] : ['valve'])
  const ctx = new OfflineAudioContext(detailed ? 4 + 2 * groups.length : 2, Math.round(seconds * rate), rate)
  meters(ctx, log, detailed, groups, desert)
  const space = new Space(map.level), line = createTrace()
  const audio = createAudio(load('core'), { context: ctx, mapLoad: load(map.id),
    map, level: map.level, machine: () => space.machine,
    // For an engine from before the echo.
    trace: (a, b) => space.ray(line, a.x, a.y, a.z, b.x, b.y, b.z, Blocks.sight).t < 1 })
  await audio.ready
  console.log(scene, 'banks ready')
  const hearing = createHearing(audio)
  const team = scene === 'gateAway' || scene === 'reverse' ? 1 : 0
  const place = detailed || ['tour', 'still', 'heliostat', 'sluice', 'end', 'victory'].includes(scene) ?
    (decks ? tower : desert ? sun : hall)(audio, map.level, team) : null
  const rules = map.rules({ settings: {}, slots: 8, level: map.level, random: () => .23 })
  const items = map.level.items.map(({ at: [x, y, z] }) => ({ x, y, z }))
  const origin = { x: 0, y: 1.62, z: 0 }
  const foe = { x: 4, y: 0, z: -3, slot: 1, alive: true }
  const self = { x: 0, y: 0, z: 0, slot: 0, alive: true, grounded: true, vx: 3.8, vz: 0, water: 0, surface: 'stone' }
  const machinery = machines && machineScene(scene, audio, rules, space.machine, place, self, dt)
  let countdown = Infinity, start = 0, ended = false
  const stops = Object.values(places[map.id])
  /** Six seconds in every place: three own shots, a rival who walks by, one shot nearby and one behind a wall or far away. */
  function visit(n) {
    const { ear, near, far = near } = stops[Math.floor(n / 180)], t = n % 180
    if ([15, 18, 21].includes(t)) audio.play('riveter.fire', { owner: 0 })
    if (t >= 60 && t < 120 && t % 9 === 0) audio.play('step.concrete', { owner: 1, position: { x: near.x + (t - 90) * .06, y: near.y - 1, z: near.z } })
    if (t === 126) audio.play('breaker.fire', { owner: 2, position: near })
    if (t === 153) audio.play('breaker.fire', { owner: 3, position: far })
    Object.assign(self, { x: ear.x, y: ear.y - 1.62, z: ear.z, vx: 0 })
    audio.listener(ear, ear.yaw * Math.PI / 180, 0)
  }
  function frame(n) {
    if (machinery) return machinery(n)
    if (frames) {
      const f = frames[n], r = f.runners[0]
      Object.assign(space.machine, f.machine)
      const view = { ...f, dt, self: r }, ears = { ...f, items, self: 0, body: r, ear: { x: r.x, y: r.y + r.eye, z: r.z } }
      // In the order of the game: the ears turn first.
      audio.listener({ x: r.x, y: r.y + r.eye, z: r.z }, r.yaw * ANGLE, r.pitch * ANGLE, { x: r.vx, y: r.vy, z: r.vz })
      for (const cue of f.cues) {
        if (hearing.cue) hearing.cue(cue, ears)
        else audio.play(cue.id, { position: cue })
      }
      for (const e of f.events) hearing.hear(e, ears)
      for (const e of f.events) place.event(e, view)
      if (scene === 'whole' || scene === 'opening') {
        if (start !== f.liveFrom) { start = f.liveFrom; countdown = Infinity }
        const left = Math.ceil((start - f.tick) / TICK)
        if (left < countdown && left <= 3 && left > 0) audio.play('countdown')
        if (left <= 0 && countdown > 0 && countdown !== Infinity) audio.play('start')
        countdown = left
        if (!ended && f.phase === 'over') {
          ended = true
          const winner = f.outcome?.winner
          audio.play(winner == null ? 'draw' : winner === 0 ? 'won' : 'lostRound')
        }
      }
      // The unaltered minute rarely reaches the time and score warnings.
      // Exercise those separately over the same opening twelve seconds.
      if (scene === 'deadline' && n % 90 === 30) {
        const i = Math.floor(n / 90), [x, y, z] = map.level.marks['station/throat'].at
        place.event({ type: 'map', name: ['time', 'last', 'last', 'overtime'][i],
          slot: -1, value: [30, 10, 5, 90][i], x, y, z }, view)
      }
      place.update(view)
      audio.state({ health: r.alive ? r.health : 0, shield: r.shield, water: r.water,
        shieldReturning: returning(r), ramReady: !r.ramWait })
      hearing.frame(ears, dt)
      return
    }
    if (scene === 'tour') visit(n)
    else if (scene === 'still') {
      // Nothing but the map itself, 12 s in every place.
      const { ear } = stops[Math.floor(n / 360)]
      Object.assign(self, { x: ear.x, y: ear.y - 1.62, z: ear.z, vx: 0 })
      audio.listener(ear, ear.yaw * Math.PI / 180, 0)
    }
    else audio.listener(origin, 0, 0)
    if (scene === 'duel' && n % 4 === 1) {
      audio.play('riveter.fire', { owner: 0 })
      audio.play('impact.iron', { position: foe, owner: 0 })
    }
    if (scene === 'duel' && n % 4 === 3) audio.play('riveter.fire', { owner: 1, position: foe })
    if (scene === 'arc') {
      if (n % 51 < 33 && n % 2 === 0) hearing.hear({ slot: 1, type: 'fire', tool: 2, alt: false }, { self: 0, runners: [foe] })
      if (n % 51 === 37) hearing.hear({ slot: 1, type: 'fire', tool: 2, alt: false }, { self: 0, runners: [foe] })
      hearing.frame({ self: 0, runners: [foe] }, dt)
    }
    if (scene === 'countdown' && n % 30 === 3 && n <= 93) audio.play(n === 93 ? 'start' : 'countdown')
    if (scene === 'land' && n < 288 && n % 24 === 3) {
      const i = Math.floor(n / 24)
      hearing.hear({ slot: +(i >= 6), type: 'land', speed: Math.sqrt(2 * move.gravity * (1 + i % 6)), surface: 'concrete' },
        { self: 0, runners: [self, foe] })
    }
    if (scene === 'wall' && n < 144 && n % 18 === 3) {
      const i = Math.floor(n / 18), d = 4 + 8 * (i % 4), a = (i < 4 ? -1 : 1) * Math.PI / 4
      const cue = { id: 'step.concrete', x: Math.sin(a) * d, y: .4, z: -Math.cos(a) * d }
      if (hearing.cue) hearing.cue(cue, { self: 0, ear: origin, runners: [] })
      else audio.play(cue.id, { position: cue })
    }
    if (!place) return
    const tick = n * 4
    rules.machine(tick, space.machine)
    const view = { tick, dt, state: rules.state, teamPoints: rules.teamPoints, points: rules.points,
      machine: space.machine, self, phase: 'live' }
    if (scene === 'end' || scene === 'victory') {
      if (n === 10) place.event({ type: 'map', name: 'flood', value: 90, ...foe }, view)
      if (n < 83 && n % 4 === 1) audio.play('riveter.fire', { owner: 1, position: foe })
      if (n >= 90) view.phase = 'over'
      if (n === 90) {
        const won = scene === 'victory'
        place.event({ type: 'map', name: 'horn', value: won ? 0 : 1, ...foe }, view)
        audio.play(won ? 'won' : 'lostRound')
      }
    } else if (scene !== 'tour' && scene !== 'still') {
      self.x = (desert ? -2 : -12) + n * dt * self.vx
      origin.z = self.z = desert ? 11 : 0
      origin.x = self.x
      hearing.frame({ self: 0, runners: [self] }, dt)
    }
    place.update(view)
  }
  frame(0)
  let next = ctx.suspend(dt)
  const done = ctx.startRendering()
  const count = Math.round(seconds * 30)
  for (let i = 1; i < count; i++) {
    await next
    frame(i)
    if (i + 1 < count) next = ctx.suspend((i + 1) * dt)
    await ctx.resume()
  }
  const buffer = await done
  hearing.dispose()
  place?.dispose()
  audio.dispose()
  if (detailed) margins(buffer, log, groups)
  result = new Float32Array(buffer.length * 2)
  for (let ear = 0; ear < 2; ear++) {
    const ch = buffer.getChannelData(ear)
    for (let i = 0; i < ch.length; i++) result[i * 2 + ear] = ch[i]
  }
  return { log, bytes: result.byteLength }
}
