import { build } from 'esbuild'
import { copyFile, readFile } from 'node:fs/promises'

// The lobby serves exactly two files from a sandboxed origin.
const notices = await Promise.all(['LICENSE', 'node_modules/three/LICENSE'].map(path => readFile(path, 'utf8')))
await build({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/game.js',
  format: 'iife',
  target: 'es2022',
  bundle: true,
  minify: true,
  legalComments: 'inline',
  banner: { js: '/*\n' + notices.join('\n') + '\n*/' },
})
await copyFile('index.html', 'dist/index.html')
