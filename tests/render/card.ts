// A graphics card for tests that draws nothing. It answers what three.js asks of WebGL 2, and builds its programs one after another like Firefox:
// nobody can see whether one is ready, and whoever asks for one stops the page until all that were sent before are done.
// A program is done when the test counts `done` up. The first `faulty` fences fail, or are not even made if it is `silent` about them.
type Program = { text: string; sent: number; again: boolean }
export function createCard({ broken = (_text: string, _again: boolean): boolean => false, faulty = 0, silent = false } = {}) {
  const numbers = new Map<string, number>(), number = (name: string) => numbers.get(name) ?? numbers.set(name, 5000 + numbers.size).get(name)!
  const limits: Record<string, unknown> = { MAX_TEXTURE_SIZE: 16384, MAX_TEXTURE_IMAGE_UNITS: 16, MAX_UNIFORM_BLOCK_SIZE: 65536, UNIFORM_BUFFER_OFFSET_ALIGNMENT: 256 }
  const card = {
    /** How many were sent, and how many of them are done. */
    sent: 0, done: 0,
    /** The most that were under way at a time, and how often the page had to stand still for one. */
    most: 0, stops: 0,
    /** How often the page looked whether the card is done. */
    looks: 0,
    /** Fences without any work for the card before them. The driver of a real one lets the page wait a second for each. */
    idle: 0,
    canvas: null as unknown as HTMLCanvasElement,
    texts: [] as string[],
    lost: false, losses: 0,
    /** What was made before a loss is worth nothing afterwards. */
    lose() { card.lost = true; card.losses++; card.done = card.sent; card.canvas.dispatchEvent(new Event('webglcontextlost')) },
    restore() { card.lost = false; card.canvas.dispatchEvent(new Event('webglcontextrestored')) },
  }
  const asked = (program: Program) => { if (program.sent > card.done) { card.stops++; card.done = card.sent } }
  // Firefox stops the page when it has sent something 70 times and the card has not answered yet.
  let unanswered = 0, work = false
  const send = () => { unanswered = card.sent > card.done ? unanswered + 1 : 0; if (unanswered > 70) { card.stops++; card.done = card.sent; unanswered = 0 } }
  const known: Record<string, (...what: any[]) => unknown> = {
    getExtension: name => /color_buffer|float_linear|clip_control/.test(name) ? new Proxy({}, { get: (_, key) => /^[A-Z0-9_]+$/.test(String(key)) ? number(String(key)) : () => null }) : null,
    getParameter: which => { const name = [...numbers].find(([, value]) => value === which)?.[0] ?? ''; return limits[name] ?? (/BOX|VIEWPORT|VALUE|RANGE/.test(name) ? [0, 0, 64, 64] : /VENDOR|RENDERER|VERSION/.test(name) || !name ? 'stand-in' : 16) },
    createShader: type => ({ type }), shaderSource: (shader, text) => { shader.text = text }, createProgram: () => ({ text: '', sent: 0 }),
    attachShader: (program, shader) => { program.text += shader.text },
    linkProgram: program => { program.sent = ++card.sent; program.again = card.texts.includes(program.text); card.texts.push(program.text); card.most = Math.max(card.most, card.sent - card.done) },
    getProgramParameter: program => { if (card.lost) return null; asked(program); return !broken(program.text, program.again) },
    getUniformBlockIndex: program => { asked(program); return 0 }, getUniformLocation: program => { asked(program); return {} },
    getProgramInfoLog: () => '', getShaderInfoLog: () => '', getShaderSource: shader => shader.text, getActiveUniforms: () => [],
    copyBufferSubData: () => { work = true },
    fenceSync: () => { if (!work) card.idle++; work = false; const bad = faulty-- > 0; return bad && silent ? null : { bad, after: card.sent, losses: card.losses } }, clientWaitSync: (sync, flags) => { card.looks++; if (flags) send(); return number(sync.bad || card.lost || sync.losses < card.losses ? 'WAIT_FAILED' : sync.after > card.done ? 'TIMEOUT_EXPIRED' : 'ALREADY_SIGNALED') }, flush: () => send(), getSyncParameter: () => number('SIGNALED'),
    checkFramebufferStatus: () => number('FRAMEBUFFER_COMPLETE'), getSupportedExtensions: () => [], getContextAttributes: () => ({}), isContextLost: () => card.lost, getError: () => 0, getAttribLocation: () => 0,
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
  }
  const gl = new Proxy({} as Record<string, unknown>, {
    get: (own, key) => typeof key !== 'string' ? undefined : own[key] ?? known[key] ?? (/^[A-Z0-9_]+$/.test(key) ? number(key) : /^drawingBuffer/.test(key) ? 64 : /^create/.test(key) ? () => ({}) : () => undefined),
  })
  card.canvas = Object.assign(new EventTarget(), { setAttribute() {}, width: 64, height: 64, style: {}, getContext: (kind: string) => kind === 'webgl2' ? gl : null }) as unknown as HTMLCanvasElement
  return card
}
