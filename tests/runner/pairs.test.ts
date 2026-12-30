// Whoever plays has to tell the coats apart at 30 m, also with red-green weakness, and a plate needs a lit and a shaded side even inside the light of Heliostat.
// The check paints a plate as the material does, lights it as the game did in pictures of four coats, and sends it through the curve of the picture.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color } from 'three/webgpu'
import { armour, teamColors } from '../../src/client/palette.ts'
import { dusty, paint } from '../../src/render/material/runner.ts'

type Rgb = [number, number, number]
const each = (f: (k: number) => number): Rgb => [f(0), f(1), f(2)], mix = (a: number, b: number, t: number) => a + (b - a) * t
const linear = (hex: string) => new Color(hex).toArray() as Rgb

/** Plates below the coat, dry dust, and how much of the coat covers them, all as means of the textures. */
const PLATE = linear('#8b8372').map(v => v * 1.06) as Rgb, DUST = linear('#72695d'), COVER = 0.94, THIN = 0.05
/** Suit and graphite make up a third of a runner, and haze a twentieth of what one sees at 30 m. */
const SUIT: Rgb = [0.055, 0.062, 0.070], HAZE: Rgb = [0.55, 0.55, 0.52]
interface Place { lit: Rgb; shaded: Rgb; gain?: number }
const times = (light: Rgb, by: number) => each(k => light[k] * by), sun: Rgb = [4.13, 3.12, 2.29], sky: Rgb = [0.95, 1.03, 1.55], beam: Rgb = [3.35, 2.63, 1.90], shade: Rgb = [0.76, 0.83, 1.24], hall: Rgb = [1.18, 1.08, 0.99]
/** What reaches the lit and the shaded side of a plate. The light of Heliostat multiplies the finished colour of a runner by `gain`, see `look.runner` in its light.ts. */
const places: Record<string, Place> = {
  sun: { lit: sun, shaded: sky }, 'the light on the Crown': { lit: sun, shaded: sky, gain: 1.4 }, 'the light in the Throat': { lit: beam, shaded: times(beam, 0.4) },
  shade: { lit: shade, shaded: times(shade, 0.55) }, 'a hall': { lit: hall, shaded: times(hall, 0.5) },
}
const coat = (hex: string) => {
  const color = new Color(hex), dust = THIN * dusty(color), cover = COVER * (1 - 0.7 * dust), [...own] = paint(color, new Color()).toArray() as Rgb
  return each(k => mix(PLATE[k], DUST[k], dust) * (1 - cover + 2 * own[k] * cover))
}
/** The curve of `arena` in src/render/frame/output.ts. */
function film(x: number) {
  const start = 0.18, s0 = start + (1 - start) * 0.36, t = Math.min(1, Math.max(0, x / start)), low = 1 - t * t * (3 - 2 * t), high = x >= s0 ? 1 : 0
  return Math.max(x / start, 1e-6) ** 1.28 * start * low + x * (1 - low - high > 0 ? 1 - low - high : 0) + (1 - Math.exp((s0 - x) / (1 - s0)) * (1 - s0)) * high
}
function picture(light: Rgb): Rgb {
  const peak = Math.max(...light, 1e-5), white = Math.max(peak - 1, 0) / (peak + 5)
  return each(k => Math.min(1, Math.max(0, mix(film(light[k]), mix(light[k] / peak, 1, white) * film(peak), 0.55))))
}
/** Full red and full green weakness, after Machado, Oliveira and Fernandes, 2009. */
const eyes = {
  'every eye': [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  'red weakness': [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  'green weakness': [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
}
/** OKLab, times 100. Two is about the smallest step that one sees side by side. */
function lab(rgb: Rgb, eye: number[][] = eyes['every eye']): Rgb {
  const [r, g, b] = eye.map(row => Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [21.04542553 * l + 79.3617785 * m - 0.40720468 * s, 197.79984951 * l - 242.8592205 * m + 45.05937099 * s, 2.59040371 * l + 78.27717662 * m - 80.8675766 * s]
}
const apart = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), lift = (light: Rgb, gain = 1): Rgb => gain > 1 ? each(k => light[k] * gain + [0.05, 0.04, 0.0275][k]) : light
/** A whole runner at 30 m: half in the light and half in the shade. */
function whole(hex: string, { lit, shaded, gain }: Place): Rgb {
  const own = coat(hex), side = (light: Rgb) => { const c = lift(each(k => own[k] * light[k]), gain), s = lift(each(k => SUIT[k] * light[k]), gain); return each(k => mix(s[k], c[k], 0.67)) }, a = side(lit), b = side(shaded)
  return picture(each(k => mix((a[k] + b[k]) / 2, HAZE[k], 0.05)))
}
/** The least distance of two coats over all places. */
function least(a: string, b: string, eye: number[][]) {
  let best = [Infinity, ''] as [number, string]
  for (const [name, place] of Object.entries(places)) { const d = apart(lab(whole(a, place), eye), lab(whole(b, place), eye)); if (d < best[0]) best = [d, name] }
  return best
}

test('no two coats that meet in a match look alike at 30 m, in any light, also with red-green weakness', () => {
  // The closest pairs are rose and copper, ivory and mint with red weakness, and amber and lime with green weakness.
  const floor = { 'every eye': 4, 'red weakness': 2.3, 'green weakness': 1.7 }, names = Object.keys(armour), faults: string[] = []
  for (const [eye, matrix] of Object.entries(eyes)) {
    const pairs = names.flatMap((a, i) => names.slice(i + 1).map(b => ({ name: `${a} and ${b}`, far: least(armour[a], armour[b], matrix) }))).sort((p, q) => p.far[0] - q.far[0])
    console.log(eye + ':', pairs.slice(0, 5).map(p => `${p.name} ${p.far[0].toFixed(1)} in ${p.far[1]}`).join(', '))
    for (const { name, far: [d, place] } of pairs) if (d < floor[eye as keyof typeof floor]) faults.push(`${name} for ${eye} in ${place}: ${d.toFixed(1)}`)
    const teams = least(teamColors[0], teamColors[1], matrix)
    if (teams[0] < 8) faults.push(`the teams for ${eye} in ${teams[1]}: ${teams[0].toFixed(1)}`)
  }
  assert.deepEqual(faults, [])
})

test('a plate keeps a lit and a shaded side in the sun and inside the light of Heliostat', () => {
  const thin: string[] = []
  for (const name of ['sun', 'the light on the Crown']) {
    const { lit, shaded, gain } = places[name], form = Object.entries({ ember: teamColors[0], tide: teamColors[1], ...armour }).map(([coatName, hex]) => { const own = coat(hex), side = (light: Rgb) => lab(picture(lift(each(k => own[k] * light[k]), gain))); return [coatName, apart(side(lit), side(shaded))] as const })
    console.log(name + ':', form.map(([n, d]) => `${n} ${d.toFixed(0)}`).join(', '))
    for (const [n, d] of form) if (d < 13) thin.push(`${n} in ${name}: ${d.toFixed(1)}`)
  }
  assert.deepEqual(thin, [])
})
