// Stands in for the KTX2 decoder of three.js. It gives textures of the right size, format and number of levels, without their pictures.
import { CompressedTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, RGBA_BPTC_Format, RGB_BPTC_UNSIGNED_Format, UnsignedByteType } from 'three/webgpu'

export class KTX2Loader {
  workerConfig = {}
  workerPool = { workerStatus: 0, workerCreator: () => ({}), setWorkerCreator() {}, dispose() {} }
  setTranscoderPath() { return this }
  setWorkerLimit() { return this }
  detectSupport() { return this }
  async init() {}
  dispose() {}
  load(url: string, done: (texture: CompressedTexture) => void, _: unknown, fail: (error: unknown) => void) {
    fetch(url).then(answer => answer.arrayBuffer()).then(file => this.parse(file, done, fail)).catch(fail)
  }
  parse(file: ArrayBuffer, done: (texture: CompressedTexture) => void, _fail: (error: unknown) => void) {
    const view = new DataView(file), width = view.getUint32(20, true), height = Math.max(1, view.getUint32(24, true)), levels = Math.max(1, view.getUint32(40, true))
    // The colour model in the description of the data. These two hold light.
    const light = [167, 168].includes(view.getUint8(view.getUint32(48, true) + 12))
    const pictures = Array.from({ length: levels }, (_, i) => {
      const w = Math.max(1, width >> i), h = Math.max(1, height >> i)
      return { data: new Uint8Array(Math.ceil(w / 4) * Math.ceil(h / 4) * 16), width: w, height: h }
    })
    const texture = new CompressedTexture(pictures, width, height, light ? RGB_BPTC_UNSIGNED_Format : RGBA_BPTC_Format, light ? HalfFloatType : UnsignedByteType)
    texture.minFilter = levels === 1 ? LinearFilter : LinearMipmapLinearFilter
    texture.magFilter = LinearFilter
    texture.generateMipmaps = false
    texture.needsUpdate = true
    done(texture)
  }
}
