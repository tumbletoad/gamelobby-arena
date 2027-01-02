import type { Sign } from '../../src/map/view.ts'
import { deck, wheel } from './plan.ts'
import { createScenery } from './scenery.ts'
import { sim } from './sim.ts'
import { createMachineSound } from './sound/index.ts'

arena({
  sim,
  async view(kit) {
    const scenery = await createScenery(kit), sound = createMachineSound(kit.audio), yellow = '#ffd02e'
    const sign: Sign = { x: wheel.at[0], y: wheel.at[1] + 1.05, z: wheel.at[2], color: yellow, full: false, text: 'Targets' }
    /** How fast the shaft turns. It needs a moment to get going and to stop. */
    let speed = 0
    return {
      goal: 'Targets never fight back. {ram} on the yellow wheel makes the targets walk or stand',
      earns: 'Every tool comes back at once. The plate at the ledge shows how to kick off a wall',
      signs: [sign],
      prompt: (_, { state }) => state.walk ? 'Hold the targets still' : 'Make the targets walk',
      update(frame) {
        const { self: { x, y, z }, state: { walk }, dt } = frame
        speed += Math.max(-dt * 2, Math.min(dt * 2, walk - speed))
        sign.full = walk === 1
        scenery.turn(dt * 3 * speed)
        sound.update(speed, x > deck.west && z < deck.south && y < deck.height - 1 ? 'hall' : 'open')
      },
      event: sound.event,
      dispose: sound.dispose,
    }
  },
})
