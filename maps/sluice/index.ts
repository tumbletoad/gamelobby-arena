import type {} from '../../src/map/view.ts'
import { createPanel } from './panel.ts'
import { scenery } from './scenery.ts'
import { sim } from './sim.ts'
import { createMachineSound } from './sound/index.ts'

arena({
  sim,
  async view(kit) {
    // When only kills count the core says what the round is about, and the water stands still.
    const { still } = kit, place = await scenery(kit), panel = still ? null : createPanel(kit), sound = createMachineSound(kit.audio, kit.level, kit.team, still)
    return {
      goal: panel?.goal, earns: panel?.earns, teamScoreLabel: panel?.teamScoreLabel, signs: panel?.signs, prompt: panel?.prompt,
      update(frame) { place.update(frame); panel?.update(frame); sound.update(frame) },
      event(e, frame) { place.event?.(e, frame); panel?.event(e, frame); sound.event(e, frame) },
      dispose() { place.dispose(); sound.dispose() },
    }
  },
})
