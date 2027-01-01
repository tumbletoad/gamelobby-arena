// Run from the repository root with Node 22+ and FFmpeg with libopus.
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { forge, rate } from './forge.mjs'
import { tools } from './tools.mjs'
import { runner, signals } from './runner.mjs'
import { heliostat, sluice } from './works.mjs'
import { counterweight } from './counterweight.mjs'

const guard = new Float32Array(rate * .04)
function build(folder, books, budget) {
  const bank = {}
  let total = 0, takes = 0
  mkdirSync(folder, { recursive: true })
  for (const [file, book] of Object.entries(books)) {
    const samples = []
    let offset = 0
    function push(pcm) {
      samples.push(Buffer.from(pcm.buffer))
      offset += pcm.length
    }
    function add(id, bus, count, seconds, db, draw, drive, loop = false) {
      if (bank[id]) throw Error('Duplicate sound ' + id)
      const cue = { file, bus, starts: [], length: seconds, loop }
      bank[id] = cue
      for (let i = 0; i < count; i++) {
        const s = forge(id + '/' + i, seconds, loop)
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
        takes++
      }
    }
    book(add)
    push(guard)
    const result = spawnSync('ffmpeg', ['-loglevel', 'error', '-nostdin', '-f', 'f32le',
      '-ar', String(rate), '-ac', '1', '-i', 'pipe:0', '-map_metadata', '-1', '-c:a', 'libopus',
      '-application', 'audio', '-b:a', '104k', '-vbr', 'on', '-bitexact', '-f', 'ogg', 'pipe:1'],
    { input: Buffer.concat(samples), maxBuffer: budget, windowsHide: true })
    if (result.status !== 0) throw result.error ?? Error(result.stderr.toString())
    total += result.stdout.length
    writeFileSync(folder + '/' + file + '.ogg', result.stdout)
  }
  const json = JSON.stringify(bank, null, 2) + '\n'
  total += Buffer.byteLength(json)
  if (total >= budget) throw Error('Exceeded ' + folder + ' budget')
  writeFileSync(folder + '/bank.json', json)
  console.log(folder, Object.keys(bank).length, 'cues,', takes, 'takes,', total, 'bytes')
}

build('assets/sound', { tools, runner, signals }, 12e6)
build('maps/sluice/sound', { sluice }, 6e6)
build('maps/heliostat/sound', { heliostat }, 6e6)
build('maps/counterweight/sound', { counterweight }, 6e6)
