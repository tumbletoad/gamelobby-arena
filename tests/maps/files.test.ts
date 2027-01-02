import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { build } from 'esbuild'
import { toolNames } from '../../src/sim/types.ts'
// @ts-expect-error The build scripts are plain JavaScript.
import { bundle, derived, report, root, size, weigh } from '../../tools/maps.mjs'

test('The build reports large packages and counts the art of the tools once', t => {
  const lines: string[] = []
  t.mock.method(console, 'log', (line: string) => lines.push(line))
  report('core', { all: 2_500_000_000, tools: 120_000_000, sound: 2_380_000_000 })
  assert.match(lines[0]!, /core\s+2500\.0 MB\s+tools\s+120\.0\s+sound\s+2380\.0/)
  const { all, tools, ...parts } = weigh(root + 'assets')
  assert.equal(tools, size(root + 'assets/tools'))
  assert.ok(tools > 0)
  assert.equal(all, tools + Object.values<number>(parts).reduce((sum, bytes) => sum + bytes, 0))
})

test('game.json, src/maps.ts and the table in README.md follow from the folders in maps/', () => {
  for (const [path, text] of Object.entries(derived().files)) {
    assert.equal(readFileSync(root + path, 'utf8'), text, `${path} is out of date. Run: node tools/map.mjs make <id>`)
  }
})

test('A map packs its own files and, of the core, only what the packaging lends', async () => {
  // The packaging refuses such a map too, but nobody builds as often as they test. Its own list counts here.
  const lent = /\blent = new Set\((\[[^\]]+\])\)/.exec(readFileSync(root + 'tools/maps.mjs', 'utf8'))?.[1]
  assert.ok(lent, 'tools/maps.mjs names the files that it lends')
  const free: string[] = JSON.parse(lent.replaceAll("'", '"'))
  await Promise.all(derived().maps.map(async ({ id }: { id: string }) => {
    const { metafile } = await build({ ...bundle, metafile: true, entryPoints: [`maps/${id}/index.ts`], format: 'iife', write: false })
    assert.deepEqual(Object.keys(metafile!.inputs).filter(path => !path.startsWith(`maps/${id}/`) && !free.includes(path)), [], `${id} takes more of the core than types. Ask for it through the ViewKit`)
  }))
})

test('What has to be held refuses the wheel, which only ever taps', () => {
  const { localSettings } = JSON.parse(readFileSync(root + 'game.json', 'utf8')) as { localSettings: { id: string; kind: string; hold?: true }[] }
  const keys = localSettings.filter(({ kind }) => kind === 'key')
  // The second fire aims with the Plumbline and swings with the Arc.
  assert.deepEqual(keys.filter(key => key.hold).map(({ id }) => id), ['forward', 'back', 'left', 'right', 'slide', 'alt', 'scores'])
})

test('A key that somebody chose in another game lands on the action that means the same here', () => {
  const { localSettings } = JSON.parse(readFileSync(root + 'game.json', 'utf8')) as { localSettings: { id: string; kind: string; shared?: string }[] }
  assert.deepEqual(Object.fromEntries(localSettings.filter(({ kind }) => kind === 'key').map(({ id, shared }) => [id, shared])), {
    forward: 'forward', back: 'back', left: 'left', right: 'right', jump: 'jump', slide: 'crouch', fire: 'fire', alt: 'alternate', ram: 'melee', charge: 'grenade',
    nextTool: 'next', previousTool: 'previous', lastTool: 'lastWeapon', scores: 'scoreboard', tool1: 'weapon1', tool2: 'weapon2', tool3: 'weapon3', tool4: 'weapon4', tool5: 'weapon5',
  })
})

test('Mouse and view are the same in every game that shares them', () => {
  const { localSettings } = JSON.parse(readFileSync(root + 'game.json', 'utf8')) as { localSettings: { id: string; kind: string; shared?: string }[] }
  assert.deepEqual(localSettings.flatMap(({ id, kind, shared }) => shared && kind !== 'key' ? [[id, shared]] : []), [
    ['sensitivity', 'sensitivity'], ['fov', 'fieldOfView'], ['zoomSensitivity', 'zoomSensitivity'], ['invertY', 'invertY'],
  ])
})

test('The guide shows each tool with its picture and both ways to fire, and the charge and the Ram with their keys', () => {
  const { guide } = JSON.parse(readFileSync(root + 'game.json', 'utf8')) as { guide: { entries?: { name: string; image?: string; uses?: { key: string }[] }[] }[] }
  const shown = guide.flatMap(section => section.entries ?? []).flatMap(({ name, image, uses }) => image ? [[name.toLowerCase(), image, uses?.map(({ key }) => key)]] : [])
  assert.deepEqual(shown, [
    ...toolNames.map(tool => [tool, `guide-${tool}.webp`, ['fire', 'alt']]),
    ...['charge', 'ram'].map(tool => [tool, `guide-${tool}.webp`, [tool]]),
  ])
})

test('The guide shows every picture that was made for it and names only keys that exist', () => {
  interface Entry { image?: string; uses?: { key: string }[] }
  interface Section { entries?: Entry[] }
  const game = JSON.parse(readFileSync(root + 'game.json', 'utf8')) as { guide: Section[]; maps: { guide?: Section[] }[]; localSettings: { id: string; kind: string }[] }
  const entries = [...game.guide, ...game.maps.flatMap(map => map.guide ?? [])].flatMap(section => section.entries ?? [])
  assert.deepEqual(entries.flatMap(entry => entry.image ?? []).sort(), readdirSync(root + 'art').filter(name => name.startsWith('guide-')).sort())
  const keys = new Set(game.localSettings.filter(({ kind }) => kind === 'key').map(({ id }) => id))
  assert.deepEqual(entries.flatMap(entry => entry.uses ?? []).map(({ key }) => key).filter(key => !keys.has(key)), [])
})
