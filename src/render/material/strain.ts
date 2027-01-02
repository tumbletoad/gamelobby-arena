// The lines in a shield that gives way: cracks as in clear plastic that is bent too far. Made once while the game loads, in some thirty milliseconds, as a picture that goes on over its edges.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGFormat, UnsignedByteType } from 'three/webgpu'
import { createRandom } from '../../sim/random.ts'

const SIZE = 256
/** Metres that the picture is wide, and the distance that is 1 in it, as a part of its width. */
export const TILE = 0.7, SPAN = 0.07
/** Long cracks run away from a hit, around which the picture is bent once. The fine ones end at each other, so no cell looks like another. */
const LONG = 15, FINE = 62

/** How far each point is from the next line: in red from a long one, in green from a fine one. */
export function crazing(): DataTexture {
  const random = createRandom(29), data = new Uint8Array(SIZE * SIZE * 2), far = new Float32Array(SIZE * SIZE)
  for (const channel of [0, 1]) {
    const lines = new Int32Array(SIZE * SIZE), all = channel ? FINE : LONG
    for (let crack = 1; crack <= all; crack++) {
      const x = channel ? random() * SIZE : (crack + 0.7 * random()) / all * SIZE, y = channel ? random() * SIZE : 0, straight = channel ? random() * 7 : Math.PI / 2
      for (const side of channel ? [0, Math.PI] : [0]) {
        let px = x, py = y, way = straight + side
        for (let went = 0; went < (channel ? 0.34 * SIZE : SIZE * (0.45 + 0.55 * random())); went += 0.5) {
          // It runs straight for a while and then takes another way. A long one always turns back to its own.
          if (random() < 0.02) way = (channel ? way : straight + side) + (random() - 0.5) * 0.9
          px += Math.cos(way) * 0.5; py += Math.sin(way) * 0.5
          const at = (Math.floor(py) & SIZE - 1) * SIZE + (Math.floor(px) & SIZE - 1)
          if (lines[at] && lines[at] !== crack) break
          lines[at] = crack
        }
      }
    }
    for (let i = 0; i < far.length; i++) far[i] = lines[i] ? 0 : 1e3
    // Two rounds each way, because what counts may come from over the edge.
    for (let pass = 0; pass < 4; pass++) for (let i = 0; i < far.length; i++) {
      const at = pass % 2 ? far.length - 1 - i : i, step = pass % 2 ? -1 : 1, x = at % SIZE, row = at - x, above = (row - step * SIZE) & far.length - 1
      const before = x - step & SIZE - 1, after = x + step & SIZE - 1
      far[at] = Math.min(far[at]!, far[row + before]! + 1, far[above + x]! + 1, far[above + before]! + Math.SQRT2, far[above + after]! + Math.SQRT2)
    }
    far.forEach((d, i) => { data[i * 2 + channel] = Math.min(1, d / SIZE / SPAN) * 255 })
  }
  const picture = new DataTexture(data, SIZE, SIZE, RGFormat, UnsignedByteType)
  picture.wrapS = picture.wrapT = RepeatWrapping
  picture.magFilter = LinearFilter; picture.minFilter = LinearMipmapLinearFilter
  picture.generateMipmaps = true; picture.anisotropy = 4; picture.needsUpdate = true
  return picture
}
