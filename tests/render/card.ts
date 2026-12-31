// A graphics card for tests that draws nothing. It answers what three.js asks of WebGL 2, and builds its programs one after another like Firefox:
// nobody can see whether one is ready, and whoever asks for one stops the page until all that were sent before are done.
// A program is done when the test counts `done` up. The first `faulty` fences fail, or are not even made if it is `silent` about them.
// It makes no buffer when `empty` says so for its number. A fence without work before it is answered late. With `parallel` it is one like Chrome, which
// says whether a program is done. With `same` everybody gets the same context, as from a browser.
type Program = { text: string; sent: number; again: boolean }
const DONE = 0x91B1
export function createCard({ broken = (_text: string, _again: boolean): boolean => false, faulty = 0, silent = false, empty = (_buffer: number): boolean => false, parallel = false, same = false } = {}) {
  const numbers = new Map<string, number>(), number = (name: string) => numbers.get(name) ?? numbers.set(name, 5000 + numbers.size).get(name)!, name = (number: number) => [...numbers].find(([, value]) => value === number)?.[0] ?? ''
  const limits: Record<string, unknown> = { MAX_TEXTURE_SIZE: 16384, MAX_TEXTURE_IMAGE_UNITS: 16, MAX_UNIFORM_BLOCK_SIZE: 65536, UNIFORM_BUFFER_OFFSET_ALIGNMENT: 256 }
  const card = {
    /** How many were sent, and how many of them are done. */
    sent: 0, done: 0,
    /** The most that were under way at a time, and how often the page had to stand still for one. */
    most: 0, stops: 0,
    /** How often the page looked whether the card is done. */
    looks: 0,
    /** Calls about times. The card offers its timer to everybody. */
    timed: 0,
    /** Fences without any work for the card before them. The driver of a real one lets the page wait a second for each. */
    idle: 0,
    canvas: null as unknown as HTMLCanvasElement,
    texts: [] as string[],
    /** Calls that a real one answers with an error, and calls with something that a loss has taken away. Deleting that is allowed. */
    errors: [] as string[], dead: [] as string[],
    /** All calls so far, and those that somebody made with the context from before a loss after it was back. */
    calls: 0, late: [] as string[],
    buffers: 0, bound: new Map<string, object | null>(), deleted: [] as object[],
    lost: false, losses: 0,
    /** What was made before a loss is worth nothing afterwards. */
    lose() { card.drop(); card.canvas.dispatchEvent(new Event('webglcontextlost')) },
    /** The moment before the browser says a word of it. */
    drop() { if (!card.lost) card.losses++; card.lost = true; card.done = card.sent },
    restore() { card.lost = false; card.canvas.dispatchEvent(new Event('webglcontextrestored')) },
  }
  const asked = (program: Program) => { if (program.sent > card.done) { card.stops++; card.done = card.sent } }
  // Firefox counts what the page sends. With the 20th it asks for an answer, which comes once all before it is done and lets the count begin again. After 70 it stops the page.
  let unanswered = 0, answer = Infinity, work = false
  const send = () => {
    const again = () => { unanswered = 0; answer = Infinity }
    if (card.done >= answer) again()
    if (++unanswered === 20) answer = card.sent
    else if (unanswered > 70) { if (card.sent > card.done) card.stops++; card.done = card.sent; again() }
  }
  const known: Record<string, (...what: any[]) => unknown> = {
    getExtension: name => /timer_query/.test(name) ? { queryCounterEXT: () => { card.timed++ }, TIMESTAMP_EXT: number('TIMESTAMP_EXT'), TIME_ELAPSED_EXT: number('TIME_ELAPSED_EXT'), GPU_DISJOINT_EXT: number('GPU_DISJOINT_EXT') } : name === 'KHR_parallel_shader_compile' ? parallel ? { COMPLETION_STATUS_KHR: DONE } : null : /color_buffer|float_linear|clip_control/.test(name) ? new Proxy({}, { get: (_, key) => /^[A-Z0-9_]+$/.test(String(key)) ? number(String(key)) : () => null }) : null,
    getParameter: which => { const what = name(which); return limits[what] ?? (/BOX|VIEWPORT|VALUE|RANGE/.test(what) ? [0, 0, 64, 64] : /VENDOR|RENDERER|VERSION/.test(what) || !what ? 'stand-in' : 16) },
    createShader: type => ({ type }), shaderSource: (shader, text) => { shader.text = text }, createProgram: () => ({ text: '', sent: 0 }),
    attachShader: (program, shader) => { program.text += shader.text },
    linkProgram: program => { program.sent = ++card.sent; program.again = card.texts.includes(program.text); card.texts.push(program.text); card.most = Math.max(card.most, card.sent - card.done) },
    getProgramParameter: (program, what) => { if (what === DONE) return card.lost || (born.get(program) === card.losses ? program.sent <= card.done : null); if (card.lost) return null; asked(program); return !broken(program.text, program.again) },
    getUniformBlockIndex: program => { asked(program); return 0 }, getUniformLocation: program => { asked(program); return {} },
    // Anything large goes off by itself, and what was collected before it too.
    getProgramInfoLog: () => '', getShaderInfoLog: () => '', getShaderSource: shader => shader.text, getActiveUniforms: () => [],
    createBuffer: () => empty(++card.buffers) ? null : {}, deleteBuffer: buffer => { if (buffer) card.deleted.push(buffer) },
    bindBuffer: (target, buffer) => { card.bound.set(name(target), buffer) }, bufferData: (target, data) => { if (!card.bound.get(name(target))) card.errors.push('bufferData'); if (data?.byteLength > 100_000) { send(); send() } },
    copyBufferSubData: () => { if (card.bound.get('COPY_READ_BUFFER') && card.bound.get('COPY_WRITE_BUFFER')) work = true; else card.errors.push('copyBufferSubData') },
    fenceSync: () => { const late = work ? 0 : 10; if (late) card.idle++; work = false; const bad = faulty-- > 0; return bad && silent ? null : { bad, late, after: card.sent } }, clientWaitSync: (sync, flags) => { card.looks++; if (flags) send(); return number(sync.bad || card.lost || born.get(sync)! < card.losses ? 'WAIT_FAILED' : sync.after > card.done || sync.late-- > 0 ? 'TIMEOUT_EXPIRED' : 'ALREADY_SIGNALED') }, flush: () => send(), getSyncParameter: sync => card.lost || born.get(sync)! < card.losses ? null : number(sync.after > card.done ? 'UNSIGNALED' : 'SIGNALED'),
    checkFramebufferStatus: () => number('FRAMEBUFFER_COMPLETE'), getSupportedExtensions: () => [], getContextAttributes: () => ({}), isContextLost: () => card.lost, getError: () => 0, getAttribLocation: () => 0,
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
  }
  /** What the card has made, with the losses until then. */
  const born = new WeakMap<object, number>()
  const call = (key: string, since: number) => (...what: any[]) => {
    card.calls++
    if (/Query/.test(key)) card.timed++
    if (!card.lost && since < card.losses) card.late.push(key)
    if (!card.lost && !key.startsWith('delete') && what.some(one => one && born.has(one) && born.get(one)! < card.losses)) card.dead.push(key)
    const made = known[key] ? known[key](...what) : /^create/.test(key) ? {} : undefined
    if (/^create|^fenceSync/.test(key) && made) born.set(made as object, card.losses)
    return made
  }
  // The browser hands out the same one again after a loss. Here each renderer gets its own, so the test knows who calls.
  let only: object | undefined
  const context = (since: number) => new Proxy({} as Record<string, unknown>, {
    get: (own, key) => typeof key !== 'string' ? undefined : own[key] ?? (/^[A-Z0-9_]+$/.test(key) ? number(key) : /^drawingBuffer/.test(key) ? 64 : own[key] = call(key, since)),
  })
  card.canvas = Object.assign(new EventTarget(), { setAttribute() {}, width: 64, height: 64, style: {}, getContext: (kind: string) => kind !== 'webgl2' ? null : same ? only ??= context(Infinity) : context(card.losses) }) as unknown as HTMLCanvasElement
  return card
}
