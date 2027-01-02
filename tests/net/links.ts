import type { MapSim } from '../../src/map/contract.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { scriptedClient } from '../../src/net/headless.ts'
import type { Controls, Frame } from '../../src/net/client.ts'
import { createRandom } from '../../src/sim/random.ts'
import { TICK } from '../../src/sim/tuning.ts'
import type { World } from '../../src/sim/world.ts'
import { match } from './match.ts'

interface Path {
  rtt: number
  jitter?: number
  loss?: number
  duplicate?: number
  /** One second of silence, or of held and then shuffled packets. */
  stall?: 'hold' | 'drop'
  every?: number
  /** Steps that what the host sends in this step takes longer, Infinity when it is lost. */
  held?: (step: number) => number
  drift?: number
  /** The step in which the connection breaks and comes back. */
  cut?: number
}
interface Options {
  map: MapSim
  paths: Path[]
  steps: number
  /** Of what the lines lose and delay. */
  seed?: number
  input?: (slot: number) => Controls
  afterTick?: (w: World) => void
  picture?: (slot: number, f: Frame, tick: number) => void
}

export function play({ map, steps, seed = 811, paths, input, afterTick, picture }: Options) {
  const random = createRandom(seed)
  const m = match(paths.length, map.id)
  const packets = new Map<number, (() => void)[]>()
  const traffic = paths.map(() => ({ up: 0, down: 0, largest: 0, sends: 0, snapshots: 0, drops: 0, duplicates: 0 }))
  let now = 0

  function transmit(i: number, deliver: () => void, held = 0) {
    const { rtt, jitter = 0, loss = 0, duplicate = 0, stall } = paths[i]
    const blocked = stall && now >= 6 * TICK && now < 7 * TICK
    if ((blocked && stall === 'drop') || random() < loss || held === Infinity) { traffic[i].drops++; return }
    const copies = random() < duplicate ? 2 : 1
    traffic[i].duplicates += copies - 1
    for (let j = 0; j < copies; j++) {
      const ms = rtt / 2 + (random() * 2 - 1) * jitter
      const t = (blocked ? 7 * TICK : now) + Math.max(0, Math.round(ms * TICK / 1000)) + held
      if (t === now) { deliver(); continue }
      if (!packets.has(t)) packets.set(t, [])
      packets.get(t)!.push(deliver)
    }
  }

  const clock = (i: number) => now * (1000 / TICK) * (1 + (paths[i].drift ?? 0))
  const game = new ArenaAuthority(map, m, {
    send(data, id) {
      const i = m.players.findIndex(p => p.id === id)
      traffic[i].down += data.length
      traffic[i].largest = Math.max(traffic[i].largest, data.length)
      traffic[i].snapshots++
      transmit(i, () => clients[i].receive(data, clock(i)), paths[i].held?.(now))
    },
    update() {}, finish() {},
  })
  const controls = paths.map((_, i) => input?.(i))
  const clients = m.players.map(({ id }, i) => scriptedClient({ match: m, selfId: id, map, send(data) {
    traffic[i].sends++
    traffic[i].up += data.length
    transmit(i, () => game.input(id, data, paths[i].rtt))
  } }))
  const last: Frame[] = []
  for (now = 1; now <= steps; now++) {
    for (const deliver of packets.get(now) ?? []) deliver()
    packets.delete(now)
    for (const [i, { id }] of m.players.entries()) if (paths[i].cut === now) { game.disconnect(id); game.reconnect(id) }
    game.tick(now)
    afterTick?.(game.world)
    clients.forEach((c, i) => {
      if (now % (paths[i].every ?? 2)) return
      const f = c.frame(clock(i), controls[i])
      if (f) { last[i] = f; picture?.(i, f, now) }
    })
  }
  for (const client of clients) client.dispose()
  game.dispose()
  return { traffic, last, world: game.world }
}
