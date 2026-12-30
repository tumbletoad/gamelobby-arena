// Runs one heavy job at a time on this machine, for example a bake or a browser with a GPU.
// node tools/heavy.mjs <minutes> -- <command> [args]
import { spawn } from 'node:child_process'
import { openSync, closeSync, readFileSync, writeSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const [minutes, dash, command, ...args] = process.argv.slice(2)
const limit = Number(minutes) * 60_000
if (!(limit > 0) || dash !== '--' || !command) {
  console.error('node tools/heavy.mjs <minutes> -- <command> [args]')
  process.exit(2)
}
const lock = join(tmpdir(), 'arena-heavy.lock')

function alive(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}
let waited = false
for (;;) {
  try {
    const file = openSync(lock, 'wx')
    writeSync(file, JSON.stringify({ pid: process.pid, until: Date.now() + limit, command: [command, ...args].join(' ').slice(0, 200) }))
    closeSync(file)
    break
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    let holder
    try { holder = JSON.parse(readFileSync(lock, 'utf8')) } catch { await sleep(200); continue }
    // A holder that died or ran past its time no longer owns the machine.
    if (!alive(holder.pid) || Date.now() > holder.until + 5000) { rmSync(lock, { force: true }); continue }
    if (!waited) { console.error('Waiting for: ' + holder.command); waited = true }
    await sleep(1000)
  }
}
const release = () => rmSync(lock, { force: true })
const child = spawn(command, args, { stdio: 'inherit', windowsHide: true })
const timer = setTimeout(() => {
  console.error('Stopped after ' + minutes + ' minutes.')
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true })
  else child.kill('SIGKILL')
}, limit)
child.on('error', error => { release(); console.error(error.message); process.exit(1) })
child.on('exit', code => { clearTimeout(timer); release(); process.exit(code ?? 1) })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { child.kill(); release(); process.exit(1) })
