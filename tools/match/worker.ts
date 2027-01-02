// Runs an authority in a browser worker at its own pace, with a network of known quality on both sides.
import type { AuthorityFactory, Match } from 'gamelobby-sdk'
import type { NavData, Skill } from '../../src/bots/index.ts'
import type { ArenaAuthority } from '../../src/net/authority.ts'
import { createPilot, type Hand } from './pilot.ts'

export interface Network { /** One way, in milliseconds. */ delay: number; jitter: number; loss: number }
export type ToWorker = { type: 'open'; match: Match; network: Network; pilots: Skill | null; body: boolean } | { type: 'start' } | { type: 'watch'; on: boolean } | { type: 'input'; id: string; payload: Uint8Array }
export type FromWorker = { type: 'data'; id: string | null; payload: Uint8Array } | { type: 'public'; payload: Uint8Array } | { type: 'finish'; result: unknown } | { type: 'late'; ticks: number } | { type: 'hand'; id: string; hand: Hand }

export function serve(create: AuthorityFactory, nav: NavData): void {
  const post = (message: FromWorker) => (globalThis as unknown as Worker).postMessage(message)
  let network: Network = { delay: 0, jitter: 0, loss: 0 }, running = false, watched = false, step = 1000 / 120
  const travel = (run: () => void) => {
    if (Math.random() < network.loss) return
    const time = network.delay + Math.random() * network.jitter
    if (time < 1) run()
    else setTimeout(run, time)
  }
  let authority: ReturnType<AuthorityFactory>, pilots: [string, () => Hand][] = []

  onmessage = ({ data }: MessageEvent<ToWorker>) => {
    if (data.type === 'open') {
      network = data.network
      authority = create(data.match, {
        send(payload, id) {
          const copy = payload.slice()
          travel(() => post({ type: 'data', id: id ?? null, payload: copy }))
        },
        get spectators() { return watched && running },
        sendSpectators(payload) {
          if (payload.length > 16384) throw new RangeError('Too much for the lobby: ' + payload.length)
          const copy = payload.slice()
          travel(() => post({ type: 'public', payload: copy }))
        },
        update() {},
        finish(...result) { running = false; post({ type: 'finish', result }) },
      })
      step = 1000 / authority.tickRate
      const { pilots: skill, match, body } = data
      if (skill) {
        const { world } = authority as ArenaAuthority
        pilots = match.players.map(({ id }, slot) => [id, createPilot(world, slot, skill, nav, Math.round((network.delay * 2 + network.jitter) / step) + 5, body)])
      }
    } else if (data.type === 'watch') watched = data.on
    else if (data.type === 'input') {
      travel(() => authority.input(data.id, data.payload, network.delay * 2 + network.jitter))
    } else if (!running) {
      running = true
      const start = performance.now()
      let tick = 0
      const loop = () => {
        if (!running) return
        const due = Math.floor((performance.now() - start) / step)
        if (due - tick > 12) post({ type: 'late', ticks: due - tick })
        while (tick < due && running) {
          authority.tick(++tick)
          for (const [id, hand] of pilots) post({ type: 'hand', id, hand: hand() })
        }
        setTimeout(loop, Math.max(0, start + (tick + 1) * step - performance.now()))
      }
      loop()
    }
  }
}
