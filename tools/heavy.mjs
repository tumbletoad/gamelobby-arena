// Runs one heavy job at a time on this machine, for example a bake or a browser with a GPU.
// node tools/heavy.mjs [--light] <minutes> -- <command> [args]
// --light uses a second lane, also one job at a time, for work that neither renders nor bakes.
// Whoever asks first goes first. Jobs start only while enough memory is free, and run below normal priority.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { constants, freemem, setPriority, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const input = process.argv.slice(2)
const light = input[0] === '--light' && Boolean(input.shift())
const [minutes, dash, command, ...args] = input
const limit = Number(minutes) * 60_000
if (!(limit > 0) || dash !== '--' || !command) {
  console.error('node tools/heavy.mjs [--light] <minutes> -- <command> [args]')
  process.exit(2)
}
const lane = light ? 'arena-light' : 'arena-heavy'
const spare = (light ? 4 : 5) * 2 ** 30
const windows = process.platform === 'win32'

// The system owns the lane: it ends with the process that holds it, and nobody else can remove it.
const address = windows ? '\\\\.\\pipe\\' + lane : { host: '127.0.0.1', port: light ? 47117 : 47116 }
const what = basename(command)
const server = createServer(socket => { socket.on('error', () => {}); socket.write(what) })
const take = () => new Promise(done => {
  const failed = () => done(false)
  server.once('error', failed).listen(address, () => { server.off('error', failed); done(true) })
})
/** Resolves when the holder lets go. */
const holder = () => new Promise(done => {
  const socket = createConnection(address)
  socket.on('data', text => note('Waiting for: ' + text)).on('error', () => {}).on('close', done)
})
let noted = ''
const note = text => { if (text !== noted) console.error(noted = text) }

// Everybody who waits keeps a file fresh. Its name is the time of arrival, and an old file belongs to a process that is gone.
// The files only decide who may try. The lane itself stays with the system.
const queue = join(tmpdir(), lane + '.queue'), ticket = `${Date.now()}-${process.pid}`
mkdirSync(queue, { recursive: true })
const wait = () => writeFileSync(join(queue, ticket), '')
/** How many others came earlier. */
function ahead() {
  let count = 0
  for (const name of readdirSync(queue)) {
    const age = Date.now() - (statSync(join(queue, name), { throwIfNoEntry: false })?.mtimeMs ?? 0)
    if (age > 60_000) rmSync(join(queue, name), { force: true })
    else if (age < 10_000 && name < ticket) count++
  }
  return count
}
wait()
const pulse = setInterval(wait, 2000)
const leave = () => { clearInterval(pulse); rmSync(join(queue, ticket), { force: true }) }
process.once('exit', leave)
while (ahead() || !await take()) { await holder(); await sleep(50 + Math.random() * 200) }
leave()

// Windows ends a job together with a killed holder. Elsewhere it can stay behind, so look before starting the next one.
// Only this process ends its own job. A leftover is waited for, never stopped.
const record = join(tmpdir(), lane + '.job')
/** Start of a process in milliseconds, or NaN when it is gone. */
function started(pid) {
  const [name, ...query] = windows
    ? ['powershell', '-NoProfile', '-Command', `([DateTimeOffset](Get-Process -Id ${pid} -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()`]
    : ['ps', '-o', 'lstart=', '-p', String(pid)]
  const text = spawnSync(name, query, { encoding: 'utf8', windowsHide: true }).stdout.trim()
  return windows ? Number(text || NaN) : Date.parse(text)
}
let left
try { left = JSON.parse(readFileSync(record, 'utf8')) } catch { /* The normal case. */ }
while (left && Math.abs(started(Number(left.pid)) - left.started) < 2500) {
  note(`Waiting for process ${left.pid}, a job that lost its holder.`)
  if (Date.now() > left.until) { console.error(`Process ${left.pid} is past its time. Look at it by hand.`); process.exit(1) }
  await sleep(2000)
}

for (const since = Date.now(); freemem() < spare;) {
  note(`Waiting for memory: ${(freemem() / 2 ** 30).toFixed(1)} GB free, ${spare / 2 ** 30} needed`)
  if (Date.now() - since > 20 * 60_000) { console.error('Not enough memory for 20 minutes.'); process.exit(1) }
  await sleep(2000)
}

setPriority(constants.priority.PRIORITY_BELOW_NORMAL)
const child = spawn(command, args, { stdio: 'inherit', windowsHide: true })
child.on('error', error => { console.error(error.message); process.exit(1) })
writeFileSync(record, JSON.stringify({ pid: child.pid, started: Date.now(), until: Date.now() + limit }))
function stop() {
  if (child.exitCode !== null) return
  if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
  else child.kill('SIGKILL')
}
const timer = setTimeout(() => { console.error('Stopped after ' + minutes + ' minutes.'); stop() }, limit)
child.on('exit', code => { clearTimeout(timer); rmSync(record, { force: true }); process.exit(code ?? 1) })
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop)
