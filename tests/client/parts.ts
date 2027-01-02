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
export const createAudio = () => part('audio', ['listener', 'play', 'state', 'settings', 'mute'], { ready: wait('sounds').then(() => 'partial') })
/** The newest snapshot that the hearing knows of. */
export const heard: { news?: number } = {}
export const createHearing = () => part('hearing', ['cue', 'hear', 'rest'], { frame(ears: typeof heard) { log.push('use hearing'); heard.news = ears.news } })
export const silent = null
export const createHud = () => part('hud', ['event', 'update', 'watch', 'prompt', 'signs', 'forgetDeath', 'configure', 'missingSound'], { panel: {}, mouse() {} })
export const readable = (color: string) => color
