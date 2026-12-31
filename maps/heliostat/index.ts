import type {} from '../../src/map/view.ts'
import { createLight } from './light.ts'
import { createPanel } from './panel.ts'
import { scenery } from './scenery.ts'
import { sim } from './sim.ts'
import { createMachineSound } from './sound/index.ts'

arena({
  sim,
  async view(kit) {
    const light = createLight(kit), place = await scenery(kit, light), panel = createPanel(kit), sound = createMachineSound(kit.audio, kit.level, kit.team)
    return {
      goal: panel.goal, earns: panel.earns, signs: panel.signs, prompt: panel.prompt,
      update(frame) { place.update(frame); light.update(frame); panel.update(frame); sound.update(frame) },
      event(e, frame) { place.event?.(e, frame); panel.event(e, frame); sound.event(e, frame) },
      dispose() { place.dispose(); light.dispose(); sound.dispose() },
    }
  },
})
