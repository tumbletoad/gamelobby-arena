import type { Vec } from '../sim/math.ts'
import type { Surface } from '../sim/solids.ts'
import { Button, Tool, toolNames, type GameEvent, type Projectile, type Runner } from '../sim/types.ts'
import type { ArenaAudio, Loop, Params } from './engine.ts'

type HeardRunner = Pick<Runner, 'slot' | 'alive' | 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' |
  'grounded' | 'sliding' | 'water' | 'tether'> & {
    surface?: Surface | null
    tool?: number
    held?: number
  }

export interface HearingView {
  self: number
  runners: readonly HeardRunner[]
  items?: readonly Vec[]
  projectiles?: readonly Projectile[]
}

interface Stride {
  x: number
  z: number
  distance: number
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

const surface = (r?: HeardRunner) => r?.water ? 'water' : r?.surface ?? 'concrete'
const none: readonly Projectile[] = []
function anchor(r: HeardRunner, lift: number) {
  return { x: r.x, y: r.y + lift, z: r.z }
}

/** Call hear for each new prediction or authoritative event, then frame once per picture. */
export function createHearing(audio: Pick<ArenaAudio, 'play' | 'loop'>) {
  const strides = new Map<number, Stride>()
  const flights = new Map<number, { sound: Loop; last: number }>()
  const velocity = { x: 0, y: 0, z: 0 }
  const hand = { x: 0, y: 0, z: 0 }
  const moving: Params = { velocity }
  const runnerLoop: Params = {}
  let sequence = 0, damage = 0, head = false, rush: Loop | undefined
  const wind = { gain: 1, pitch: 1 }

  function stride(slot: number) {
    let state = strides.get(slot)
    if (!state) {
      state = { x: 0, z: 0, distance: 0, last: -1, beamLeft: 0, zoom: false, detonating: false }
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
      case 'impact': case 'bounce':
        if (event.type === 'bounce') audio.play('bounce.' + event.kind, { position: event, owner })
        if (event.surface) audio.play('impact.' + event.surface, { position: event, owner, gain: .57 })
        break
      case 'explode': audio.play('explode.' + event.kind, { position: event, owner }); break
      case 'hit':
        if (event.attacker === view.self && !own) {
          // A Breaker volley can produce nine events in a single simulation step.
          damage += event.amount
          head ||= event.head
        }
        audio.play(event.shield ? 'shield.hit' : 'armour', { owner, position: own ? undefined : event, gain: own ? 1 : .62 })
        break
      case 'shield-break': audio.play('shield.break', at); break
      case 'shield-return': audio.play('shield.return', at); break
      case 'death':
        if (event.attacker === view.self && !own) audio.play('eliminate')
        audio.play('death', at)
        break
      case 'jump': case 'splash': case 'spawn': case 'throw': audio.play(event.type, at); break
      case 'land':
        audio.play('land.' + (runner?.water ? 'water' : event.surface ?? surface(runner)),
          { ...at, gain: Math.max(.31, Math.min(1.13, event.speed / 9)) })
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
        const step = swim ? 2.67 : 1.87
        // Discard teleports and large prediction corrections.
        if (distance <= speed * dt * 2 + .43) s.distance += distance
        if (s.distance >= step) {
          s.distance %= step
          const id = swim ? 'swim' : r.water ? 'wade' : 'step.' + surface(r)
          audio.play(id, { position: own ? undefined : anchor(r, .14), owner: r.slot, gain: own ? .39 : 1, pitch: .94 + Math.min(.13, speed * .008) })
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
    for (const s of strides.values()) { s.tether?.stop(); s.beam?.stop() }
    for (const f of flights.values()) f.sound.stop()
    strides.clear()
    flights.clear()
    rush?.stop()
  }
  return { hear, frame, dispose }
}
