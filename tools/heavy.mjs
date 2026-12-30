// Runs one heavy job at a time on this machine, for example a bake or a browser with a GPU.
// node tools/heavy.mjs [--light] <minutes> -- <command> [args]
// --light uses a second lane, also one job at a time, for work that neither renders nor bakes.
// Jobs start only while enough memory is free, and run below normal priority.
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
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
const what = [basename(command), ...args].join(' ').slice(0, 200)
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
while (!await take()) { await holder(); await sleep(50 + Math.random() * 200) }

// A killed holder can leave its job behind. That job still counts until it ends or its own time is up.
const record = join(tmpdir(), lane + '.job')
function running({ pid, name }) {
  try { process.kill(pid, 0) } catch { return false }
  return !windows || spawnSync('tasklist', ['/fi', 'pid eq ' + pid, '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }).stdout.toLowerCase().includes(name)
}
function end(pid) {
  if (windows) spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
  else try { process.kill(pid, 'SIGKILL') } catch {}
}
try {
  const left = JSON.parse(readFileSync(record, 'utf8'))
  while (running(left)) {
    note('Waiting for a job without its holder: ' + left.name + ' ' + left.pid)
    if (Date.now() > left.until) end(left.pid)
    await sleep(1000)
  }
} catch {}

for (const since = Date.now(); freemem() < spare;) {
  note(`Waiting for memory: ${(freemem() / 2 ** 30).toFixed(1)} GB free, ${spare / 2 ** 30} needed`)
  if (Date.now() - since > 20 * 60_000) { console.error('Not enough memory for 20 minutes.'); process.exit(1) }
  await sleep(2000)
}

setPriority(constants.priority.PRIORITY_BELOW_NORMAL)
const child = spawn(command, args, { stdio: 'inherit', windowsHide: true })
child.on('error', error => { console.error(error.message); process.exit(1) })
writeFileSync(record, JSON.stringify({ pid: child.pid, name: basename(command).toLowerCase(), until: Date.now() + limit }))
const timer = setTimeout(() => { console.error('Stopped after ' + minutes + ' minutes.'); end(child.pid) }, limit)
child.on('exit', code => { clearTimeout(timer); rmSync(record, { force: true }); process.exit(code ?? 1) })
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => end(child.pid))
