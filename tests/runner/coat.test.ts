import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color } from 'three/webgpu'
import { armour, teamColors } from '../../src/client/palette.ts'
import { coats } from '../../src/render/material/runner.ts'

const all = { ember: teamColors[0], tide: teamColors[1], ...armour }, of = (color: string) => coats.get(new Color(color).getHex())

test('every colour that a player can wear has a measured coat, and dust on it is no thicker than on ember', () => {
  assert.equal(coats.size, Object.keys(all).length, 'a coat that nobody wears')
  for (const [name, color] of Object.entries(all)) {
    const coat = of(color)
    assert.ok(coat, `${name} has no coat`)
    assert.ok(coat.dust >= 0.3 && coat.dust <= of(all.ember)!.dust, `${name} ${coat.dust}`)
  }
  assert.ok(of(all.tide)!.dust < of(all.ember)!.dust * 0.7)
})

test('a pigment is never lighter than the colour of its player, and the teams keep theirs', () => {
  const light = ({ r, g, b }: Color) => r * 0.2126 + g * 0.7152 + b * 0.0722
  for (const [name, color] of Object.entries(all)) assert.ok(light(of(color)!.pigment) <= light(new Color(color)) + 1e-6, name)
  for (const color of teamColors) assert.equal(of(color)!.pigment.getHex(), new Color(color).getHex())
})
