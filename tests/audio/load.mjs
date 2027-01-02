// Time that the sound takes while eight fight, live and muted: node tests/audio/load.mjs [folder of another engine] [seconds] [maps]. Needs the computer for itself.
import { open } from './ears.mjs'

const [root = '.', seconds = '6'] = process.argv.slice(2), ears = await open(root), at = (list, share) => list[Math.min(list.length - 1, Math.floor(list.length * share))]
// A processor with little to do runs slower, and then every engine seems to need half of the time. A busy thread beside it keeps the clock up.
await ears.page.evaluate(() => { new Worker(URL.createObjectURL(new Blob(['let x = 0; for (;;) x += Math.sqrt(x + 1)']))) })
try {
  for (const map of (process.argv[4] ?? 'sluice,heliostat,counterweight').split(',')) for (const headphones of map === 'sluice' ? [true, false] : [true]) {
    const browser = ears.page.context().browser()
    await browser.startTracing(ears.page, { categories: ['webaudio'] })
    const { loaded, frames, main, underruns, lost } = await ears.page.evaluate(w => window.page.fight(w), { map, seconds: Number(seconds), headphones })
    const { traceEvents } = JSON.parse(await browser.stopTracing())
    const names = {}
    for (const e of traceEvents) if (e.ph === 'X' && e.dur) (names[e.name] ??= []).push(e.dur / 1000)
    const render = (Object.entries(names).find(([name]) => /AudioDestination::RequestRender/.test(name))?.[1] ?? []).sort((a, b) => a - b), busy = render.reduce((a, b) => a + b, 0) / (Number(seconds) * 10)
    console.log(`${map.padEnd(14)}${headphones ? 'headphones' : 'speakers  '}  sound thread ${busy.toFixed(1)}%, block ${at(render, .5)?.toFixed(2)} ms, 99% ${at(render, .99)?.toFixed(2)}, most ${render.at(-1)?.toFixed(2)}   ` +
      `picture ${at(main, .5).toFixed(2)} ms, 99% ${at(main, .99).toFixed(2)}, most ${main.at(-1).toFixed(2)}   dropouts ${underruns} (${(lost * 1000).toFixed(0)} ms)   loaded in ${loaded.toFixed(0)} ms, ${frames} pictures`)
  }
} finally { await ears.close() }
