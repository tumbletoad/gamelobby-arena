import type { Vec } from '../sim/math.ts'
import type { SoundCue } from '../net/cues.ts'
import { steps } from '../sim/tuning.ts'
import type { Surface } from '../sim/solids.ts'
import { Button, Tool, toolNames, type GameEvent, type Projectile, type Runner } from '../sim/types.ts'
import type { ArenaAudio, Loop, Params } from './engine.ts'

type HeardRunner = Pick<Runner, 'slot' | 'alive' | 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' |
  'grounded' | 'sliding' | 'water' | 'tether'> & {
    surface?: Surface | null
    team?: number
    tool?: number
    held?: number
  }

export interface HearingView {
  self: number
  body?: Pick<Runner, 'alive' | 'team' | 'tool' | 'ready' | 'ammo' | 'toolWait'>
  runners: readonly HeardRunner[]
  items?: readonly Vec[]
  projectiles?: readonly Projectile[]
}

interface Stride {
  x: number
  z: number
  distance: number
  right: boolean
  last: number
  beamLeft: number
  beam?: Loop
  tether?: Loop
  zoom: boolean
  detonating: boolean
}

export function hitPitch(amount: number) {
  return amount < 25 ? .86 : amount < 60 ? 1.07 : 1.34
}
export function landingGain(speed: number, own: boolean) {
  const load = Math.min(1, Math.max(0, speed) / 16)
  return (.13 + .97 * load ** 1.32) * (own ? .72 : 1)
}

const surface = (r?: HeardRunner) => r?.water ? 'water' : r?.surface ?? 'concrete'
const none: readonly Projectile[] = []
function anchor(r: HeardRunner, lift: number) {
  return { x: r.x, y: r.y + lift, z: r.z }
}

/** Call hear for each new prediction or authoritative event, then frame once per picture. */
export function createHearing(audio: Pick<ArenaAudio, 'play' | 'loop'>) {
  const strides = new Map<number, Stride>()
  const flights = new Map<number, { sound: Loop; last: number }>()
  const glimpses: { sound: Loop; left: number; at: SoundCue }[] = []
  const velocity = { x: 0, y: 0, z: 0 }
  const hand = { x: 0, y: 0, z: 0 }
  const moving: Params = { velocity }
  const runnerLoop: Params = {}
  let sequence = 0, damage = 0, head = false, rush: Loop | undefined
  const wind = { gain: 1, pitch: 1 }
  let lastTool = -1, lastWait = 0
  let splashAge = Infinity
  const struck: number[] = [], bounced: number[] = []

  function cue(at: SoundCue) {
    // The host has already tested visibility. A rounded point may be on
    // either side of the wall. Never trace it to infer a clearer path.
    const params = { position: at, obscured: true, gain: at.id === 'shield.break' ? .76 : 1 }
    if (at.id === 'arc.fire') {
      // Repeated damage ticks belong to one discharge. Keep only the
      // coarsely located beam alive while reports continue.
      const beam = glimpses.find(g => g.at.id === at.id && Math.hypot(g.at.x - at.x, g.at.z - at.z) < 5)
      if (beam) { beam.left = .126; return }
      glimpses.push({ sound: audio.loop('beam', params), left: .126, at })
      audio.play(at.id, params)
    } else if (at.id.startsWith('fly.') || at.id === 'tether') {
      glimpses.push({ sound: audio.loop(at.id, params), left: .24, at })
    } else audio.play(at.id, params)
  }

  function stride(slot: number) {
    let state = strides.get(slot)
    if (!state) {
      state = { x: 0, z: 0, distance: 0, right: false, last: -1, beamLeft: 0, zoom: false, detonating: false }
      strides.set(slot, state)
    }
    return state
  }
  function hear(event: GameEvent, view: HearingView) {
    const owner = event.slot, own = owner === view.self
    const runner = view.runners.find(r => r.slot === owner)
    const foot = event.type === 'land' || event.type === 'slide' || event.type === 'kick' || event.type === 'jump'
    const position = own || !runner ? undefined : anchor(runner, foot ? .14 : 1.12)
    const at = { owner, position }
    switch (event.type) {
      case 'fire': {
        if (event.tool === Tool.arc && !event.alt) {
          const s = stride(owner)
          s.beamLeft = .126
          if (s.beam) break
          s.beam = audio.loop('beam', at)
        }
        audio.play(toolNames[event.tool] + (event.alt ? '.alt' : '.fire'), at)
        break
      }
      case 'swap': case 'dry':
        audio.play(toolNames[event.tool] + (event.type === 'swap' ? '.raise' : '.dry'), at)
        break
      case 'shot':
        if (event.surface) audio.play('impact.' + event.surface, {
          owner, gain: event.tool === Tool.arc ? .33 : .79,
          position: { x: event.tx, y: event.ty, z: event.tz },
        })
        break
      case 'impact': case 'bounce': {
        let weight = 1
        if (event.type === 'bounce') {
          // A charge spinning against the floor loses energy. Keep the
          // first bounce of another thrower distinct in the same room.
          if (event.kind === 'charge') {
            if (event.tick - bounced[owner] < steps(.16)) weight = .48
            bounced[owner] = event.tick
          }
          audio.play('bounce.' + event.kind, { position: event, owner, gain: weight })
        }
        if (event.surface) audio.play('impact.' + event.surface, { position: event, owner, gain: .57 * weight })
        break
      }
      case 'explode': audio.play('explode.' + event.kind, { position: event, owner }); break
      case 'hit': {
        if (event.attacker === view.self && !own) {
          // A Breaker volley can produce nine events in a single simulation step.
          damage += event.amount
          head ||= event.head
        }
        // Rupture has its own full impact. Leave it space and reduce the
        // accumulated attack of automatic fire on the same runner.
        const weight = event.broke ? .33 : event.tick - struck[owner] < steps(.105) ? .69 : 1
        struck[owner] = event.tick
        audio.play(event.shield ? 'shield.hit' : 'armour', {
          owner, position: own ? undefined : event, gain: (own ? 1 : .62) * weight,
        })
        break
      }
      case 'shield-break': audio.play('shield.break', { ...at, gain: own ? 1 : .76 }); break
      case 'shield-return': audio.play('shield.return', at); break
      case 'death':
        if (event.attacker === view.self && !own) {
          const run = Math.min(5, Math.max(0, event.run - 1))
          audio.play('eliminate', { pitch: 1 + .064 * run, gain: .74 + .052 * run })
          if (event.feat) audio.play('feat.' + event.feat)
        }
        if (own || runner) audio.play('death', at)
        break
      case 'splash':
        // Keep the first water entry emphatic. A runner repeatedly
        // crossing the surface displaces already moving water.
        audio.play('splash', { ...at, gain: own ? (splashAge < .84 ? .52 : .8) : 1 })
        if (own) splashAge = 0
        break
      case 'jump': case 'spawn': case 'throw': audio.play(event.type, at); break
      case 'land':
        audio.play('land.' + (runner?.water ? 'water' : event.surface ?? surface(runner)),
          { ...at, gain: landingGain(event.speed, own) })
        break
      case 'slide': case 'kick': audio.play(event.type + '.' + surface(runner), at); break
      case 'step': break // Stair correction. Footfalls come from distance below.
      case 'ram': audio.play('ram.' + event.on, at); break
      case 'tether': audio.play(event.on ? 'arc.alt' : 'release', at); break
      case 'pickup': audio.play('pickup.' + event.kind, at); break
      case 'return': audio.play('return.' + event.kind, { position: view.items?.[event.item], owner: event.item }); break
      case 'map': break // The map's createMachineSound handles these.
    }
  }

  function frame(view: HearingView, dt: number) {
    splashAge += dt
    // The pawl seats 100 ms into its sample. Follow the actual cooldown,
    // including the last frame before continuous fire resets it.
    const body = view.body
    const tool = body?.alive ? body.tool : -1
    const wait = body?.ready[tool] ?? 0
    if (body && tool === lastTool && (tool === Tool.breaker || tool === Tool.piledriver || tool === Tool.plumbline) &&
        !body.toolWait && body.ammo[tool] > 0 && lastWait > steps(.1) && wait <= steps(.1) && wait > 0) {
      audio.play(toolNames[tool] + '.ready', { pitch: Math.min(1.33, steps(.1) / wait) })
    }
    lastTool = tool
    lastWait = wait
    for (let i = glimpses.length - 1; i >= 0; i--) {
      const g = glimpses[i], a = g.at
      g.left -= dt
      if (g.left <= 0 || view.projectiles?.some(p => a.id === 'fly.' + p.kind &&
          Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z) < 6)) {
        g.sound.stop()
        glimpses.splice(i, 1)
      }
    }
    if (damage > 0) {
      audio.play(head ? 'head' : 'confirm', { pitch: hitPitch(damage) })
      damage = 0
      head = false
    }
    sequence++
    let fast = 0
    for (const r of view.runners) {
      if (!r.alive) continue
      const s = stride(r.slot)
      const own = r.slot === view.self
      const speed = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
      const swim = r.water >= 2
      if (own && !swim) fast = speed
      if (s.last === sequence - 1 && (swim || r.grounded) && !r.sliding && speed > .6) {
        const distance = Math.hypot(r.x - s.x, r.z - s.z)
        const step = swim ? 2.67 : own ? (s.right ? 1.94 : 1.8) : 1.87
        // Discard teleports and large prediction corrections.
        if (distance <= speed * dt * 2 + .43) s.distance += distance
        if (s.distance >= step) {
          s.distance %= step
          s.right = !s.right
          const id = swim ? 'swim' : r.water ? 'wade' : 'step.' + surface(r)
          const ally = r.team !== undefined && r.team >= 0 && r.team === body?.team
          audio.play(id, { position: own ? undefined : anchor(r, .14), owner: r.slot,
            gain: own ? (s.right ? .42 : .36) : ally ? .51 : 1.15,
            pitch: .94 + Math.min(.13, speed * .008) + (own && !swim ? (s.right ? -.024 : .017) : 0) })
        }
      } else s.distance = 0
      s.last = sequence
      s.x = r.x
      s.z = r.z
      runnerLoop.owner = r.slot
      hand.x = r.x; hand.y = r.y + 1.12; hand.z = r.z
      runnerLoop.position = own ? undefined : hand
      s.beamLeft -= dt
      if (s.beam && s.beamLeft <= 0) { s.beam.stop(); s.beam = undefined }
      else s.beam?.update(runnerLoop)
      if (r.tether) {
        s.tether ??= audio.loop('tether', runnerLoop)
        s.tether.update(runnerLoop)
      } else if (s.tether) { s.tether.stop(); s.tether = undefined }
      if (own) {
        const alt = !!((r.held ?? 0) & Button.alt)
        const zoom = alt && r.tool === Tool.plumbline
        if (zoom && !s.zoom) audio.play('plumbline.alt')
        s.zoom = zoom
        const remote = alt && r.tool === Tool.piledriver
        if (remote && !s.detonating) audio.play('piledriver.alt')
        s.detonating = remote
      }
    }
    for (const [slot, s] of strides) if (s.last !== sequence) {
      s.tether?.stop()
      s.beam?.stop()
      strides.delete(slot)
    }
    if (fast > 11) {
      wind.gain = Math.min(1, (fast - 11) / 5)
      wind.pitch = .8 + (fast - 11) * .058
      rush ??= audio.loop('rush', wind)
      rush.update(wind)
    } else if (rush) { rush.stop(); rush = undefined }

    for (const p of view.projectiles ?? none) {
      // The centre fragment represents a whole fan until it collides.
      if (p.stuck !== -1 || (p.kind === 'fragment' && p.index !== 0)) continue
      moving.position = p
      moving.owner = p.owner
      velocity.x = p.vx; velocity.y = p.vy; velocity.z = p.vz
      let f = flights.get(p.id)
      if (!f) {
        f = { sound: audio.loop('fly.' + p.kind, moving), last: sequence }
        flights.set(p.id, f)
      }
      f.last = sequence
      f.sound.update(moving)
    }
    for (const [id, f] of flights) if (f.last !== sequence) {
      f.sound.stop()
      flights.delete(id)
    }
  }

  function dispose() {
    for (const g of glimpses) g.sound.stop()
    glimpses.length = 0
    for (const s of strides.values()) { s.tether?.stop(); s.beam?.stop() }
    for (const f of flights.values()) f.sound.stop()
    strides.clear()
    flights.clear()
    rush?.stop()
  }
  return { hear, cue, frame, dispose }
}
