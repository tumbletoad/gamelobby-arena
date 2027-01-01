// Shares this machine between jobs, for example a bake or a browser with a GPU.
// node tools/heavy.mjs [--light | --quiet] [--card | --no-card] <minutes> -- <command> [args]
// Two heavy jobs run at a time. --light has four places of its own, for looks and checks that need little memory. Blender grows while it works, so it is never light. A browser always is, or the line for the card would wait for a bake to end.
// --quiet waits until nothing else runs and keeps it that way. Use it for timing, for a minute at most.
// Whoever asks first goes first. A quiet job passes only those who came in the last four minutes. Jobs start only while enough memory is free, and run below normal priority.
// Whatever holds a light place keeps every quiet job waiting, so a group of looks that takes longer than six minutes goes in as two.
// A heavy job beside another one needs twice as much free, because the other one still grows. After three minutes it has done most of that.
// The graphics card either bakes or draws: Blender and a browser never run at the same time, and one browser runs at a time. Whoever came first goes first here as well.
// --card says that a job opens a browser or the desktop app, --no-card that it does not. Without them the queue reads the scripts and what they import or start. What it cannot read, such as a shell, has to say.
// While somebody plays on the server of GameLobby on its usual port or in its built desktop app, or the file arena-hold in the folder for temporary files names a later time and a reason, no bake, browser or heavy job starts.
// echo "2027-01-31T19:47+01:00 the owner plays" > "$TEMP/arena-hold"
// A reason that begins with "card:" holds only what uses the graphics card. "forever" instead of a time holds until somebody removes the file. The file .audit/hold does the same and outlives a clean-up of the temporary files.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { constants, freemem, setPriority, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const input = process.argv.slice(2), usage = 'node tools/heavy.mjs [--light | --quiet] [--card | --no-card] <minutes> -- <command> [args]'
const flags = input.splice(0, input.findIndex(arg => !/^--[a-z]/.test(arg)))
const asked = ['quiet', 'light'].find(flag => flags.includes('--' + flag)) ?? 'heavy'
const [minutes, dash, command, ...args] = input
const limit = Number(minutes) * 60_000
if (!(limit > 0) || dash !== '--' || !command || flags.some(flag => !['--light', '--quiet', '--card', '--no-card'].includes(flag))) {
  console.error(usage)
  process.exit(2)
}
const script = /\.[cm]?[jt]s$/
/** Whether a script opens a browser or the desktop app, itself or through another one that it names. */
function opens(path, seen = new Set([fileURLToPath(import.meta.url)])) {
  if (seen.has(path) || !script.test(path) || !statSync(path, { throwIfNoEntry: false })?.isFile()) return false
  seen.add(path)
  const text = readFileSync(path, 'utf8')
  return /playwright|electron/i.test(text) || [...text.matchAll(/['"`]([^'"`\s]+)['"`]/g)].some(([, to]) => (script.test(to) ? [resolve(dirname(path), to), resolve(to)] : to.startsWith('.') ? [resolve(dirname(path), to + '.ts')] : []).some(file => opens(file, seen)))
}
/** Whether the job draws, from its flag or its scripts. */
function draws() {
  if (flags.includes('--card') || flags.includes('--no-card')) return flags.includes('--card')
  if (args.some(arg => opens(resolve(arg)))) return true
  if (/^node(\.exe)?$/i.test(basename(command)) && args.some(arg => script.test(arg))) return false
  console.error('Say --card if this opens a browser or the desktop app, or --no-card if it does not: ' + [command, ...args].join(' ').slice(0, 200) + '\n' + usage)
  process.exit(2)
}
/** What a job does with the card, empty when it does not need it. Only bakes share it with each other. For `blender.mjs --processor` the card is `none`. */
const card = /blender/i.test(command) ? process.env.ARENA_CARD === 'none' ? '' : 'bake' : draws() ? 'draw' : ''
const kind = asked === 'quiet' ? asked : card === 'draw' ? 'light' : /blender/i.test(command) ? 'heavy' : asked
const spare = kind === 'light' ? 5 : 6.5
const windows = process.platform === 'win32'
/** Counts for both lanes, so a quiet job that waited in the first does not start again at the end of the second. */
const arrived = Date.now() - (kind === 'quiet' ? 240_000 : 0)
const what = basename(command)
let noted = ''
const note = text => { if (text !== noted) console.error(noted = text) }

// The system owns a place: it ends with the process that holds it, and nobody else can remove it.
const places = { heavy: ['arena-heavy', 'arena-heavy-2'], light: ['arena-light', 'arena-light-2', 'arena-light-3', 'arena-light-4'] }
const address = place => windows ? '\\\\.\\pipe\\' + place : { host: '127.0.0.1', port: 47116 + [...places.heavy, ...places.light].indexOf(place) }
let started = 0
const take = place => new Promise(done => {
  const server = createServer(socket => { socket.on('error', () => {}); socket.write(what + (started ? ` for ${Math.floor((Date.now() - started) / 60_000)} minutes` : kind === 'quiet' ? ' (quiet, waiting)' : `${card === 'draw' ? ' with the card' : ''} (waiting for memory)`)) })
  server.once('error', () => done(false)).listen(address(place), () => done(true))
})
/** Resolves when the holder of a place lets go. */
const holder = place => new Promise(done => {
  const socket = createConnection(address(place))
  socket.on('data', text => note('Waiting for: ' + text)).on('error', () => {}).on('close', () => done())
  leaving.push(() => socket.destroy())
})
let leaving = []
const taken = new Set()
/** Memory in GB that the heavy job in a place may still take. One that waits counts if its place comes first. Of two that wait only the second needs room for both, so they never hold each other up. */
const growth = async place => {
  const text = await ask(place)
  if (!text || /quiet/.test(text) || (/waiting/.test(text) && place > [...taken][0])) return 0
  return Number(/for (\d+) minutes/.exec(text)?.[1] ?? 0) < 3 ? spare : 3
}
/** What the job in a place says about itself, empty for a free place. */
const ask = place => new Promise(done => {
  const socket = createConnection(address(place)).on('error', () => done('')).on('close', () => done(''))
  socket.on('data', text => { socket.destroy(); done(String(text)) })
})

/** Whether a server of GameLobby listens on its usual port. */
const served = () => new Promise(done => {
  const socket = createConnection({ host: '127.0.0.1', port: 4200, timeout: 1000 })
  const end = open => { socket.destroy(); done(open) }
  socket.on('connect', () => end(true)).on('timeout', () => end(false)).on('error', () => end(false))
})
/** Why this machine is wanted for something else, empty when it is free. */
async function wanted() {
  for (const hold of [join(tmpdir(), 'arena-hold'), join(import.meta.dirname, '../.audit/hold')]) {
    const [until, ...why] = existsSync(hold) ? readFileSync(hold, 'utf8').trim().split(' ') : []
    if ((until === 'forever' || Date.parse(until) > Date.now()) && (card || why[0] !== 'card:')) return why.join(' ') + ', until ' + until
  }
  if (await served()) return 'somebody plays on port 4200'
  // The app takes any port, so its process tells. Copies that tests start lie elsewhere.
  const apps = windows ? spawnSync('powershell.exe', ['-NoProfile', '-Command', '(Get-Process GameLobby -ErrorAction SilentlyContinue).Path'], { encoding: 'utf8', windowsHide: true }).stdout : ''
  return /gamelobby\\desktop\\out\\/i.test(apps) ? 'somebody plays in the desktop app' : ''
}
/**
 * Waits until everybody who came earlier and does not share is done. The file stays until this process ends.
 * A bake gets the place of a job that gave it up with ARENA_PLACE, the time in that job's file. Only while somebody before that place is still there, because then no browser behind it runs.
 */
async function takeCard() {
  const line = join(tmpdir(), 'arena-card'), given = process.env.ARENA_PLACE
  mkdirSync(line, { recursive: true })
  const runs = pid => { try { return process.kill(pid, 0) } catch (error) { return error.code === 'EPERM' } }
  const held = () => readdirSync(line).some(name => name < given && runs(Number(name.split('-')[1])))
  let ticket = ''
  const enter = time => writeFileSync(join(line, ticket = `${time}-${process.pid}-${card}`), '')
  process.once('exit', () => rmSync(join(line, ticket), { force: true }))
  const placed = given && card === 'bake' && held()
  enter(placed ? given : Date.now())
  const earlier = () => readdirSync(line).some(name => {
    const [, pid, use] = name.split('-')
    if (runs(Number(pid))) return !(use === 'bake' && card === 'bake') && name < ticket
    rmSync(join(line, name), { force: true })
    return false
  })
  // Two who come at the same moment see each other's file.
  await sleep(300)
  // Whoever stood before the given place may have left while this file was written, and a browser behind it may have begun. Then it is the end of the line after all.
  if (placed && !held()) { rmSync(join(line, ticket), { force: true }); enter(Date.now()); await sleep(300) }
  for (;;) {
    const why = earlier() ? 'others came first' : await wanted()
    if (!why) return
    note('Waiting for the card: ' + why)
    await sleep(why.startsWith('somebody') ? 5000 : 1000)
  }
}
// A job inside another one that has the card would wait for itself.
const inside = ['bake', 'draw'].includes(process.env.ARENA_CARD)
const unwanted = async () => { for (let why; why = await wanted(); await sleep(5000)) note('Waiting: ' + why) }
// Whoever has every place needs no turn at the card, and would hold up its line while a long bake runs.
if (card && !inside && kind !== 'quiet') await takeCard()
else if (!inside && kind !== 'light') await unwanted()

/** Takes one place of a lane, or all of them. Everybody who waits keeps a file fresh. Its name is the time of arrival, and an old file belongs to a process that is gone. */
async function enter(lane, all) {
  const queue = join(tmpdir(), `arena-${lane}.line`), ticket = `${arrived}-${process.pid}${all ? '-all' : ''}`
  mkdirSync(queue, { recursive: true })
  const wait = () => writeFileSync(join(queue, ticket), '')
  const ahead = () => {
    let count = 0
    for (const name of readdirSync(queue)) {
      const age = Date.now() - (statSync(join(queue, name), { throwIfNoEntry: false })?.mtimeMs ?? 0)
      if (age > 60_000) rmSync(join(queue, name), { force: true })
      else if (age < 10_000 && name < ticket) count += name.endsWith('-all') ? Infinity : 1
    }
    return count
  }
  wait()
  const pulse = setInterval(wait, 2000)
  const leave = () => { clearInterval(pulse); rmSync(join(queue, ticket), { force: true }) }
  process.once('exit', leave)
  const open = new Set(places[lane])
  for (;;) {
    if (ahead() < (all ? 1 : open.size)) for (const place of [...open]) {
      if (!await take(place)) continue
      open.delete(place); taken.add(place)
      if (!all || !open.size) return leave()
    }
    await Promise.race([sleep(3000), ...[...open].map(holder)])
    for (const end of leaving) end()
    leaving = []
    // Everybody hears of a free place at once. The first in line tries first.
    await sleep(50 + Math.min(10, ahead()) * 300 + Math.random() * 100)
  }
}
await enter(kind === 'light' ? 'light' : 'heavy', kind === 'quiet')
if (kind === 'quiet') { await enter('light', true); if (!inside) await unwanted() }

// Whoever just started has not taken its memory yet, so for 40 s, or until it ends, every start asks 3 GB more of the next one. A browser with a match takes about that, a light job without the card less.
const starts = join(tmpdir(), 'arena-starts')
mkdirSync(starts, { recursive: true })
await sleep(Math.random() * 1500)
for (const since = Date.now(); ;) {
  let need = spare
  for (const name of readdirSync(starts)) if (Date.now() - Number(name.split('-')[0]) < 40_000) need += name.endsWith('-small') ? 2 : 3; else rmSync(join(starts, name), { force: true })
  if (kind === 'heavy') for (const place of places.heavy) if (!taken.has(place)) need += await growth(place)
  // A bake in its first minutes still takes more.
  if (kind === 'light') for (const place of places.heavy) if (/for [0-2] minutes/.test(await ask(place))) need += 2
  // Short jobs would eat the memory that a long one waits for, so they let it go first for two minutes. Time in the line counts, or each one behind another would wait them again.
  if (kind === 'light' && Date.now() - arrived < 2 * 60_000) for (const place of places.heavy) if (/waiting for memory/.test(await ask(place))) need += 6.5
  // The whole line for the card stands still behind the one who has it.
  if (kind === 'light' && card !== 'draw' && Date.now() - arrived < 3 * 60_000) for (const place of places.light) if (!taken.has(place) && /with the card/.test(await ask(place))) need += 3
  const free = freemem() / 2 ** 30
  if (free >= need) break
  note(`Waiting for memory: ${free.toFixed(1)} GB free, ${need} needed`)
  if (Date.now() - since > 40 * 60_000) { console.error('Not enough memory for 40 minutes.'); process.exit(1) }
  await sleep(1500 + Math.random() * 1500)
}

started = Date.now()
const start = join(starts, `${Date.now()}-${process.pid}${kind === 'light' && !card ? '-small' : ''}`)
writeFileSync(start, '')
process.once('exit', () => rmSync(start, { force: true }))
setPriority(constants.priority.PRIORITY_BELOW_NORMAL)
const child = spawn(command, args, { stdio: 'inherit', windowsHide: true, env: { ...process.env, ...card && { ARENA_CARD: card } } })
child.on('error', error => { console.error(error.message); process.exit(1) })
function stop() {
  if (child.exitCode !== null) return
  if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
  else child.kill('SIGKILL')
}
const timer = setTimeout(() => { console.error('Stopped after ' + minutes + ' minutes.'); stop() }, limit)
child.on('exit', code => { clearTimeout(timer); process.exit(code ?? 1) })
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop)
