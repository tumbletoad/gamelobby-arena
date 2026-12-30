import type { AuthorityFactory, Match } from 'gamelobby-sdk'
import type { MapSim } from './map/contract.ts'
import { ArenaAuthority } from './net/authority.ts'
import { scriptedClient } from './net/headless.ts'
import { createBots, type NavData } from './bots/index.ts'
import { sim as sluice } from '../maps/sluice/sim.ts'
import { sim as heliostat } from '../maps/heliostat/sim.ts'
import sluiceNav from '../maps/sluice/generated/nav.json' with { type: 'json' }
import heliostatNav from '../maps/heliostat/generated/nav.json' with { type: 'json' }

/** Only the host needs the navigation data. Keep it out of the map packages. */
const maps = new Map<string, { sim: MapSim; nav: NavData }>([
  [sluice.id, { sim: sluice, nav: sluiceNav }],
  [heliostat.id, { sim: heliostat, nav: heliostatNav }],
])

function simulation(match: Match) {
  const map = maps.get(match.mapId)
  if (!map) throw new RangeError('Unknown map')
  return map
}

export const createAuthority: AuthorityFactory = (match, output) => {
  const { sim, nav } = simulation(match)
  return new ArenaAuthority(sim, match, output, (world, options) => createBots(world, { ...options, nav }))
}

export function createHeadlessClient(match: Match, selfId: string, send: (payload: Uint8Array) => void) {
  return scriptedClient({ map: simulation(match).sim, match, selfId, send })
}

/** For test drivers, so they read the messages of exactly this build. */
export { unpackInput } from './net/commands.ts'
export { Button } from './sim/types.ts'
