// Run from the repository root with Node 22+ and FFmpeg with libopus. Every file is made in a thread of its own.
// node tools/sound/build.mjs [assets/sound | maps/<name>/sound]
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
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

/** Most bytes of a folder, and its files with the bench their sounds are made on. */
const folders = {
  'assets/sound': [12e6, { tools: [desk, tools], impacts: [desk, impacts], runner: [desk, runner], body: [desk, body], signals: [desk, signals], places: [desk, places] }],
  'maps/sluice/sound': [6e6, { sluice: [desk, sluice], engines: [desk, pumps] }],
  'maps/heliostat/sound': [6e6, { heliostat: [forge, heliostat], engines: [desk, furnace] }],
  'maps/counterweight/sound': [6e6, { counterweight: [desk, counterweight], engines: [desk, winch] }],
  'maps/range/sound': [2e6, { range: [forge, range] }],
}
/** Nobody hears the last detail of a sound that stays below a step, so it need not weigh as much. */
const thrifty = { places: '64k' }
const guard = new Float32Array(rate * .04)

function build(folder, file) {
  const [bench, book] = folders[folder][1][file]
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
  const result = spawnSync('ffmpeg', ['-loglevel', 'error', '-nostdin', '-f', 'f32le',
    '-ar', String(rate), '-ac', '1', '-i', 'pipe:0', '-map_metadata', '-1', '-c:a', 'libopus',
    '-application', 'audio', '-b:a', thrifty[file] ?? '104k', '-vbr', 'on', '-bitexact', '-f', 'ogg', 'pipe:1'],
  { input: Buffer.concat(samples), maxBuffer: 1e8, windowsHide: true })
  if (result.status !== 0) throw result.error ?? Error(result.stderr.toString())
  return { bank, ogg: result.stdout }
}

if (isMainThread) {
  const only = process.argv[2]
  if (only && !folders[only]) throw Error('No such folder: ' + only)
  await Promise.all(Object.entries(folders).filter(([folder]) => !only || folder === only).map(async ([folder, [budget, books]]) => {
    const files = Object.keys(books)
    const made = await Promise.all(files.map(file => new Promise((done, fail) => {
      new Worker(new URL(import.meta.url), { workerData: [folder, file] }).on('message', done).on('error', fail)
    })))
    const bank = {}
    for (const part of made) for (const [id, cue] of Object.entries(part.bank)) {
      if (bank[id]) throw Error('Duplicate sound ' + id)
      bank[id] = cue
    }
    const json = JSON.stringify(bank, null, 2) + '\n'
    const total = made.reduce((sum, part) => sum + part.ogg.length, Buffer.byteLength(json))
    if (total >= budget) throw Error('Exceeded ' + folder + ' budget')
    mkdirSync(folder, { recursive: true })
    files.forEach((file, i) => writeFileSync(folder + '/' + file + '.ogg', made[i].ogg))
    writeFileSync(folder + '/bank.json', json)
    console.log(folder, Object.keys(bank).length, 'cues,', Object.values(bank).reduce((n, cue) => n + cue.starts.length, 0), 'takes,', total, 'bytes')
  }))
} else parentPort.postMessage(build(...workerData))
