// Writes generated/level.json from layout.ts. node maps/sluice/build.ts
import { writeFileSync } from 'node:fs'
import { build } from './layout.ts'

/** Nine decimals keep every plane well inside the skin of the sweep and the file small. */
const compact = (_: string, v: unknown) => typeof v === 'number' ? Math.round(v * 1e9) / 1e9 + 0 : v
const level = build()
writeFileSync(new URL('generated/level.json', import.meta.url), JSON.stringify(level, compact).replaceAll('{"planes"', '\n{"planes"') + '\n')
console.log(`${level.solids.length} solids, ${level.movers.length} movers, ${level.water.length} waters, ${level.spawns.length} spawns, ${level.items.length} items`)
