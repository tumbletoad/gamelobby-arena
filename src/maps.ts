// Written by tools/maps.mjs from the folders in maps/.
import type { MapSim } from './map/contract.ts'
import type { NavData } from './bots/index.ts'
import { sim as sluiceSim } from '../maps/sluice/sim.ts'
import sluiceNav from '../maps/sluice/generated/nav.json' with { type: 'json' }
import { sim as heliostatSim } from '../maps/heliostat/sim.ts'
import heliostatNav from '../maps/heliostat/generated/nav.json' with { type: 'json' }
import { sim as counterweightSim } from '../maps/counterweight/sim.ts'
import counterweightNav from '../maps/counterweight/generated/nav.json' with { type: 'json' }
import { sim as rangeSim } from '../maps/range/sim.ts'
import rangeNav from '../maps/range/generated/nav.json' with { type: 'json' }

/** Only the host needs the navigation data. Keep it out of the map packages. */
export const maps = new Map<string, { sim: MapSim; nav: NavData }>([
  ['sluice', { sim: sluiceSim, nav: sluiceNav }],
  ['heliostat', { sim: heliostatSim, nav: heliostatNav }],
  ['counterweight', { sim: counterweightSim, nav: counterweightNav }],
  ['range', { sim: rangeSim, nav: rangeNav }],
])
