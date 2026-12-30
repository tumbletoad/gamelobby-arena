// Makes surfaces: recipes to PNG, PNG to KTX2, and the index that the game and Blender read.
// node tools/forge/surfaces/build.mjs [names ...] [--png] [--pack] [--index]
//   --png    stops after the images in .audit/forge/surfaces, for looking and for Blender
//   --pack   only encodes the images that are there
//   --index  only rewrites assets/surfaces/surfaces.json
import { spawnSync } from 'node:child_process'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setJobs } from '../pack.mjs'

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../../..')
const work = join(root, '.audit/forge/surfaces'), ship = join(root, 'assets/surfaces')
const list = JSON.parse(await readFile(join(here, 'surfaces.json'), 'utf8'))
const flags = process.argv.slice(2).filter(a => a.startsWith('--')), wanted = process.argv.slice(2).filter(a => !a.startsWith('--'))
const names = Object.keys(list).filter(n => list[n].recipe).filter(n => !wanted.length || wanted.some(w => n === w || list[n].recipe === w))
if (!names.length) throw new Error('No such surface: ' + wanted.join(' '))
const run = (...args) => {
  const { status } = spawnSync(process.execPath, args, { stdio: 'inherit', windowsHide: true })
  if (status) process.exit(status)
}

// One recipe can make several surfaces that share their relief. All recipes run in one Blender.
if (!flags.includes('--index') && !flags.includes('--pack'))
  run(join(here, '../blender.mjs'), '--light', join(here, 'make.py'), work, ...new Set(names.map(n => list[n].recipe)))

// Encoding goes in short turns, so that other jobs of the machine get theirs, and finished surfaces are usable at once.
if (!flags.includes('--index') && !flags.includes('--png')) {
  // Colour takes the small format, only the smoothest surface keeps the good one, as all normals do. Roughness is soft, so half a thousand pixels are enough. Relief images stay here, nothing reads them yet.
  const usual = { base: { etc1s: true, quality: 255 }, normal: { lambda: 1.5 }, orm: { size: 512, lambda: 2 } }
  for (let i = 0; i < names.length; i += 4) {
    const jobs = names.slice(i, i + 4).flatMap(n => setJobs(join(work, n), join(ship, n), Object.fromEntries(['base', 'normal', 'orm', 'mask'].map(m => [m, { ...usual[m], ...list[n].pack?.[m] }]))))
      .filter(j => !j.out.endsWith('_height.ktx2'))
    await writeFile(join(work, 'jobs.json'), JSON.stringify(jobs))
    run(join(root, 'tools/heavy.mjs'), '--light', '5', '--', process.execPath, join(here, '../pack.mjs'), 'jobs', join(work, 'jobs.json'))
    await writeIndex()
    console.log(`packed ${names.slice(i, i + 4).join(', ')}`)
  }
}
await writeIndex()

async function writeIndex() {
  await mkdir(ship, { recursive: true })
  const index = {}
  for (const [name, { recipe, pack, shares = {}, ...rest }] of Object.entries(list)) {
    const maps = {}
    for (const map of ['base', 'normal', 'orm', 'mask']) {
      const file = `${shares[map] ?? name}_${map}.ktx2`
      if (existsSync(join(ship, file))) maps[map] = file
    }
    // Plain colours travel in the models themselves.
    if (maps.base || maps.mask) index[name] = { ...rest, maps }
  }
  await writeFile(join(ship, 'surfaces.json'), JSON.stringify(index, null, 1) + '\n')
}
