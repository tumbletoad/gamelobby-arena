import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type { LevelBuilder } from '../../src/map/build.ts'
import type { Runner } from '../../src/sim/types.ts'

// How a runner moves, as curves: scripted keys go through the real simulation, one sheet shows everything.
//
//   node tools/play/feel.ts --out feel.png
//   node tools/play/feel.ts --out feel.png --against <folder>   the same keys in another copy of the source, drawn in grey

const { values } = parseArgs({ options: { out: { type: 'string', default: 'test-results/feel.png' }, against: { type: 'string' } } })
const here = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const JUMP = 1, LOW = 2

interface Keys { forward?: number; right?: number; buttons?: number }
interface Step { t: number; r: Runner; top: number; events: string[] }
type Script = (t: number, r: Runner) => Keys
type Sim = Awaited<ReturnType<typeof load>>

async function load(root: string) {
  const from = (file: string) => import(pathToFileURL(resolve(root, file)).href)
  const [{ World }, { LevelBuilder: Builder }, { plainRules }] = await Promise.all([from('src/sim/world.ts'), from('src/map/build.ts'), from('tests/sim/yard.ts')])
  /** Runs a script from a place on a level of its own. Ahead is -z. */
  return (seconds: number, script: Script, build: (b: LevelBuilder) => void = () => {}, at: Partial<Runner> = {}): Step[] => {
    const b: LevelBuilder = new Builder()
    b.box([-40, -1, -400], [40, 0, 40])
    build(b)
    b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
    b.spawn([0, at.y ?? 0, 0], 0)
    const world = new World({ id: 'feel', teams: 0, level: b.finish(-30), rules: plainRules }, { teams: [-1], settings: {}, random: () => 0.5, countdown: 0 })
    const r: Runner = world.runners[0], out: Step[] = []
    world.step([])
    Object.assign(r, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grounded: true }, at)
    for (let i = 0; i < seconds * 120; i++) {
      const k = script(i / 120, r)
      world.step([{ seq: i, yaw: 0, pitch: 0, forward: k.forward ?? 0, right: k.right ?? 0, buttons: k.buttons ?? 0, tool: -1, view: world.tick }])
      out.push({ t: (i + 1) / 120, r: { ...r }, top: r.y + r.eye, events: world.events.map((e: { type: string }) => e.type) })
    }
    return out
  }
}

const during = (t: number, from: number, to: number) => t >= from && t < to
const flat = (r: Runner) => Math.hypot(r.vx, r.vz)
/** A way down of 4 m that begins at z = -6, and a platform before it. */
const platform = (b: LevelBuilder) => { b.box([-4, 0, -6], [4, 4, 12]) }
const stairs = (b: LevelBuilder) => { platform(b); for (let i = 0; i < 22; i++) b.box([-4, 0, -6 - (i + 1) * 0.35], [4, 4 - (i + 1) * 4 / 23, -6 - i * 0.35]) }
const slope = (b: LevelBuilder) => { platform(b); b.ramp([0, 0, -14], [0, 4, -6], 8, 0.5) }
const crate = (high: number) => (b: LevelBuilder) => { b.box([-2, 0, -9], [2, high, -4]) }
/** Runs, jumps before the crate with a tap of an ordinary length and holds on ahead. `low`: also pulls the feet up on the way. */
const onto = (low = false): Script => (t, r) => ({ forward: 1, buttons: (during(t, 0.33, 0.48) ? JUMP : 0) | (low && t > 0.5 && !r.grounded ? LOW : 0) })

interface Curve { name: string; steps: Step[]; of(s: Step): number }
interface Panel { title: string; unit: string; curves(run: Sim): Curve[]; say(run: Sim): string[] }
const speed = (s: Step) => flat(s.r), high = (s: Step) => s.r.y
const first = (steps: Step[], want: (s: Step) => boolean) => steps.find(want)?.t ?? NaN
const count = (steps: Step[], type: string) => steps.filter(s => s.events.includes(type)).length

const startStop: Script = t => ({ forward: during(t, 0, 0.8) ? 1 : 0 })
/** Ahead until the middle of the crate, with a button that never comes up. */
const held: Script = (t, r) => ({ forward: r.z > -6 ? 1 : 0, buttons: t > 0.33 ? JUMP : 0 })
const sides: Script = t => ({ right: during(t, 0, 0.5) || during(t, 1, 1.5) ? 1 : -1 })
const slides: Script = (t, r) => ({ forward: 1, buttons: r.z < -5.2 ? LOW : 0 })
const ahead: Script = () => ({ forward: 1 })
const tapped: Script = (t, r) => ({ forward: 1, buttons: (r.grounded || (r.vy < 0 && r.y < 0.35)) && !(r.held & JUMP) ? JUMP : 0 })
const travels: [string, Script][] = [
  ['run', ahead],
  ['slide when it pushes', (t, r) => ({ forward: 1, buttons: t > 0.5 && (r.slideRest === 0 || r.sliding && flat(r) > 8) ? LOW : 0 })],
  ['hop', tapped],
  ['slide and hop', (t, r) => { const ready = t > 0.5 && r.slideRest === 0; return { forward: 1, buttons: ready ? LOW : tapped(t, r).buttons } }],
]
const spam: Script = t => ({ buttons: t % 0.14 < 0.07 ? LOW : 0 })

const panels: Panel[] = [
  { title: 'Run for 0.8 s, then let go', unit: 'm/s', curves: run => [{ name: 'speed', steps: run(1.5, startStop), of: speed }],
    say: run => { const s = run(1.5, startStop), top = Math.max(...s.map(speed)), from = s.find(q => q.t >= 0.8)!; return [`top ${top.toFixed(2)} m/s, 90 % after ${first(s, q => speed(q) > top * 0.9).toFixed(2)} s`, `stands ${(first(s, q => q.t > 0.81 && speed(q) < 0.05) - 0.8).toFixed(2)} s and ${(from.r.z - s.at(-1)!.r.z).toFixed(2)} m after letting go`] } },
  { title: 'Right, left, right', unit: 'm/s', curves: run => [{ name: 'to the right', steps: run(1.5, sides), of: s => s.r.vx }],
    say: run => { const s = run(1.5, sides); return [`other way after ${(first(s, q => q.t > 0.5 && q.r.vx < 0) - 0.5).toFixed(2)} s, full speed after ${(first(s, q => q.t > 0.5 && q.r.vx < 0.95 * Math.min(...s.map(p => p.r.vx))) - 0.5).toFixed(2)} s`] } },
  { title: 'One jump', unit: 'm', curves: run => [{ name: 'feet', steps: run(1.5, t => ({ buttons: during(t, 0.1, 0.2) ? JUMP : 0 })), of: high }],
    say: run => { const s = run(1.5, t => ({ buttons: during(t, 0.1, 0.2) ? JUMP : 0 })); return [`${Math.max(...s.map(high)).toFixed(2)} m high, ${(s.filter(q => !q.r.grounded).length / 120).toFixed(2)} s in the air`] } },
  { title: 'Jump held for 3 s', unit: 'm', curves: run => [{ name: 'feet', steps: run(3, () => ({ buttons: JUMP })), of: high }], say: run => [`${count(run(3, () => ({ buttons: JUMP })), 'jump')} jumps`] },
  { title: 'Jump held onto a crate of 1.1 m', unit: 'm', curves: run => [{ name: 'feet', steps: run(3, held, crate(1.1)), of: high }], say: run => [`${count(run(3, held, crate(1.1)), 'jump')} jumps`] },
  { title: 'Slide on the flat', unit: 'm/s', curves: run => [{ name: 'speed', steps: run(3, slides), of: speed }], say: run => say(run, () => {}) },
  { title: 'Slide down stairs of 4 m', unit: 'm/s', curves: run => [{ name: 'speed', steps: run(3, slides, stairs, { y: 4 }), of: speed }], say: run => say(run, stairs, 4) },
  { title: 'Slide down a slope of 4 m', unit: 'm/s', curves: run => [{ name: 'speed', steps: run(3, slides, slope, { y: 4 }), of: speed }], say: run => say(run, slope, 4) },
  ...[0.8, 1.1, 1.6, 2.1, 2.5].map((h): Panel => ({ title: `Jump at a crate of ${h} m`, unit: 'm', curves: run => [{ name: 'feet', steps: run(1.8, onto(), crate(h)), of: high }, ...(h > 1.5 ? [{ name: 'feet, low in the air', steps: run(1.8, onto(true), crate(h)), of: high }] : [])],
    say: run => [false, true].slice(0, h > 1.5 ? 2 : 1).map(low => { const s = run(1.8, onto(low), crate(h)); return `${low ? 'low: ' : ''}${s.some(q => q.r.grounded && Math.abs(q.r.y - h) < 0.05) ? 'on top' : 'not on top'}, ${count(s, 'jump')} jumps, ${count(s, 'kick')} kicks` }) })),
  { title: 'Two presses beside a crate of 1.1 m', unit: 'm', curves: run => [{ name: 'feet', steps: twice(run), of: high }], say: run => [`${count(twice(run), 'jump')} jumps, ${count(twice(run), 'kick')} kicks`] },
  { title: 'Low for 0.4 s on the ground', unit: 'm', curves: run => [{ name: 'eye', steps: run(1, t => ({ buttons: during(t, 0.1, 0.5) ? LOW : 0 })), of: s => s.top }], say: () => [] },
  { title: 'Low tapped every 0.14 s', unit: 'm', curves: run => [{ name: 'eye', steps: run(1.5, spam), of: s => s.top }], say: run => [`${(run(3, spam).filter((s, i, all) => i && s.r.low && !all[i - 1].r.low).length / 3).toFixed(1)} times low in a second`] },
  { title: 'Low in a jump', unit: 'm', curves: run => { const s = run(1.5, t => ({ buttons: (during(t, 0.1, 0.2) ? JUMP : 0) | (during(t, 0.3, 0.8) ? LOW : 0) })); return [{ name: 'feet', steps: s, of: high }, { name: 'eye', steps: s, of: q => q.top }] }, say: () => [] },
  { title: 'Ways to travel 8 s over flat ground', unit: 'm/s', curves: run => travels.map(([name, script]) => ({ name, steps: run(8, script), of: speed })), say: run => travels.map(([name, script]) => `${name}: ${(-run(8, script).at(-1)!.r.z / 8).toFixed(2)} m/s`) },
]
function twice(run: Sim) { return run(1.5, t => ({ forward: 1, buttons: during(t, 0.33, 0.4) || during(t, 0.5, 0.57) ? JUMP : 0 }), crate(1.1)) }
function say(run: Sim, build: (b: LevelBuilder) => void, y = 0): string[] {
  const s = run(3, slides, build, { y }), from = first(s, q => q.r.sliding), run3 = run(3, ahead, build, { y }), till = s.find(q => q.t > from && !q.r.sliding) ?? s.at(-1)!
  const gone = (list: Step[], t: number) => -(list.find(q => q.t >= t)?.r.z ?? NaN)
  return [`from ${speed(s.find(q => q.t >= from - 0.02)!).toFixed(1)} to at most ${Math.max(...s.map(speed)).toFixed(1)} m/s`, `${(gone(s, from + 1) - gone(s, from)).toFixed(1)} m in its first second, running ${(gone(run3, from + 1) - gone(run3, from)).toFixed(1)} m`, `ends after ${(till.t - from).toFixed(2)} s`]
}

// One sheet: four panels a row, grey is the other copy.
const now = await load(here), then = values.against ? await load(resolve(values.against)) : null
const W = 400, H = 250, across = 4, colours = ['#1757ac', '#c2410c', '#15803d', '#7e22ce'], escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
let svg = ''
panels.forEach((p, i) => {
  const left = (i % across) * W, top = Math.floor(i / across) * H + 30, x0 = left + 40, y0 = top + 26, w = W - 60, h = H - 104
  const mine = p.curves(now), old = then ? p.curves(then) : [], all = [...mine, ...old].flatMap(c => c.steps.map(c.of))
  const low = Math.min(0, ...all), most = Math.max(...all) * 1.05 || 1, end = mine[0].steps.at(-1)!.t
  const X = (t: number) => (x0 + t / end * w).toFixed(1), Y = (v: number) => (y0 + h - (v - low) / (most - low) * h).toFixed(1)
  const line = (c: Curve, colour: string, wide: number) => `<polyline fill="none" stroke="${colour}" stroke-width="${wide}" points="${c.steps.map(s => X(s.t) + ',' + Y(c.of(s))).join(' ')}"/>`
  const text = (x: number, y: number, s: string, colour = '#444', size = 11, bold = false) => `<text x="${x}" y="${y}" fill="${colour}" font-size="${size}"${bold ? ' font-weight="600"' : ''}>${escape(s)}</text>`
  const mark = (most - low) > 8 ? 4 : (most - low) > 3 ? 1 : 0.5
  for (let v = Math.ceil(low / mark) * mark; v <= most; v += mark) svg += `<line x1="${x0}" x2="${x0 + w}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e3e3e3"/>` + text(left + 12, +Y(v) + 4, String(Math.round(v * 10) / 10), '#888', 10)
  svg += text(x0, top + 14, `${p.title}, ${p.unit}`, '#111', 13, true) + text(x0 + w - 24, y0 + h + 13, end + ' s', '#888', 10)
  svg += old.map(c => line(c, '#a3a3a3', 2)).join('') + mine.map((c, k) => line(c, colours[k], 2)).join('')
  if (mine.length > 1) mine.forEach((c, k) => { svg += text(x0 + 4 + k * 86, y0 + 10, c.name, colours[k], 10) })
  const told = p.say(now), was = then ? p.say(then) : []
  told.forEach((s, k) => { svg += text(x0, y0 + h + 26 + k * 12, s, '#1757ac', 10.5) })
  console.log(p.title)
  told.forEach((s, k) => console.log(`  ${s}${was[k] && was[k] !== s ? `      before: ${was[k]}` : ''}`))
})
const height = Math.ceil(panels.length / across) * H + 40
const page = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * across}" height="${height}" font-family="Segoe UI, Arial, sans-serif"><rect width="100%" height="100%" fill="#fff"/><text x="14" y="18" font-size="12" fill="#444">Blue and colours: this source.${then ? ' Grey: the other one.' : ''} Seconds from left to right.</text>${svg}</svg>`
const file = resolve(values.out)
mkdirSync(dirname(file), { recursive: true })
if (file.endsWith('.svg')) writeFileSync(file, page)
else { const { default: sharp } = await import('sharp'); await sharp(Buffer.from(page)).png().toFile(file) }
console.log(file)
