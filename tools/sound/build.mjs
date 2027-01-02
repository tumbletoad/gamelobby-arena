// Run from the repository root with Node 22+ and FFmpeg with libopus.
// node tools/sound/build.mjs [assets/sound | maps/<name>/sound]
import { mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { desk, rate } from './desk.mjs'
import { forge } from './forge.mjs'
import { tools } from './tools.mjs'
import { body } from './body.mjs'
import { impacts } from './impacts.mjs'
import { runner } from './runner.mjs'
import { signals } from './signals.mjs'
import { heliostat } from './works.mjs'
import { counterweight, sluice } from './calls.mjs'
import { range } from './range.mjs'
import { furnace, pumps, winch } from './engines.mjs'
import { places } from './places.mjs'

/** Each folder and its files with the bench their sounds are made on. */
const folders = {
  'assets/sound': { tools: [desk, tools], impacts: [desk, impacts], runner: [desk, runner], body: [desk, body], signals: [desk, signals], places: [desk, places] },
  'maps/sluice/sound': { sluice: [desk, sluice], engines: [desk, pumps] },
  'maps/heliostat/sound': { heliostat: [forge, heliostat], engines: [desk, furnace] },
  'maps/counterweight/sound': { counterweight: [desk, counterweight], engines: [desk, winch] },
  'maps/range/sound': { range: [forge, range] },
}
/** Nobody hears the last detail of a sound that stays below a step, so it need not weigh as much. */
const thrifty = { places: '64k' }
const guard = new Float32Array(rate * .04)

function build(folder, file, path) {
  const [bench, book] = folders[folder][file]
  const bank = {}, samples = []
  let offset = 0
  function push(pcm) {
    samples.push(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength))
    offset += pcm.length
  }
  function add(id, bus, count, seconds, db, draw, drive, loop = false) {
    if (bank[id]) throw Error('Duplicate sound ' + id)
    const cue = { file, bus, starts: [], length: seconds, loop: !!loop }
    // Nothing in it beats, so it may go on at any place.
    if (loop === 'loose') cue.loose = true
    bank[id] = cue
    for (let i = 0; i < count; i++) {
      const s = bench(id + '/' + i, seconds, loop, i)
      draw(s)
      push(guard)
      cue.starts.push(offset / rate)
      const pcm = s.finish(db, drive)
      // Pre-roll and post-roll keep Opus prediction stable across a loop seam.
      if (loop) {
        push(pcm.slice(-guard.length))
        cue.starts[i] += guard.length / rate
      }
      push(pcm)
      if (loop) push(pcm.slice(0, guard.length))
    }
  }
  book(add)
  push(guard)
  // Write to a staging file so the child process need not buffer the whole Ogg on stdout.
  const result = spawnSync('ffmpeg', ['-loglevel', 'error', '-nostdin', '-f', 'f32le',
    '-ar', String(rate), '-ac', '1', '-i', 'pipe:0', '-map_metadata', '-1', '-c:a', 'libopus',
    '-application', 'audio', '-b:a', thrifty[file] ?? '104k', '-vbr', 'on', '-bitexact', '-f', 'ogg', path],
  { input: Buffer.concat(samples), windowsHide: true })
  if (result.status !== 0) throw result.error ?? Error(result.stderr.toString())
  return { bank, decoded: offset * Float32Array.BYTES_PER_ELEMENT }
}

// Keep one bank of raw samples at a time, however many maps there are.
const only = process.argv[2]
if (only && !Object.hasOwn(folders, only)) throw Error('No such folder: ' + only)
// An interrupted build must leave no partial files in the package.
mkdirSync('local', { recursive: true })
for (const [folder, books] of Object.entries(folders)) {
  if (only && folder !== only) continue
  mkdirSync(folder, { recursive: true })
  const stage = mkdtempSync('local/sound-')
  try {
    const files = Object.keys(books)
    const bank = {}
    let total = 0, decoded = 0
    for (const file of files) {
      const path = stage + '/' + file + '.ogg'
      const part = build(folder, file, path)
      for (const [id, cue] of Object.entries(part.bank)) {
        if (bank[id]) throw Error('Duplicate sound ' + id)
        bank[id] = cue
      }
      const size = statSync(path).size
      if (!size) throw Error('Empty sound bank ' + file)
      total += size
      decoded += part.decoded
    }
    const json = JSON.stringify(bank, null, 2) + '\n'
    total += Buffer.byteLength(json)
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(decoded)) throw Error('Invalid byte count for ' + folder)
    writeFileSync(stage + '/bank.json', json)
    for (const name of [...files.map(file => file + '.ogg'), 'bank.json']) renameSync(stage + '/' + name, folder + '/' + name)
    console.log(folder, Object.keys(bank).length, 'cues,', Object.values(bank).reduce((n, cue) => n + cue.starts.length, 0), 'takes,',
      total, 'bytes with index,', decoded, 'bytes decoded at 48 kHz mono float32')
  } finally { rmSync(stage, { recursive: true }) }
}
