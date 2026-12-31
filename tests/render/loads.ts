// Finds out where the shaders of whole pictures read. It takes every `textureLoad` out of the written text of a fragment shader, works out its pixel for every
// pixel of the target, and counts those outside the texture. What only the card can know, such as a colour, takes the worst values there are.
type Kind = 'f32' | 'i32' | 'u32' | 'bool'
/** One value as pieces of JavaScript, one per number. `any` is one that nobody knows. */
interface Value { kind: Kind; parts: string[]; any?: true }
interface Load { text: string; group: number; binding: number; pixel: string[]; guessed: boolean }
interface Shader { loads: Load[]; numbers: { group: number; binding: number; at: number; kind: Kind }[] }
export interface Size { width: number; height: number }

const ANY: Value = { kind: 'f32', parts: ['F', 'F', 'F', 'F'], any: true }
const WORST = [-Infinity, -1e9, -1, -0.5, 0, 0.25, 0.999, 1, 1.5, 1e9, Infinity, NaN]
const round = { f32: (x: string) => `R(${x})`, i32: (x: string) => `(${x}|0)`, u32: (x: string) => `(${x}>>>0)`, bool: (x: string) => x }
// A number that is none can become any whole number.
const to = { f32: (x: string) => `R(${x})`, i32: (x: string) => `I(${x})`, u32: (x: string) => `U(${x})`, bool: (x: string) => x }
const I = (x: number) => x !== x ? 2147483647 : Math.trunc(Math.max(-2147483648, Math.min(2147483647, x)))
const U = (x: number) => x !== x ? 4294967295 : Math.trunc(Math.max(0, Math.min(4294967295, x)))
const wide = (value: Value, n: number): string[] => value.parts.length >= n ? value.parts.slice(0, n) : Array(n).fill(value.parts[0])

/** Where the numbers of a struct lie, as WGSL lays them out. */
function layout(body: string): Map<string, { at: number; kind: Kind; count: number } | null> {
  const found = new Map<string, { at: number; kind: Kind; count: number } | null>()
  let at = 0
  for (const [, name, type] of body.matchAll(/(\w+)\s*:\s*([^,\n]+(?:<[^\n]*>)?)/g)) {
    const vector = /^(?:vec([234])<(\w+)>|(f32|i32|u32))/.exec(type!.trim()), matrix = /^mat([234])x([234])/.exec(type!.trim())
    if (!vector && !matrix) { found.set(name!, null); at = NaN; continue }
    const count = matrix ? 0 : Number(vector![1] ?? 1), align = matrix ? matrix[2] === '2' ? 8 : 16 : [0, 4, 8, 16, 16][count]!, size = matrix ? Number(matrix[1]) * align : count * 4
    at = Math.ceil(at / align) * align
    found.set(name!, matrix || at !== at ? null : { at, kind: (vector![2] ?? vector![3]) as Kind, count })
    at += size
  }
  return found
}

export function read(code: string): Shader {
  const textures = new Map<string, { group: number; binding: number }>(), structs = new Map<string, { group: number; binding: number; members: ReturnType<typeof layout> }>(), numbers: Shader['numbers'] = []
  for (const [, binding, group, name, type] of code.matchAll(/@binding\(\s*(\d+)\s*\)\s*@group\(\s*(\d+)\s*\)\s*var\s+(\w+)\s*:\s*(texture_\w+)/g)) if (/^texture_(depth_)?2d$/.test(type!)) textures.set(name!, { group: +group!, binding: +binding! })
  for (const [, binding, group, name, type] of code.matchAll(/@binding\(\s*(\d+)\s*\)\s*@group\(\s*(\d+)\s*\)\s*var<uniform>\s+(\w+)\s*:\s*(\w+)/g)) {
    const body = new RegExp(`struct ${type} \\{([^}]*)\\}`).exec(code)
    if (body) structs.set(name!, { group: +group!, binding: +binding!, members: layout(body[1]!) })
  }
  const from = code.search(/@fragment\s+fn main/), main = code.slice(from)
  if (from < 0 || code.slice(0, from).includes('textureLoad')) throw new Error('a read outside of main')
  // Every line that gives a name a value. A loop counter and a part of a value count as unknown.
  const given = new Map<string, (string | null)[]>()
  for (const [, name, part, value] of main.matchAll(/^\s*(?:for \( )?(?:let |var )?(\w+)(\.\w+|\[[^\]]*\])?(?:\s*:\s*[\w<>, ]+?)? = ([^;]+);/gm)) given.set(name!, [...given.get(name!) ?? [], part || /for \( var /.test(main.split('\n').find(line => line.includes(`${name} : i32 = ${value}`)) ?? '') ? null : value!])

  const loads: Load[] = []
  for (const { index } of main.matchAll(/textureLoad\(/g)) {
    const names = new Map<string, number>(), text = call(main, index), choices = new Map<string, number>()
    let unknown = false
    // A name with several values takes each of them in turn.
    const once = () => {
      const seen: string[] = [], tree = parse(text), [picture, pixel, ...level] = (tree as Extract<Tree, { call: string }>).of, place = textures.get((picture as { name: string }).name)
      if (!place || level.length !== 1 || !/^u32\( 0(u|\.0)? \)$/.test(/u32\([^()]*\)(?= \)$)/.exec(text)?.[0] ?? '')) throw new Error('an unknown kind of read: ' + text)
      const value = work(pixel!, seen)
      loads.push({ text, ...place, pixel: wide(value, 2).map(value.kind === 'f32' ? to.i32 : x => x), guessed: value.parts.some(part => /\bF\b/.test(part)) })
    }
    const work = (tree: Tree, inside: string[]): Value => {
      if ('number' in tree) return { kind: tree.kind, parts: [tree.number] }
      if ('member' in tree) {
        const of = tree.of
        if ('name' in of && structs.has(of.name)) {
          const { group, binding, members } = structs.get(of.name)!, member = members.get(tree.member)
          if (!member) return ANY
          return { kind: member.kind, parts: Array.from({ length: member.count }, (_, i) => `n[${numbers.push({ group, binding, at: member.at + i * 4, kind: member.kind }) - 1}]`) }
        }
        const value = work(of, inside)
        return value.any ? ANY : { kind: value.kind, parts: [...tree.member].map(letter => value.parts['xyzw'.indexOf(letter) >= 0 ? 'xyzw'.indexOf(letter) : 'rgba'.indexOf(letter)]!) }
      }
      if ('name' in tree) {
        if (tree.name === 'fragCoord') return { kind: 'f32', parts: ['(x+0.5)', '(y+0.5)', '0.5', '1'] }
        const values = given.get(tree.name)
        if (!values || inside.includes(tree.name)) return ANY
        if (values.length > 1) { names.set(tree.name, values.length); if (unknown) return ANY }
        const value = values[choices.get(tree.name) ?? 0]
        return value == null ? ANY : work(parse(value), [...inside, tree.name])
      }
      if ('call' in tree) {
        if (tree.call === 'textureDimensions') { const place = textures.get((tree.of[0] as { name: string }).name); return place ? { kind: 'u32', parts: [`S(${place.group},${place.binding}).width`, `S(${place.group},${place.binding}).height`] } : ANY }
        const vector = /^vec([234])<(\w+)>$/.exec(tree.call), kind = (vector?.[2] ?? tree.call) as Kind
        const known = /^(floor|ceil|abs|min|max|clamp)$/.test(tree.call), all = vector || known || kind in to ? tree.of.map(one => work(one, inside)) : []
        if (vector || kind in to) {
          const n = Number(vector?.[1] ?? 1), parts = all.length === 1 ? all[0]!.any ? Array(n).fill('F') : wide(all[0]!, n) : all.flatMap(one => one.any ? ['F'] : one.parts)
          return { kind, parts: parts.slice(0, n).map(to[kind]) }
        }
        if (!known) return ANY
        const n = Math.max(...all.map(one => one.any ? 1 : one.parts.length)), rows = all.map(one => wide(one, n)), whole = all.find(one => !one.any)?.kind ?? 'f32', piece = (i: number) => rows.map(row => row[i]!)
        if (all.every(one => one.any)) return ANY
        return { kind: whole, parts: Array.from({ length: n }, (_, i) => tree.call === 'clamp' ? `Math.min(Math.max(${piece(i)[0]},${piece(i)[1]}),${piece(i)[2]})` : `Math.${tree.call}(${piece(i).join()})`) }
      }
      if ('minus' in tree) { const value = work(tree.minus, inside); return value.any ? ANY : { kind: value.kind, parts: value.parts.map(part => round[value.kind](`-${part}`)) } }
      const a = work(tree.a, inside), b = work(tree.b, inside)
      if (a.any && b.any || !'+-*/%'.includes(tree.sign)) return ANY
      const kind = a.any ? b.kind : a.kind, n = Math.max(a.any ? 1 : a.parts.length, b.any ? 1 : b.parts.length), [left, right] = [wide(a, n), wide(b, n)]
      return { kind, parts: left.map((part, i) => round[kind](`(${part})${tree.sign}(${right[i]})`)) }
    }
    once()
    const several = [...names]
    if (several.reduce((all, [, n]) => all * n, 1) > 64) { loads.pop(); unknown = true; once(); continue }
    // The first way is there already. The others count up like the digits of a number.
    for (;;) {
      const digit = several.findIndex(([name, n]) => (choices.get(name) ?? 0) < n - 1)
      if (digit < 0) break
      for (const [name] of several.slice(0, digit)) choices.set(name, 0)
      choices.set(several[digit]![0], (choices.get(several[digit]![0]) ?? 0) + 1)
      once()
    }
  }
  return { loads, numbers }
}

/** How many reads of each `textureLoad` leave their texture while a target is filled. Whatever is not known counts once for every pixel that it can throw out. */
export function walk({ loads, numbers }: Shader, target: Size, texture: (group: number, binding: number) => Size, number: (group: number, binding: number, at: number, kind: Kind) => number) {
  const values = numbers.map(one => number(one.group, one.binding, one.at, one.kind)), found: { text: string; outside: number; guessed: boolean }[] = []
  for (const { text, group, binding, pixel: [across, down], guessed } of loads) {
    const { width, height } = texture(group, binding), once = guessed ? 'for (const F of W)' : ''
    const make = (body: string) => (new Function('n', 'S', 'I', 'U', 'R', 'W', 'w', 'h', body) as (...what: unknown[]) => number)(values, texture, I, U, Math.fround, WORST, target.width, target.height)
    // Nearly always the column follows from x alone and the row from y alone. Then a pixel reads inside if both its column and its row do.
    const line = (name: string, end: string, part: string, size: number) => make(`let inside = 0
      line: for (let ${name} = 0; ${name} < ${end}; ${name}++) { ${once} { const u = ${part}; if (!(u >= 0 && u < ${size})) continue line } inside++ }
      return inside`)
    const outside = !/\by\b/.test(across!) && !/\bx\b/.test(down!) ? target.width * target.height - line('x', 'w', across!, width) * line('y', 'h', down!, height) : make(`let out = 0
      for (let y = 0; y < h; y++) pixel: for (let x = 0; x < w; x++) ${once} { const u = ${across}, v = ${down}; if (!(u >= 0 && v >= 0 && u < ${width} && v < ${height})) { out++; continue pixel } }
      return out`)
    found.push({ text, guessed, outside })
  }
  return found
}

/** What one shader reads in one size of target. */
export interface Picture { name: string; target: Size; textures: string; draws: number; found: ReturnType<typeof walk> }
/** Looks at every draw of a device that draws nothing from now on, before the engine asks for it. A shader is walked through once for each size of its target and its textures. */
export function watch(): Map<string, Picture> {
  const pictures = new Map<string, Picture>(), shaders = new Map<string, Shader | null>(), kept = new WeakMap<object, DataView>()
  const { gpu } = navigator as any, ask = gpu.requestAdapter
  gpu.requestAdapter = async () => {
    const adapter = await ask(), give = adapter.requestDevice
    adapter.requestDevice = async () => {
      const device = await give(), { queue } = device, write = queue.writeBuffer
      queue.writeBuffer = (buffer: { size: number }, at: number, data: any, from = 0, size?: number) => {
        const unit = data.BYTES_PER_ELEMENT ?? 1, bytes = size === undefined ? data.byteLength - from * unit : size * unit
        if (!kept.has(buffer)) kept.set(buffer, new DataView(new ArrayBuffer(buffer.size)))
        if (at + bytes <= buffer.size) new Uint8Array(kept.get(buffer)!.buffer).set(new Uint8Array(data.buffer ?? data, (data.byteOffset ?? 0) + from * unit, bytes), at)
        return write(buffer, at, data, from, size)
      }
      return device
    }
    return adapter
  }
  const pass = (globalThis as any).GPURenderPassEncoder.prototype
  for (const name of ['draw', 'drawIndexed']) {
    const draw = pass[name]
    pass[name] = function (...what: unknown[]) {
      const code: string | undefined = this.pipeline.stages.find((one: { stage: string }) => one.stage === 'fragment')?.code
      if (code?.includes('textureLoad') && this.size) {
        if (!shaders.has(code)) shaders.set(code, read(code))
        const shader = shaders.get(code)!, [width, height] = this.size, entry = (group: number, binding: number) => this.groups[group].entries.find((one: { binding: number }) => one.binding === binding).resource
        const texture = (group: number, binding: number): Size => { const { texture: of, level } = entry(group, binding); return { width: Math.max(1, of.width >> level), height: Math.max(1, of.height >> level) } }
        const textures = [...new Set(shader.loads.map(one => { const { width, height } = texture(one.group, one.binding); return `${width}x${height}` }))].join(), key = `${width}x${height} ${textures} ${code}`
        const old = pictures.get(key)
        if (old) old.draws++
        else pictures.set(key, {
          name: this.pipeline.label.replace(/^renderPipeline_/, '').replace(/_\d+$/, ''), target: { width, height }, textures, draws: 1,
          found: walk(shader, { width, height }, texture, (group, binding, at, kind) => {
            const { buffer, offset } = entry(group, binding), bytes = kept.get(buffer)
            return !bytes ? 0 : kind === 'f32' ? bytes.getFloat32(offset + at, true) : kind === 'i32' ? bytes.getInt32(offset + at, true) : bytes.getUint32(offset + at, true)
          }),
        })
      }
      return draw.apply(this, what)
    }
  }
  return pictures
}

type Tree = { number: string; kind: Kind } | { name: string } | { member: string; of: Tree } | { call: string; of: Tree[] } | { minus: Tree } | { sign: string; a: Tree; b: Tree }
/** The text of a call from its name to its last bracket. */
function call(text: string, from: number): string {
  let depth = 0
  for (let i = text.indexOf('(', from); ; i++) if (text[i] === '(') depth++; else if (text[i] === ')' && !--depth) return text.slice(from, i + 1)
}
const RANK = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!=', '<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']]
function parse(text: string): Tree {
  const words = text.match(/(?:vec[234]|mat[234]x[234]|array)<[^>]*>|\d+\.?\d*(?:e[+-]?\d+)?[uif]?|\w+|<<|>>|<=|>=|==|!=|&&|\|\||\S/g)!
  let at = 0
  const take = (word: string) => { if (words[at] !== word) throw new Error(`${word} is missing in ${text}`); at++ }
  const single = (): Tree => {
    const word = words[at++]!
    if (word === '-' || word === '!') return { minus: single() }
    let tree: Tree
    if (word === '(') { tree = chain(0); take(')') }
    else if (/^\d/.test(word)) tree = { number: word.replace(/[uif]$/, ''), kind: word.endsWith('u') ? 'u32' : /[.f]/.test(word) ? 'f32' : 'i32' }
    else if (words[at] === '(') { at++; const of: Tree[] = []; while (words[at] !== ')') { of.push(chain(0)); if (words[at] === ',') at++ } take(')'); tree = { call: word, of } }
    else tree = { name: word }
    for (;;) {
      if (words[at] === '.') { tree = { member: words[at + 1]!, of: tree }; at += 2 }
      else if (words[at] === '[') { at++; chain(0); take(']'); tree = { call: 'element', of: [] } }
      else return tree
    }
  }
  const chain = (rank: number): Tree => {
    if (rank === RANK.length) return single()
    let a = chain(rank + 1)
    while (RANK[rank]!.includes(words[at]!)) { const sign = words[at++]!; a = { sign, a, b: chain(rank + 1) } }
    return a
  }
  return chain(0)
}
