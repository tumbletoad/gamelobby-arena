// Runs a Blender Python script headless, with tools/forge on its import path, in its turn of tools/heavy.mjs.
// node tools/forge/blender.mjs [--minutes 20] [--light] [--processor] <script.py> [args for the script]
// --light is for short jobs and pictures that need less than 2 GB.
// --processor is for jobs that never use the graphics card. They do not wait for it, and it is hidden from them.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
let minutes = '20', light = false, processor = false
while (args[0]?.startsWith('--')) {
  const flag = args.shift()
  if (flag === '--minutes') minutes = args.shift()
  else if (flag === '--light') light = true
  else if (flag === '--processor') processor = true
  else { console.error('Unknown option ' + flag); process.exit(2) }
}
const script = args.shift()
if (!script) { console.error('node tools/forge/blender.mjs [--minutes 20] [--light] [--processor] <script.py> [args]'); process.exit(2) }

const blender = [
  process.env.BLENDER,
  'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe',
  '/Applications/Blender.app/Contents/MacOS/Blender',
  '/usr/bin/blender'
].find(path => path && existsSync(path))
if (!blender) { console.error('Blender 5.2 not found. Set BLENDER to its executable.'); process.exit(1) }

const command = [blender, '-b', '-t', '12', '--factory-startup', '-noaudio', '--python-exit-code', '1',
  '--python-expr', `import sys; sys.dont_write_bytecode = True; sys.path.insert(0, ${JSON.stringify(here.replaceAll('\\', '/'))})`,
  '-P', resolve(script), '--', ...args]
const run = [process.execPath, join(here, '..', 'heavy.mjs'), ...light ? ['--light'] : [], minutes, '--', ...command]
process.exit(spawnSync(run[0], run.slice(1), { stdio: 'inherit', windowsHide: true, env: { ...process.env, ...processor && { ARENA_CARD: 'none', CUDA_VISIBLE_DEVICES: '-1', HIP_VISIBLE_DEVICES: '-1' } } }).status ?? 1)
