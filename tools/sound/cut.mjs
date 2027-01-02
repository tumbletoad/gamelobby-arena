// Cuts the raw layers out of the recordings listed in layers/index.json. Needed only after a change to that list:
// the cuts themselves are in the repository, so build.mjs runs without a network.
// node tools/sound/cut.mjs <folder for the downloads>
//
// Each take is [source, start, seconds, plan]. With a plan, press.mjs gives it back what the recorder took from it.
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, isAbsolute } from 'node:path'
import { spawnSync } from 'node:child_process'
import { gap, rate } from './desk.mjs'
import { allow, download } from './fetch.mjs'
import { press } from './press.mjs'

const folder = process.argv[2]
if (!folder) throw Error('Say where to keep the downloads')
const { sources, layers } = JSON.parse(readFileSync('tools/sound/layers/index.json', 'utf8'))

function run(command, args, input) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { input, maxBuffer: 1e9, windowsHide: true })
  if (status !== 0) throw error ?? Error(command + ' ' + stderr)
  return stdout
}

/** The path of `name` within `root`. A name that leads out of it is refused. */
function within(root, name) {
  const path = resolve(root, name), way = relative(resolve(root), path)
  if (!way || way.startsWith('..') || isAbsolute(way)) throw Error(name + ' leaves its folder')
  return path
}

/** Puts a new file at `path` at once. What lay there may be a link, and what it leads to stays as it is. */
function place(path, data) {
  const part = path + '.' + randomUUID()
  try {
    writeFileSync(part, data, { flag: 'wx' })
    renameSync(part, path)
  } finally { rmSync(part, { force: true }) }
}

// All of them are checked before the first one is fetched.
for (const { url } of Object.values(sources)) allow(url)

await Promise.all(Object.entries(sources).map(async ([id, { url, sha256 }]) => {
  const path = within(folder, id)
  const old = existsSync(path)
  const data = old ? readFileSync(path) : await download(url)
  if (createHash('sha256').update(data).digest('hex') !== sha256) throw Error(path + ' is not the file that was listened to')
  if (!old) { mkdirSync(folder, { recursive: true }); place(path, data) }
}))

const fresh = mkdtempSync(join(tmpdir(), 'arena-cut-'))
process.on('exit', () => rmSync(fresh, { recursive: true, force: true }))

const decoded = new Map()
function decode(id) {
  if (!decoded.has(id)) {
    const raw = run('ffmpeg', ['-v', 'error', '-nostdin', '-i', within(folder, id), '-ac', '1', '-ar', String(rate), '-f', 'f32le', 'pipe:1'])
    decoded.set(id, new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)))
  }
  return decoded.get(id)
}

let bytes = 0
for (const [name, takes] of Object.entries(layers)) {
  const parts = []
  for (const [i, [id, start, seconds, plan]] of takes.entries()) {
    const what = `take ${i} of ${name}, ${seconds} s from ${start} s in ${id},`
    const first = Math.round(start * rate), n = Math.round(seconds * rate)
    const raw = decode(id).subarray(first, first + n)
    if (!n || raw.length < n) throw Error(`${what} is ${raw.length / rate} s long`)
    const pcm = plan ? press(raw, plan, id + '/' + start) : raw
    const take = new Float32Array(n + Math.round(gap * rate))
    const middle = pcm.reduce((a, b) => a + b, 0) / pcm.length
    let peak = 0
    for (const x of pcm) peak = Math.max(peak, Math.abs(x - middle))
    if (!(peak > 0 && peak < Infinity)) throw Error(what + ' is silent or broken')
    // Every take keeps a full scale of its own, and the ends are free of clicks.
    for (let i = 0; i < pcm.length; i++) take[i] = (pcm[i] - middle) * .89 / peak * Math.min(1, i / 24, (pcm.length - i) / 240)
    parts.push(Buffer.from(take.buffer))
  }
  const file = within(fresh, name + '.flac')
  run('ffmpeg', ['-v', 'error', '-n', '-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', 'pipe:0',
    '-map_metadata', '-1', '-bitexact', '-sample_fmt', 's16', '-c:a', 'flac', '-compression_level', '12', file], Buffer.concat(parts))
  const data = readFileSync(file)
  place(within('tools/sound/layers', name + '.flac'), data)
  bytes += data.length
}
console.log(Object.keys(sources).length, 'recordings,', Object.keys(layers).length, 'layers,', bytes, 'bytes')
