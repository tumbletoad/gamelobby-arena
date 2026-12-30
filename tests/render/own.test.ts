import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SRGBColorSpace, Texture } from 'three/webgpu'
import type { Assets } from '../../src/render/assets.ts'
import { Light } from '../../src/render/light/rig.ts'
import { GlassMaterial } from '../../src/render/material/glass.ts'
import { LitMaterial } from '../../src/render/material/lit.ts'
import { Surfaces } from '../../src/render/material/surface.ts'

const pictures = (name: string) => ({ base: name + '_base.ktx2', normal: name + '_normal.ktx2', orm: name + '_orm.ktx2' })
const list = {
  stone: { tile: 2, maps: pictures('stone') }, iron: { tile: 1.5, maps: pictures('iron') }, sign: { tile: 1, maps: pictures('sign'), macro: 0, decal: true }, plain: { tile: 1, maps: { base: 'plain_base.ktx2' } },
  macro: { tile: 1, maps: { mask: 'macro.ktx2' } },
}
const files = new Map<string, Texture>()
const assets = {
  data: async () => list,
  shared: async (file: string, use: string) => {
    const picture = files.get(file) ?? Object.assign(new Texture(), { name: file, colorSpace: use === 'color' ? SRGBColorSpace : '' })
    files.set(file, picture)
    return picture
  },
} as unknown as Assets

test('surfaces that differ in numbers and pictures only share one shader, and each keeps its own', async () => {
  const surfaces = new Surfaces(assets, new Light()), key = (material: LitMaterial) => material.customProgramCacheKey()
  const stone = await surfaces.get('stone', { marks: true, tint: '#ff0000' }), iron = await surfaces.get('iron', { marks: true, roughness: 0.5, wear: { color: '#101010', roughness: 0.3, metalness: 1 } })
  assert.notEqual(stone, iron)
  assert.equal(key(stone), key(iron))
  assert.deepEqual(stone.own!.pictures.map(({ name }) => name.split('/')[1]).sort(), ['macro.ktx2', 'stone_base.ktx2', 'stone_normal.ktx2', 'stone_orm.ktx2'])
  assert.deepEqual(iron.own!.pictures.map(({ name }) => name.split('/')[1]).sort(), ['iron_base.ktx2', 'iron_normal.ktx2', 'iron_orm.ktx2', 'macro.ktx2'])
  assert.notDeepEqual(stone.own!.numbers, iron.own!.numbers)
  // A copy brings the same numbers along, for example the one that carries a light map.
  assert.equal(new LitMaterial(new Light()).copy(iron).own, iron.own)

  // What changes the shader itself keeps things apart.
  const others = await Promise.all([surfaces.get('stone'), surfaces.get('stone', { marks: true, scatter: true }), surfaces.get('stone', { marks: true, map: 'uv' }), surfaces.get('sign'), surfaces.get('plain', { marks: true })])
  assert.equal(new Set([stone, ...others].map(key)).size, 6)
})

test('glass shares its shader and never takes that of a solid thing', () => {
  const rig = new Light(), clear = new GlassMaterial(rig, { density: 0.1 }), dark = new GlassMaterial(rig, { density: 0.7 })
  assert.equal(clear.customProgramCacheKey(), dark.customProgramCacheKey())
  assert.notDeepEqual(clear.own!.numbers, dark.own!.numbers)
  const solid = new LitMaterial(rig)
  Object.assign(solid, { colorNode: clear.colorNode, roughnessNode: clear.roughnessNode })
  assert.notEqual(solid.customProgramCacheKey(), clear.customProgramCacheKey())
})
