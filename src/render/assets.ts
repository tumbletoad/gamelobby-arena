// Reads models and textures from memory. The game frame has no network, so nothing here fetches a file.
import {
  IntType, LinearFilter, LinearMipmapLinearFilter, LoadingManager, RepeatWrapping, SRGBColorSpace, NoColorSpace,
  RGBA_ASTC_4x4_Format, RGBA_BPTC_Format, RGB_BPTC_UNSIGNED_Format, RGBA_S3TC_DXT1_Format, RGBA_S3TC_DXT5_Format, RGB_ETC1_Format, RGB_ETC2_Format, RGBA_ETC2_EAC_Format, RGB_PVRTC_4BPPV1_Format, RGBA_PVRTC_4BPPV1_Format,
  type AnimationClip, type CompressedTexture, type Group, type Mesh, type Texture, type WebGPURenderer,
} from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { turn } from './awake.ts'
import { forget, note, timed } from './trace.ts'

export type Load = (path: string) => Promise<ArrayBuffer>
export interface Model { scene: Group; animations: AnimationClip[] }
/** `color` is sRGB, `data` holds normals and masks, `light` is HDR and does not repeat. */
export type TextureUse = 'color' | 'data' | 'light'

/** Seconds without a sign of life from a decoder that has work. */
const PATIENCE = 20
/** A promise that nobody waits for ends silently in a worker. This turns it into an error that reaches the page. */
const loud = 'self.addEventListener("unhandledrejection", event => { throw event.reason });\n'

export class Assets {
  anisotropy = 8
  /** Textures of 1024 pixels and more leave out this many of their largest pictures. Counts for what is read from now on. */
  skip = 0
  /** Reads a file of the core package. The library of surfaces travels with the map, so its files come from there. */
  readonly load: Load
  private textures!: KTX2Loader
  private decoder: Promise<void> | undefined
  /** The picture was given up. */
  private over = false
  /** What the card before a loss knew and the one after it does not. */
  private missing: string[] = []
  /** Ends the decoder that has begun. */
  private close = () => {}
  /** Rejects when the decoder of textures does not work. Without it everybody would wait for its answer forever. */
  private readonly broken: Promise<never>
  private fail!: (reason: Error) => void
  private watch: ReturnType<typeof setInterval> | undefined
  private readonly cache = new Map<string, Promise<Texture>>()
  private readonly models = new Map<string, Promise<Model>>()
  /** How to get the packed file of a texture again. Unpacked pictures leave the memory of the page once they are on the card, and a new device needs them again. */
  private readonly files = new Map<CompressedTexture, () => Promise<ArrayBuffer>>()
  /** Hears of every model and texture that is done, and how many were asked for. */
  onwork: (done: number, asked: number) => void = () => {}
  private done = 0
  private asked = 0
  private unpack!: (file: ArrayBuffer) => Promise<CompressedTexture>

  constructor(core: Load, map = core) {
    this.load = path => this.wanted(() => (path.startsWith('surfaces/') ? map : core)(path))
    this.broken = new Promise((_, fail) => { this.fail = fail })
    this.broken.catch(() => clearInterval(this.watch))
  }

  /**
   * Does one step of loading. Once the picture is given up no step begins, and one that is under way never answers. So nobody goes on with what it brings, and
   * nobody hears of an error that only comes from the end. Every error before that is a real one.
   */
  private async wanted<T>(step: () => Promise<T>): Promise<T> {
    if (!this.over) try {
      const made = await step()
      if (!this.over) return made
    } catch (error) { if (!this.over) throw error }
    return never()
  }

  async prepare(renderer: WebGPURenderer): Promise<void> {
    // After a lost device the same decoder goes on, also when it was still on its way. Two side by side would hand every file around in a circle for ever.
    const { decoder } = this
    // Whoever tries again after an error begins with a new one.
    if (!decoder) return this.decoder = this.start(renderer).catch(error => { this.decoder = undefined; throw error })
    await decoder
    if (this.over) return never()
    this.move(renderer)
    return this.refill()
  }
  /** The decoder for KTX2 comes from `basis/basis_transcoder.js` and `.wasm` in the core assets. */
  private async start(renderer: WebGPURenderer): Promise<void> {
    const manager = new LoadingManager()
    // Asks for the formats of the card at once. When the files are there the renderer may be a lost one, and `move` asks the next one.
    const textures = new KTX2Loader(manager).setTranscoderPath('./').setWorkerLimit(4).detectSupport(renderer as any)
    const [script, binary] = await Promise.all([this.load('basis/basis_transcoder.js'), this.load('basis/basis_transcoder.wasm')])
    if (this.over) return never()
    let started = false
    const begin = async () => {
      const urls: string[] = [], url = (content: ArrayBuffer | string, type: string, before = '') => { const made = URL.createObjectURL(new Blob([before, content], { type })); urls.push(made); return made }
      try {
        const known: Record<string, string> = { 'basis_transcoder.js': url(script, 'text/javascript', loud), 'basis_transcoder.wasm': url(binary, 'application/wasm') }
        manager.setURLModifier(path => known[path.slice(path.lastIndexOf('/') + 1)] ?? path)
        const done = textures.init()
        started = true
        await done
      } finally { for (const url of urls) URL.revokeObjectURL(url) }
    }
    const ready = begin()
    // three.js counts a loader from its start and gives it an address when it is ready. So one that has started ends once, and only after it is ready or has failed.
    this.close = () => { this.close = () => {}; void ready.catch(() => {}).then(() => { if (started) textures.dispose() }) }
    this.textures = textures
    await this.wanted(() => ready.catch(error => { this.close(); throw error }))
    if (this.over) return never()
    const parse = textures.parse.bind(textures)
    this.unpack = file => this.wanted(() => Promise.race([new Promise<CompressedTexture>((done, fail) => parse(file, done, fail)), this.broken]))
    // Models bring textures of their own to the same decoder.
    textures.parse = (file, done, fail) => { void this.read(file).then(done, fail) }
    const { workerConfig } = textures as any
    note('textures can be ' + Object.keys(workerConfig).filter(key => workerConfig[key] === true).map(key => key.replace('Supported', '')).join(' '))
    this.listen(textures)
  }
  /** The decoder goes on for another card, which may know other formats. */
  private move(renderer: WebGPURenderer): void {
    const { textures } = this as any, old = textures.workerConfig, now = textures.detectSupport(renderer).workerConfig, names = Object.keys(now)
    if (names.every(name => now[name] === old[name])) return
    // What is unpacked already keeps its format, also when its pictures come again. So from then on only those count that both cards know.
    if (this.files.size) for (const name of names) now[name] &&= old[name]
    this.missing = names.filter(name => old[name] && !now[name])
    for (const texture of this.files.keys()) this.check(texture)
    // A worker keeps the formats it began with. One that is busy now may still bring a texture for the old card, and `check` finds it.
    if (!textures.workerPool.workerStatus) textures.workerPool.dispose()
  }
  /** A clear error instead of a broken picture. */
  private check({ format }: CompressedTexture): void {
    const family = FAMILIES.get(format)
    if (!family || !this.missing.includes(family)) return
    const error = new Error(`The new graphics device cannot read ${family.replace('Supported', '')} textures`)
    // A model would come without its picture, because its loader only names the error.
    this.fail(error)
    throw error
  }
  /** Unpacks a texture. The browser keeps the packed file outside the page, unless `again` finds it elsewhere. */
  private async read(file: ArrayBuffer, again?: () => Promise<ArrayBuffer>, less = true): Promise<CompressedTexture> {
    await this.wanted(turn)
    if (!again) { const packed = new Blob([file]); again = () => packed.arrayBuffer() }
    const texture = await this.unpack(file), pictures = texture.mipmaps!
    if (this.over) return never()
    this.check(texture)
    if (less) for (let i = 0; i < this.skip && pictures.length > 8 && pictures[0]!.width >= 1024; i++) {
      pictures.shift()
      Object.assign(texture.image as object, { width: pictures[0]!.width, height: pictures[0]!.height })
    }
    this.files.set(texture, again)
    texture.addEventListener('dispose', () => this.files.delete(texture))
    texture.onUpdate = () => { for (const picture of pictures) (picture as { data: unknown }).data = null }
    return texture
  }
  /** Reads again what only the lost device had. */
  private async refill(): Promise<void> {
    await Promise.all([...this.files].map(async ([texture, again]) => {
      const pictures = texture.mipmaps!
      if (pictures.every(({ data }) => data)) return
      const all = (await this.unpack(await again())).mipmaps!
      if (this.over) return never()
      for (const [i, { data }] of all.slice(-pictures.length).entries()) pictures[i]!.data = data
    }))
  }
  /** Lets go of what only the start needs. The decoder starts again when somebody asks for a texture. */
  rest(): void {
    this.models.clear()
    if (!this.textures.workerPool.workerStatus) this.textures.workerPool.dispose()
  }
  /** Notices when a worker of the decoder fails or falls silent. */
  private listen({ workerPool: pool }: KTX2Loader): void {
    const make = pool.workerCreator
    let quiet = 0
    pool.setWorkerCreator(() => {
      if (this.over) throw new Error('Nobody needs a decoder any more')
      const worker = make()
      worker.addEventListener('message', () => { quiet = 0 })
      worker.addEventListener('error', event => this.fail(new Error(`The texture decoder failed. ${event.message || 'Its worker did not start.'}`)))
      return worker
    })
    // Counts turns of the timer instead of the clock, so a computer that slept is not taken for a decoder that hangs.
    this.watch = setInterval(() => {
      quiet = pool.workerStatus ? quiet + 1 : 0
      if (quiet >= PATIENCE) this.fail(new Error(`The texture decoder gave no answer for ${PATIENCE} seconds.`))
    }, 1000)
  }

  /** A GLB file. Its materials still have to go through `materials.adopt`. The same file is read once, and its models share geometry and textures. */
  model(file: ArrayBuffer): Promise<Model> { return this.wanted(() => this.count(this.copy(file))) }
  private async count<T>(work: Promise<T>): Promise<T> {
    this.asked++
    const made = await work
    if (this.over) return never()
    this.onwork(++this.done, this.asked)
    return made
  }
  private async copy(file: ArrayBuffer): Promise<Model> {
    const key = fingerprint(file)
    let read = this.models.get(key)
    if (!read) this.models.set(key, read = timed(`model ${Math.round(file.byteLength / 1000)} kB`, this.parse(file)))
    const { scene, animations } = await read
    return { scene: clone(scene) as Group, animations: [...animations] }
  }
  private async parse(file: ArrayBuffer): Promise<Model> {
    // Many files can arrive in one message. Each gets a turn of its own, so the page stays awake.
    await this.wanted(turn)
    const loader = new GLTFLoader().setKTX2Loader(this.textures).setMeshoptDecoder(MeshoptDecoder)
    const { scene, animations } = await this.wanted(() => Promise.race([loader.parseAsync(file, ''), this.broken]))
    scene.traverse(object => {
      // Read as whole numbers. As fractions Direct3D 11 cannot take them, and WebGL would build the shader again at the first picture.
      const joints = (object as Mesh).geometry?.getAttribute('skinIndex') as any
      if (joints) joints.gpuType = (joints.data ?? joints).gpuType = IntType
    })
    return { scene, animations }
  }

  async texture(file: ArrayBuffer, use: TextureUse, again?: () => Promise<ArrayBuffer>): Promise<Texture> {
    const texture = await this.count(this.read(file, again, use !== 'light'))
    texture.colorSpace = use === 'color' ? SRGBColorSpace : NoColorSpace
    texture.magFilter = LinearFilter
    if (texture.mipmaps!.length > 1) texture.minFilter = LinearMipmapLinearFilter
    if (use !== 'light') {
      texture.wrapS = texture.wrapT = RepeatWrapping
      texture.anisotropy = this.anisotropy
    }
    return texture
  }

  /** A texture. Asking twice gives the same one. */
  shared(path: string, use: TextureUse): Promise<Texture> {
    let texture = this.cache.get(path)
    if (!texture) this.cache.set(path, texture = this.wanted(() => timed('texture ' + path, this.load(path).then(file => this.texture(file, use, () => this.load(path)))).catch(error => {
      // Whoever asks again gets another try.
      this.cache.delete(path)
      throw new Error(`The texture ${path} could not be read. ${error?.message ?? error}`)
    })))
    return texture
  }

  /** A JSON file. */
  async data<T>(path: string): Promise<T> { return JSON.parse(new TextDecoder().decode(await this.load(path))) as T }

  /** Gives up everything, also what is still on its way. */
  dispose(): void {
    if (this.over) return
    this.over = true
    forget()
    clearInterval(this.watch)
    // Otherwise this promise would hold everybody who waits for the decoder, and their files.
    this.fail(new Error('Nobody needs textures any more'))
    this.close()
    for (const texture of this.cache.values()) void texture.then(texture => texture.dispose(), () => {})
    this.cache.clear()
    this.files.clear()
    this.models.clear()
  }
}

/**
 * For whoever asks after the end. Nothing refers to this promise, so it leaves the memory together with everybody who waits for it. The round may wait here for
 * ever too. That is fine, because whoever ends the assets has told the lobby before or is on the way out.
 */
const never = () => new Promise<never>(() => {})

/** What a card has to know for each format of the decoder. Every card takes plain pixels. */
const FAMILIES = new Map<number, string>([
  [RGBA_ASTC_4x4_Format, 'astcSupported'], [RGBA_BPTC_Format, 'bptcSupported'], [RGB_BPTC_UNSIGNED_Format, 'bptcSupported'], [RGBA_S3TC_DXT1_Format, 'dxtSupported'], [RGBA_S3TC_DXT5_Format, 'dxtSupported'],
  [RGB_ETC2_Format, 'etc2Supported'], [RGBA_ETC2_EAC_Format, 'etc2Supported'], [RGB_ETC1_Format, 'etc1Supported'], [RGB_PVRTC_4BPPV1_Format, 'pvrtcSupported'], [RGBA_PVRTC_4BPPV1_Format, 'pvrtcSupported'],
])

/** Length and content of a file in one word. */
function fingerprint(file: ArrayBuffer): string {
  const words = new Uint32Array(file, 0, file.byteLength >> 2)
  let hash = 0x811c9dc5
  for (let i = 0; i < words.length; i++) hash = Math.imul(hash ^ words[i]!, 0x01000193)
  return `${file.byteLength} ${hash >>> 0}`
}
