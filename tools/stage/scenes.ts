// Scenes that belong to the stage and never ship.
import type { Engine, View } from '../../src/render/engine.ts'
import { corner } from './corner.ts'
import { effects } from './effects.ts'
import { greybox } from './greybox.ts'
import { hooks } from './hooks.ts'
import { place } from './place.ts'
import { runner, runnerFilm, runnerYard } from '../forge/runner/stage.ts'
import { yard } from '../forge/yard/stage.ts'

export interface StageScene {
  cameras: Record<string, View>
  update?(time: number, dt: number): void
}
export const scenes: Record<string, (engine: Engine) => Promise<StageScene>> = { corner, effects, greybox, hooks, place, runner, runnerFilm, runnerYard, yard }
