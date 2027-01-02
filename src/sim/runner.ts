import { body, energy, ram, tools, vitals } from './tuning.ts'
import { Button, type Command, type Runner } from './types.ts'

export const TOOLS = 5

export function createRunner(slot: number, team: number): Runner {
  return {
    slot, team, alive: false,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
    low: false, lowRest: 0, eye: body.eye, grounded: false, ride: -1, water: 0, sliding: false, slideRest: 0, loose: 0, airborne: 0, jumped: false, landRest: 0, energy: energy.full, spent: 0, hop: 0,
    kicks: 0, kickX: 0, kickZ: 0, held: 0, blocked: 0, ramWait: 0, ramQueued: false, setOff: false,
    tether: false, tetherX: 0, tetherY: 0, tetherZ: 0,
    health: 0, shield: 0, shieldWait: 0, safeLeft: 0,
    tool: 0, toolNext: 0, toolWait: 0, ready: [0, 0, 0, 0, 0], toolAltWait: 0, owned: 1, ammo: [0, 0, 0, 0, 0],
    charges: 0, chargeWait: 0, respawnLeft: 0,
  }
}

/** The one starting kit, the same for everybody in every life. */
export function equip(r: Runner): void {
  const { slot, team, held } = r
  Object.assign(r, createRunner(slot, team), {
    alive: true, held, health: vitals.health, shield: vitals.shield, safeLeft: vitals.safe, charges: tools.charge.carry,
    blocked: held & (Button.fire | Button.alt | Button.ram | Button.charge),
  })
}

export function copyRunner(from: Runner, to: Runner): Runner {
  const { ready, ammo } = to
  Object.assign(to, from)
  to.ready = ready; to.ammo = ammo
  for (let i = 0; i < TOOLS; i++) { ready[i] = from.ready[i]; ammo[i] = from.ammo[i] }
  return to
}

export const idle = (seq: number, yaw = 0, pitch = 0, view = 0): Command =>
  ({ seq, yaw, pitch, forward: 0, right: 0, buttons: 0, tool: -1, view })

/** Whether the shield fills now. */
export const returning = (r: Pick<Runner, 'shield' | 'shieldWait'>): boolean => r.shieldWait === 0 && r.shield < vitals.shield

/** 1 when the Ram is ready, rising from 0 after use. */
export const ramReady = (r: Runner) => 1 - r.ramWait / ram.wait
