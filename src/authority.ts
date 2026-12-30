import type { AuthorityFactory, Match } from 'gamelobby-sdk'
import type { MapSim } from './map/contract.ts'
import { ArenaAuthority } from './net/authority.ts'
import { scriptedClient } from './net/headless.ts'
import { sim as sluice } from '../maps/sluice/sim.ts'
import { sim as heliostat } from '../maps/heliostat/sim.ts'

const maps = new Map<string, MapSim>([sluice, heliostat].map(map => [map.id, map]))

function simulation(match: Match) {
  const map = maps.get(match.mapId)
  if (!map) throw new RangeError('Unknown map')
  return map
}

export const createAuthority: AuthorityFactory = (match, output) =>
  new ArenaAuthority(simulation(match), match, output)

export function createHeadlessClient(match: Match, selfId: string, send: (payload: Uint8Array) => void) {
  return scriptedClient({ map: simulation(match), match, selfId, send })
}
