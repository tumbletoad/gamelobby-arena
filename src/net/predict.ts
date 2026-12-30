import type { Command, GameEvent, Runner } from '../sim/types.ts'
import type { Snapshot } from './snapshot.ts'
import { copyRunner, createRunner, idle } from '../sim/runner.ts'
import { World } from '../sim/world.ts'
import { kinds } from './events.ts'
import type { MapSim } from '../map/contract.ts'
import type { Settings } from 'gamelobby-sdk'

/** One active runner. The same movement, hands, pickup, blast and flight paths run
 * here as on the host. Map decisions, respawns and other players' damage wait. */
export class Prediction extends World {
  readonly self: Runner
  private readonly commands: (Command | null)[]

  constructor(map: MapSim, teams: number[], settings: Settings, slot: number) {
    super(map, { settings, teams, active: teams.map((_, i) => i === slot), random: () => 0 })
    this.self = this.runners[slot]
    this.commands = teams.map(() => null)
    this.rules.step = () => {}
    this.rules.outcome = () => null
    this.rules.rammed = undefined
    this.rules.died = undefined
    this.rules.respawn = undefined
  }

  override spawn() {}
  override hurt(...args: Parameters<World['hurt']>) {
    if (args[0] === args[2]) super.hurt(...args)
  }

  restore(s: Snapshot) {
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
    this.items.forEach((item, i) => { item.wait = s.waits[i] })
    // Keep host IDs disjoint from the temporary IDs used during re-simulation.
    this.projectiles = s.projectiles.map(p => ({ ...p, id: -p.id }))
  }

  run(c: Command) {
    this.commands[this.self.slot] = c
    this.step(this.commands)
    return this.events
  }

  /** Render the fraction of the next step. This branch is discarded before replay. */
  picture(fraction: number, last: Command | undefined) {
    const self = copyRunner(this.self, createRunner(this.self.slot, this.self.team))
    const projectiles = this.projectiles.map(p => ({ ...p }))
    const items = this.items.map(i => ({ ...i }))
    const tick = this.tick + fraction
    if (fraction) {
      this.run(last ?? idle(-1, self.yaw, self.pitch, tick))
      if (self.alive && this.self.alive) {
        for (const k of ['x', 'y', 'z', 'eye'] as const) self[k] += (this.self[k] - self[k]) * fraction
      }
      for (let i = 0; i < projectiles.length; i++) {
        const p = projectiles[i], next = this.projectiles[i]
        if (p.id === next?.id) {
          for (const k of ['x', 'y', 'z'] as const) p[k] += (next[k] - p[k]) * fraction
        }
      }
      this.rules.machine(tick, this.space.machine)
    }
    for (const p of projectiles) {
      // One command can throw a charge and fire nine fragments. Keep the same
      // sound/visual handle when a predicted launch gets its authoritative ID.
      p.id = p.owner === self.slot && p.seq >= 0 ? -(1 + p.seq * 64 + kinds.indexOf(p.kind) * 10 + p.index) : -p.id
    }
    return { self, projectiles, items, tick, space: this.space, machine: this.space.machine }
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
