import type { Command, GameEvent, Projectile, Runner } from '../sim/types.ts'
import type { Snapshot } from './snapshot.ts'
import type { VisibleRunner } from './client.ts'
import { copyRunner, createRunner, idle } from '../sim/runner.ts'
import { World } from '../sim/world.ts'
import { kinds } from './events.ts'
import type { Contacts } from './contacts.ts'
import type { MapSim } from '../map/contract.ts'
import type { Settings } from 'gamelobby-sdk'

// One command can throw a charge and fire nine fragments. Keep one handle
// for each through prediction, contact and authoritative confirmation.
export function handle(p: Pick<Projectile, 'seq' | 'kind' | 'index'>) {
  return -(1 + p.seq * 64 + kinds.indexOf(p.kind) * 10 + p.index)
}

/** Names a pellet of the own shots at its first wall or its second. */
export const pelletKey = (seq: number, index: number, wall: number) => `${seq}:${wall}.${index}`

/** One active runner. The same movement, hands, pickup, blast and flight paths run
 * here as on the host. Map decisions, respawns and other players' damage wait. */
export class Prediction extends World {
  readonly self: Runner
  private readonly commands: (Command | null)[]
  private current!: Snapshot
  private readonly settings: Settings
  private preview?: Prediction
  private contacts?: Contacts
  readonly ramView = new WeakMap<Command, readonly VisibleRunner[]>()

  constructor(map: MapSim, teams: number[], settings: Settings, slot: number) {
    super(map, { settings, teams, active: teams.map((_, i) => i === slot), random: () => 0 })
    this.settings = settings
    this.self = this.runners[slot]
    this.commands = teams.map(() => null)
    this.rules.step = () => {}
    this.rules.outcome = () => null
    this.rules.rammed = undefined
    this.rules.died = undefined
    this.rules.marks = undefined
    this.rules.respawn = undefined
  }

  override spawn() {}
  override hurt(...args: Parameters<World['hurt']>) {
    if (args[0] === args[2]) super.hurt(...args)
  }

  /** The own shield begins to return when the host says so. A hit that is still on its way would put it off, and then nothing may have come back yet. */
  protected override sustain(r: Runner) { if (r.shieldWait !== 1) super.sustain(r) }

  /** Expose the picture that caused this press to the shared Ram test only.
   * Other runners never take simulated turns, hits, or pickups here. */
  override shove(r: Runner, cmd: Command, x: number, y: number, z: number) {
    const seen = this.ramView.get(cmd)
    for (const pose of seen ?? this.current.runners) {
      if (pose.slot === r.slot || !pose.alive || this.current.runners[pose.slot].safeLeft ||
          (!seen && !(this.current.visible & (1 << pose.slot)))) continue
      const other = this.runners[pose.slot]
      other.alive = true
      other.x = pose.x; other.y = pose.y; other.z = pose.z; other.low = pose.low; other.eye = pose.eye
    }
    const contact = super.shove(r, { ...cmd, view: this.tick }, x, y, z)
    for (const other of this.runners) if (other !== r && other.alive) {
      const pose = this.current.runners[other.slot]
      other.alive = false
      other.x = pose.x; other.y = pose.y; other.z = pose.z
    }
    return contact
  }

  /** `heard` knows the pellets that were told at a wall, foreseen or by the host. No snapshot carries that. */
  restore(s: Snapshot, heard?: { has(key: string): boolean }) {
    this.current = s
    this.tick = s.tick
    this.liveFrom = s.liveFrom
    this.overAt = s.overAt
    copyRunner(s.runners[this.self.slot], this.self)
    // Rivets travel with their target. Leave remote runners inactive for hits
    // and pickups, but anchor attached rivets to the last verified position.
    for (const p of s.projectiles) if (p.stuck >= 0 && p.stuck !== this.self.slot) {
      const { x, y, z } = s.runners[p.stuck]
      Object.assign(this.runners[p.stuck], { x, y, z })
    }
    Object.assign(this.rules.state, s.state)
    this.rules.machine(this.tick, this.space.machine)
    // Unknown items cannot be collected during speculative movement.
    this.items.forEach((item, i) => { item.wait = s.waits[i] < 0 ? Infinity : s.waits[i] })
    // Keep host IDs disjoint from the temporary IDs used during re-simulation.
    this.projectiles = s.projectiles.map(p => ({ ...p, id: -p.id }))
    if (heard) for (const p of this.projectiles) if (p.kind === 'fragment' && p.owner === this.self.slot && p.seq >= 0) {
      this.told.set(p, Number(heard.has(pelletKey(p.seq, p.index, 0))) + 2 * Number(heard.has(pelletKey(p.seq, p.index, 1))))
    }
  }

  protected override strikes(p: Projectile, x: number, y: number, z: number) {
    // Capture the segment before a wall can remove or bounce the projectile.
    // This is a visual trace only. The simulated flight is never interrupted.
    if (this.contacts && p.owner === this.self.slot && p.seq >= 0 && p.kind !== 'charge') {
      this.contacts.step(p, handle(p), x, y, z)
    }
    return super.strikes(p, x, y, z)
  }

  run(c: Command, contacts?: Contacts) {
    this.contacts = contacts
    this.commands[this.self.slot] = c
    this.step(this.commands)
    return this.events
  }

  /** Never advance the committed state to draw part of the next step. The
   * scratch world also owns the fractional machine used for drawing and rays. */
  private ahead(last?: Command) {
    const p = this.preview ??= new Prediction(this.map, this.runners.map(r => r.team), this.settings, this.self.slot)
    p.current = this.current
    p.tick = this.tick
    p.liveFrom = this.liveFrom
    p.overAt = this.overAt
    copyRunner(this.self, p.self)
    for (const r of this.runners) if (r !== this.self) {
      const other = p.runners[r.slot]
      other.x = r.x; other.y = r.y; other.z = r.z
    }
    Object.assign(p.rules.state, this.rules.state)
    p.rules.machine(p.tick, p.space.machine)
    for (let i = 0; i < p.items.length; i++) p.items[i].wait = this.items[i].wait
    p.projectiles = this.projectiles.map(shot => ({ ...shot }))
    p.run(last ?? idle(-1, p.self.yaw, p.self.pitch, p.tick))
    return p
  }

  picture(fraction: number, last: Command | undefined) {
    const self = copyRunner(this.self, createRunner(this.self.slot, this.self.team))
    const projectiles = this.projectiles.map(p => ({ ...p }))
    const items = this.items.map(i => ({ ...i, wait: i.wait === Infinity ? -1 : i.wait }))
    const tick = this.tick + fraction
    const branch = fraction ? this.ahead(last) : this
    if (fraction) {
      if (self.alive && branch.self.alive) {
        for (const k of ['x', 'y', 'z', 'eye'] as const) self[k] += (branch.self[k] - self[k]) * fraction
        // A stair goes up or down at once. It waits for its event, with which the picture spreads it out.
        for (const e of branch.events) if (e.type === 'step' && e.slot === self.slot) self.y -= e.rise * fraction
      }
      for (let i = 0; i < projectiles.length; i++) {
        const p = projectiles[i], next = branch.projectiles[i]
        if (p.id === next?.id) {
          for (const k of ['x', 'y', 'z'] as const) p[k] += (next[k] - p[k]) * fraction
        }
      }
      branch.rules.machine(tick, branch.space.machine)
    }
    for (const p of projectiles) {
      p.id = p.owner === self.slot && p.seq >= 0 ? handle(p) : -p.id
    }
    return { self, projectiles, items, tick, space: branch.space, machine: branch.space.machine }
  }
}

export function predictionKey(e: GameEvent): string | undefined {
  if (e.seq === undefined) return
  switch (e.type) {
    case 'jump': case 'land': case 'kick': case 'slide': case 'step': case 'splash':
    case 'dry': case 'swap': case 'ram': case 'throw': case 'shot': case 'tether': case 'fire':
      return e.seq + ':' + e.type
    case 'pickup': return e.seq + ':pickup:' + e.item
  }
}
