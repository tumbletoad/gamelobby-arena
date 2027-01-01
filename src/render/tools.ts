// Doors for the measuring tools in tools/stage. Nothing sets them in a real game.
import type { Engine } from './engine.ts'

export interface Tools {
  /** Takes every engine that starts. */
  engine?(engine: Engine): void
  /** Takes the light that a map collected, as a file. The map then ignores the file it already has. */
  probes?(file: ArrayBuffer): void
}
export const tools = (): Tools => (globalThis as { arenaTools?: Tools }).arenaTools ?? {}
