import type { AuthorityFactory, Match } from 'gamelobby-sdk'
import { ArenaAuthority } from './net/authority.ts'
import { scriptedClient } from './net/headless.ts'
import { motionProbe } from './net/probe.ts'
import { createBots } from './bots/index.ts'
import { simFor } from './map/modes.ts'
import { maps } from './maps.ts'

function simulation(match: Match) {
  const map = maps.get(match.mapId)
  if (!map) throw new RangeError('Unknown map')
  return { sim: simFor(map.sim, match.modeId), nav: map.nav }
}

export const createAuthority: AuthorityFactory = (match, output) => {
  const { sim, nav } = simulation(match)
  return new ArenaAuthority(sim, match, output, (world, options) => createBots(world, { ...options, nav }))
}

export function createHeadlessClient(match: Match, selfId: string, send: (payload: Uint8Array) => void) {
  return scriptedClient({ map: simulation(match).sim, match, selfId, send })
}

/** For test drivers, so they read the messages of exactly this build. */
export function createMotionProbe(match: Match, selfId: string) {
  return motionProbe({ map: simulation(match).sim, match, selfId })
}
export { unpackInput } from './net/commands.ts'
export { Button } from './sim/types.ts'
