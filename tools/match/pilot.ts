// Plays a seat like a person: a bot decides in the authority, the page turns that into mouse and key events.
// So films show the real client, with prediction, delay and everything a player sees.
import { createBots, type NavData, type Skill } from '../../src/bots/index.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Button } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'

/** Mouse counts to the right and down, the keys that are down, and one key to tap. */
export interface Hand { move: [number, number]; keys: string[]; tap: string | null }

const buttons: [number, string][] = [
  [Button.jump, 'Space'], [Button.slide, 'ShiftLeft'], [Button.fire, 'Mouse0'], [Button.alt, 'Mouse2'], [Button.ram, 'KeyE'], [Button.charge, 'KeyG'],
]
const COUNT = ANGLE_STEPS / 360 * 0.022
const wrap = (angle: number) => angle - Math.round(angle / ANGLE_STEPS) * ANGLE_STEPS

/** `lag` is the number of steps between a movement here and its arrival in the world. */
export function createPilot(world: World, slot: number, skill: Skill, nav: NavData, lag: number): () => Hand {
  const bots = createBots(world, { slots: [slot], skill, nav, random: createRandom(slot + 77) })
  const r = world.runners[slot]
  const wanted: [number, number][] = []
  let last: [number, number] | null = null, x = 0, y = 0
  return () => {
    const cmd = bots.command(slot)
    if (!r.alive) { last = null; wanted.length = 0; return { move: [0, 0], keys: [], tap: null } }
    const now: [number, number] = [cmd.yaw, cmd.pitch]
    if (last) { x -= wrap(now[0] - last[0]) / COUNT; y -= (now[1] - last[1]) / COUNT }
    last = now
    wanted.push(now)
    if (wanted.length > lag) {
      // Whatever got lost on the way is corrected gently.
      const [yaw, pitch] = wanted.shift()!
      x -= wrap(yaw - r.yaw) / COUNT * 0.04; y -= (pitch - r.pitch) / COUNT * 0.04
    }
    const move: [number, number] = [Math.round(x), Math.round(y)]
    x -= move[0]; y -= move[1]
    const keys = buttons.filter(([bit]) => cmd.buttons & bit).map(([, code]) => code)
    if (cmd.forward > 0.38) keys.push('KeyW')
    if (cmd.forward < -0.38) keys.push('KeyS')
    if (cmd.right > 0.38) keys.push('KeyD')
    if (cmd.right < -0.38) keys.push('KeyA')
    return { move, keys, tap: cmd.tool >= 0 && cmd.tool !== r.toolNext ? 'Digit' + (cmd.tool + 1) : null }
  }
}
