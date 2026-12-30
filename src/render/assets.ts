// Reads models and textures from memory. The game frame has no network, so nothing here fetches a file.
import { IntType, LinearFilter, LinearMipmapLinearFilter, LoadingManager, RepeatWrapping, SRGBColorSpace, NoColorSpace, type AnimationClip, type Group, type Mesh, type Texture, type WebGPURenderer } from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { note, timed } from './trace.ts'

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
  /** Rejects when the decoder of textures does not work. Without it everybody would wait for its answer forever. */
  private readonly broken: Promise<never>
  private fail!: (reason: Error) => void
  private watch: ReturnType<typeof setInterval> | undefined
  private readonly cache = new Map<string, Promise<Texture>>()
  private readonly models = new Map<string, Promise<Model>>()
  private readonly urls: string[] = []

  constructor(core: Load, map = core) {
    this.load = path => (path.startsWith('surfaces/') ? map : core)(path)
    this.broken = new Promise((_, fail) => { this.fail = fail })
    this.broken.catch(() => clearInterval(this.watch))
  }

  /** The decoder for KTX2 comes from `basis/basis_transcoder.js` and `.wasm` in the core assets. */
  async prepare(renderer: WebGPURenderer): Promise<void> {
    // After a lost device the same decoder goes on.
    if (this.textures) return
    const [script, binary] = await Promise.all([this.load('basis/basis_transcoder.js'), this.load('basis/basis_transcoder.wasm')])
    const manager = new LoadingManager()
    const url = (content: ArrayBuffer | string, type: string, before = '') => { const made = URL.createObjectURL(new Blob([before, content], { type })); this.urls.push(made); return made }
    const known: Record<string, string> = { 'basis_transcoder.js': url(script, 'text/javascript', loud), 'basis_transcoder.wasm': url(binary, 'application/wasm') }
    manager.setURLModifier(path => known[path.slice(path.lastIndexOf('/') + 1)] ?? path)
    this.textures = new KTX2Loader(manager).setTranscoderPath('./').setWorkerLimit(4).detectSupport(renderer as any)
    await this.textures.init()
    const { workerConfig } = this.textures as any
    note('textures can be ' + Object.keys(workerConfig).filter(key => workerConfig[key] === true).map(key => key.replace('Supported', '')).join(' '))
    this.listen()
  }
  /** Notices when a worker of the decoder fails or falls silent. */
  private listen(): void {
    const { workerPool: pool } = this.textures, make = pool.workerCreator
    let quiet = 0
    pool.setWorkerCreator(() => {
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
  async model(file: ArrayBuffer): Promise<Model> {
    const key = fingerprint(file)
    let read = this.models.get(key)
    if (!read) this.models.set(key, read = timed(`model ${Math.round(file.byteLength / 1000)} kB`, this.parse(file)))
    const { scene, animations } = await read
    return { scene: clone(scene) as Group, animations: [...animations] }
  }
  private async parse(file: ArrayBuffer): Promise<Model> {
    const loader = new GLTFLoader().setKTX2Loader(this.textures).setMeshoptDecoder(MeshoptDecoder)
    const { scene, animations } = await Promise.race([loader.parseAsync(file, ''), this.broken])
    scene.traverse(object => {
      // Read as whole numbers. As fractions Direct3D 11 cannot take them, and WebGL would build the shader again at the first picture.
      const joints = (object as Mesh).geometry?.getAttribute('skinIndex') as any
      if (joints) joints.gpuType = (joints.data ?? joints).gpuType = IntType
    })
    return { scene, animations }
  }

  async texture(file: ArrayBuffer, use: TextureUse): Promise<Texture> {
    const texture = await Promise.race([new Promise<Texture>((done, fail) => this.textures.parse(file, done as any, fail)), this.broken])
    texture.colorSpace = use === 'color' ? SRGBColorSpace : NoColorSpace
    texture.magFilter = LinearFilter
    const { mipmaps } = texture as any
    if (use !== 'light') for (let i = 0; i < this.skip && mipmaps?.length > 8 && mipmaps[0].width >= 1024; i++) {
      mipmaps.shift()
      Object.assign(texture.image as object, { width: mipmaps[0].width, height: mipmaps[0].height })
    }
    if (mipmaps?.length > 1) texture.minFilter = LinearMipmapLinearFilter
    if (use !== 'light') {
      texture.wrapS = texture.wrapT = RepeatWrapping
      texture.anisotropy = this.anisotropy
    }
    return texture
  }

  /** A texture. Asking twice gives the same one. */
  shared(path: string, use: TextureUse): Promise<Texture> {
    let texture = this.cache.get(path)
    if (!texture) this.cache.set(path, texture = timed('texture ' + path, this.load(path).then(file => this.texture(file, use))).catch(error => { throw new Error(`The texture ${path} could not be read. ${error?.message ?? error}`) }))
    return texture
  }

  /** A JSON file. */
  async data<T>(path: string): Promise<T> { return JSON.parse(new TextDecoder().decode(await this.load(path))) as T }

  dispose(): void {
    clearInterval(this.watch)
    this.textures?.dispose()
    for (const url of this.urls) URL.revokeObjectURL(url)
    for (const texture of this.cache.values()) void texture.then(texture => texture.dispose(), () => {})
    this.cache.clear()
    this.models.clear()
  }
}

/** Length and content of a file in one word. */
function fingerprint(file: ArrayBuffer): string {
  const words = new Uint32Array(file, 0, file.byteLength >> 2)
  let hash = 0x811c9dc5
  for (let i = 0; i < words.length; i++) hash = Math.imul(hash ^ words[i]!, 0x01000193)
  return `${file.byteLength} ${hash >>> 0}`
}
