// Makes the two texture sheets of the effects. Takes about two minutes.
//   node tools/forge/effects/build.mjs [work folder]                      everything
//   node tools/heavy.mjs --light 5 -- node tools/forge/effects/build.mjs <work folder> --pack [out folder]   only joins and packs the pictures that are there
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { texture } from '../pack.mjs'
import { writeFile } from 'node:fs/promises'

const [work = '.audit/effects/cells', only, out = 'assets/effects'] = process.argv.slice(2)
const folder = resolve(work), CELL = 256
const list = (name, count) => Array.from({ length: count }, (_, i) => `${name}_${String(i).padStart(2, '0')}`)
const four = name => [0, 1, 2, 3].map(i => `${name}_${i}`)
/** The same places as in src/render/effects/sheet.ts. */
const sprites = {
  0: list('burst', 32), 32: list('jet', 24), 56: list('puff', 24), 80: ['glow', 'spark', 'needle', 'drop', 'mist', 'bubble', 'froth'],
  88: four('flash'), 96: list('splash', 16), 112: [0, 1, 2].flatMap(i => [0, 1, 2].map(f => `flame_${i}${f}`))
}
const marks = Object.fromEntries(['chip', 'chips', 'dent', 'crack', 'scorch', 'scuff', 'wet', 'burst'].map((name, i) => [i * 4, four(name)]))

if (only !== '--pack') {
  mkdirSync(folder, { recursive: true })
  for (const args of [['tools/heavy.mjs', '--light', '5', '--', process.execPath, 'tools/forge/effects/gas.mjs', folder], ['tools/forge/blender.mjs', '--light', 'tools/forge/effects/shapes.py', folder],
    ['tools/heavy.mjs', '--light', '5', '--', process.execPath, 'tools/forge/effects/build.mjs', folder, '--pack']]) {
    const run = spawnSync(process.execPath, args, { stdio: 'inherit', windowsHide: true })
    if (run.status) process.exit(run.status)
  }
} else {
  await join_('sprites', sprites, 16, 8)
  await join_('marks', marks, 8, 4)
}

async function join_(name, cells, columns, rows) {
  const parts = Object.entries(cells).flatMap(([first, names]) => names.map((file, i) => {
    const at = Number(first) + i
    return { input: join(folder, file + '.png'), left: at % columns * CELL, top: Math.floor(at / columns) * CELL }
  }))
  // Alpha is a plain channel here, so nothing may be multiplied by it.
  const sheet = Buffer.alloc(columns * CELL * rows * CELL * 4)
  for (let i = 0; i < sheet.length; i += 4) sheet[i] = sheet[i + 1] = 128
  await Promise.all(parts.map(async ({ input, left, top }) => {
    const { data, info } = await sharp(input).raw().toBuffer({ resolveWithObject: true })
    if (info.channels !== 4 || info.width !== CELL) throw new Error(input + ' has the wrong format')
    for (let y = 0; y < CELL; y++) data.copy(sheet, ((top + y) * columns * CELL + left) * 4, y * CELL * 4, (y + 1) * CELL * 4)
  }))
  const picture = join(folder, name + '.sheet.png')
  await sharp(sheet, { raw: { width: columns * CELL, height: rows * CELL, channels: 4 } }).png().toFile(picture)
  await writeFile(`${out}/${name}.ktx2`, await texture(picture, { kind: 'mask', lambda: 0.75 }))
  rmSync(picture)
  console.log(`${out}/${name}.ktx2`)
}
