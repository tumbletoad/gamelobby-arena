import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { TICK, vitals } from '../../src/sim/tuning.ts'

const crc = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i << 24
  for (let bit = 0; bit < 8; bit++) n = (n << 1) ^ (n < 0 ? 0x04c11db7 : 0)
  return n
})

// Arena writes one mono Opus stream. Check every page, including ones a decoder might skip.
function duration(bytes: ArrayBuffer, file: string) {
  const data = new Uint8Array(bytes), view = new DataView(bytes)
  const bad = () => Error('Invalid Arena Ogg Opus file ' + file)
  if (data.length < 47 || data[5] !== 2 || data[26] !== 1 || data[27] !== 19 ||
      new TextDecoder().decode(data.subarray(28, 36)) !== 'OpusHead' ||
      data[36] !== 1 || data[37] !== 1 || data[46] !== 0) throw bad()
  const skip = view.getUint16(38, true), serial = view.getUint32(14, true)
  let page = 0
  for (let at = 0; at < data.length;) {
    if (at + 27 > data.length || view.getUint32(at) !== 0x4f676753 || data[at + 4] !== 0 ||
        view.getUint32(at + 14, true) !== serial || view.getUint32(at + 18, true) !== page++) throw bad()
    const body = at + 27 + data[at + 26]
    if (body > data.length) throw bad()
    let end = body
    for (let i = at + 27; i < body; i++) end += data[i]
    if (end > data.length) throw bad()
    let sum = 0
    for (let i = at; i < end; i++) {
      const byte = i >= at + 22 && i < at + 26 ? 0 : data[i]
      sum = (sum << 8) ^ crc[(sum >>> 24) ^ byte]
    }
    if ((sum >>> 0) !== view.getUint32(at + 22, true)) throw bad()
    if (data[at + 5] & 4) {
      const frames = Number(view.getBigUint64(at + 6, true)) - skip
      if (page < 3 || end !== data.length || !Number.isSafeInteger(frames) || frames <= 0) throw bad()
      return frames / 48000
    }
    at = end
  }
  throw bad()
}

test('every sound file is one mono Opus stream covering all indexed takes', () => {
  const maps = readdirSync('maps').map(id => 'maps/' + id + '/sound').filter(existsSync)
  for (const root of ['assets/sound', ...maps]) {
    const index: Record<string, { file: string; starts: number[]; length: number }> =
      JSON.parse(readFileSync(root + '/bank.json', 'utf8'))
    const files = readdirSync(root).filter(name => name.endsWith('.ogg'))
    assert.deepEqual(new Set(files), new Set(Object.values(index).map(cue => cue.file + '.ogg')))
    for (const file of files) {
      const path = root + '/' + file
      const seconds = duration(Uint8Array.from(readFileSync(path)).buffer, path)
      for (const [id, cue] of Object.entries(index)) {
        if (cue.file + '.ogg' !== file) continue
        assert.ok(cue.starts.length && cue.length > 0, id)
        for (const at of cue.starts) assert.ok(at >= 0 && at + cue.length <= seconds, path + ' ' + id)
      }
    }
  }
})

test('the core bank was built from the recipes of today, and the sound of a returning shield ends when the shield is full', async () => {
  const index: Record<string, { file: string; starts: number[]; length: number }> = JSON.parse(readFileSync('assets/sound/bank.json', 'utf8'))
  const refill = vitals.shield / vitals.refill / TICK, { length } = index['shield.return']!
  assert.ok(length > refill && length < refill + 0.3, `the built sound takes ${length} s, the shield ${refill} s`)
  // A recipe may follow a number of the game. Who changes that has to build again: node tools/sound/build.mjs assets/sound
  const wanted: Record<string, unknown> = {}
  for (const file of ['tools', 'impacts', 'runner', 'body', 'signals', 'places']) (await import(`../../tools/sound/${file}.mjs`))[file]((id: string, _bus: string, takes: number, seconds: number) => { wanted[id] = [file, takes, seconds] })
  assert.deepEqual(Object.fromEntries(Object.entries(index).map(([id, cue]) => [id, [cue.file, cue.starts.length, cue.length]])), wanted)
})
