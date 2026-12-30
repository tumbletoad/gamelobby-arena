// Runs an authority in a browser worker at its own pace, with a network of known quality on both sides.
import type { AuthorityFactory, Match } from 'gamelobby-sdk'

export interface Network { /** One way, in milliseconds. */ delay: number; jitter: number; loss: number }
export type ToWorker = { type: 'open'; match: Match; network: Network } | { type: 'start' } | { type: 'input'; id: string; payload: Uint8Array }
export type FromWorker = { type: 'data'; id: string | null; payload: Uint8Array } | { type: 'finish'; result: unknown } | { type: 'late'; ticks: number }

export function serve(create: AuthorityFactory): void {
  const post = (message: FromWorker) => (globalThis as unknown as Worker).postMessage(message)
  let network: Network = { delay: 0, jitter: 0, loss: 0 }, running = false, step = 1000 / 120
  const travel = (run: () => void) => {
    if (Math.random() < network.loss) return
    const time = network.delay + Math.random() * network.jitter
    if (time < 1) run()
    else setTimeout(run, time)
  }
  let authority: ReturnType<AuthorityFactory>

  onmessage = ({ data }: MessageEvent<ToWorker>) => {
    if (data.type === 'open') {
      network = data.network
      authority = create(data.match, {
        send(payload, id) {
          const copy = payload.slice()
          travel(() => post({ type: 'data', id: id ?? null, payload: copy }))
        },
        update() {},
        finish(...result) { running = false; post({ type: 'finish', result }) },
      })
      step = 1000 / authority.tickRate
    } else if (data.type === 'input') {
      travel(() => authority.input(data.id, data.payload, network.delay * 2 + network.jitter))
    } else if (!running) {
      running = true
      const start = performance.now()
      let tick = 0
      const loop = () => {
        if (!running) return
        const due = Math.floor((performance.now() - start) / step)
        if (due - tick > 12) post({ type: 'late', ticks: due - tick })
        while (tick < due && running) authority.tick(++tick)
        setTimeout(loop, Math.max(0, start + (tick + 1) * step - performance.now()))
      }
      loop()
    }
  }
}
