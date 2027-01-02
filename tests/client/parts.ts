// Stands in for the parts that `play` in game.ts brings together. They only write down what happens to them, so a match starts, runs and ends without a
// renderer, a sound and a page. game.ts gets this file wherever it asks for one of them.

/** `make`, `use` or `end` and the name of a part, in the order in which it happened. */
export const log: string[] = []
export function part(name: string, calls: string[], more: object = {}) {
  log.push('make ' + name)
  return { ...Object.fromEntries(calls.map(call => [call, () => { log.push('use ' + name) }])), ...more, dispose() { log.push('end ' + name) } }
}

/** What a start has to wait for, by its name, and when it comes. All the rest is there at once. */
export const late = { name: '', comes: Promise.resolve() }
export const wait = async (name: string) => { if (name === late.name) await late.comes }

/** The graphics card, for the test. */
export const card = {
  over: false,
  /** The device is gone for good. */
  lose() {},
  /** It is gone, and the engine brings it back. */
  blink() {},
  /** Happens with the last wait of a start. */
  last() {},
}

export async function createEngine(_canvas: unknown, { onlost, ongone }: { onlost(): void; ongone(): void }) {
  Object.assign(card, { over: false, blink: ongone, lose() { card.over = true; onlost() } })
  await wait('engine')
  /** A job of the engine. It fails when the picture is gone. */
  const job = async (name: string) => {
    log.push('use engine')
    await wait(name)
    if (card.over) throw new Error('There is no picture any more')
  }
  return part('engine', ['resize', 'setQuality'], {
    ready: true, stats: { backend: '' }, warm: () => job('warm'), compile: () => job('compile'),
    async settled() { await job('settled'); card.last() },
    render() { log.push('use engine'); return !card.over },
  })
}
export async function createCast() { await wait('cast'); return part('cast', ['event', 'update']) }
/** The newest snapshot and the life that the hearing knows of, whether the page is mute, and from where each event was heard and the picture after it was seen. */
export const heard: { news?: number; life?: number; mute?: boolean; events: { type: string; ear: string; seen?: string }[] } = { events: [] }
export const createAudio = () => part('audio', ['listener', 'play', 'state', 'settings'], {
  ready: wait('sounds').then(() => 'partial'), mute(on: boolean) { log.push('use audio'); heard.mute = on },
})
type Ears = { news?: number; life?: number; ear: { x: number; y: number; z: number } }
const spot = ({ ear }: Ears) => [ear.x, ear.y, ear.z].map(v => v.toFixed(3)).join(' ')
export const createHearing = () => part('hearing', ['cue', 'rest'], {
  hear(event: { type: string }, ears: Ears) { log.push('use hearing'); heard.events.push({ type: event.type, ear: spot(ears) }) },
  frame(ears: Ears) { log.push('use hearing'); heard.news = ears.news; heard.life = ears.life; for (const e of heard.events) e.seen ??= spot(ears) },
})
export const silent = null
export { lifeOf } from '../../src/audio/events.ts'
export const createHud = () => part('hud', ['event', 'update', 'watch', 'prompt', 'signs', 'forgetDeath', 'configure', 'missingSound'], { panel: {}, mouse() {} })
export const readable = (color: string) => color
