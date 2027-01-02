// Where the drawn figure ends, as a few places that go with every pose. Whatever hides somebody up to a straight edge shows one of them as soon as it shows the armour.
import type { BufferGeometry } from 'three/webgpu'
import type { Bones } from './pose.ts'

/** These joints lie deep in the armour. They come first, so one look is enough for somebody in the open. */
const MIDDLE = ['chest', 'head', 'pelvis']
/** Vertices of the nearest level that reach furthest in some pose, or into a corner between two edges. `node tests/runner/outline.ts` writes them, and tests/runner/outline.test.ts compares them with all levels. */
const VERTICES = {
  body_0: [
    20417, 15504, 21512, 16770, 4109, 11407, 4033, 13181, 22128, 16968, 18418, 19624, 20969, 15808, 14568, 17446, 22158, 21861, 4217, 11572, 20505, 17460, 15564, 12270,
    12487, 7987, 18451, 13137, 16152, 20694, 21840, 16897, 4230, 7732, 17505, 18874, 22422, 22239, 14528, 19617, 16294, 21384, 15709, 16932, 20565, 11604, 4305, 3622,
    13899, 15482, 17340, 21892, 16576, 19685, 3633, 13460, 12212, 21707, 18356, 14785, 3679, 16282, 15667, 20445, 4086, 21356, 4113, 17261, 3605, 17690, 19081, 12480,
    13213, 14648, 6726, 20778, 14141, 15782, 18858, 12467, 20572, 22445, 12206, 8470, 19809, 11268, 4228, 16426, 20679, 17509, 17454, 20378, 14531, 18457, 22204, 21189,
    4282, 20518, 22077, 14565, 21079, 15684, 7754, 13846, 16985, 19619, 19654, 20007, 15309, 13175, 17698, 15246, 4118, 17322, 15725, 18475, 21621, 14136, 16123, 12530,
    8380, 20775, 22113, 21860, 16231, 3637, 13200, 17192, 21918, 16736, 20578, 15813, 15659, 19131, 18460, 11877, 15404, 19594, 17232, 22260, 22583, 11171, 21881, 13211,
    16224, 21166, 17457, 11989, 22287, 13227, 3812, 7734, 17321, 6390, 21325, 15435, 4205, 22590, 4304, 22108, 20513, 17168, 17185, 12265, 16165, 12198, 18860, 14789,
    12463, 17189, 18415, 9146, 9719, 6770, 10484, 20811, 7282, 6295, 15766, 9475, 7076, 20217, 20985, 4583, 11004, 21069, 18105, 15068, 16536, 20154, 5701, 6349,
    9044, 1919, 19883, 5547, 13017, 15243, 10639, 12566, 7248, 14851, 21767, 15847, 18821, 19542, 20850, 14514, 16009, 19302, 11021, 13885, 14280, 1584, 1362, 8336,
    16852, 2525, 17042, 7717, 8020, 21044, 20134, 9352, 19317, 9851, 7080, 12517, 16690, 22457, 20995, 2085, 9693, 6600, 759, 13375, 20454, 5657, 17525, 2112,
    1121, 20683, 2467, 14381, 2368, 15315, 1871, 21782, 15821, 646, 2700, 16133, 6282, 9515, 20009, 10377, 15322, 6735, 14829, 15224, 19860,
  ],
  arms_0: [
    697, 3608, 4271, 10035, 6535, 2801, 12265, 5179, 5489, 2779, 89, 6936, 1849, 7648, 9580, 9707, 4531, 64, 7814, 6782, 1002, 10765, 5346, 1707,
    7099, 12829, 4280, 3929, 7700, 4572, 1085, 10967, 2715, 4036, 3602, 2405, 12408, 7897, 2835, 4590, 1843, 10086, 4261, 3745, 5566, 3901, 11986, 1018,
    1109, 6266, 7449, 10825, 3637, 1268, 13, 12118, 9908, 9808, 1772, 4565, 884, 7576, 120, 4403, 4545, 3615, 5488, 4041, 1827, 10890, 2713, 3599,
    12331, 7646, 12240, 7957, 4278, 140, 7352, 829, 98, 4079, 6071, 8812, 199, 5646, 1835, 12682, 5863, 4981, 11940,
  ],
}

/** Shared by all runners. */
export class Outline {
  /** Three numbers for each place. Good until the next `place`. */
  private readonly places: Float64Array
  /** What each bone adds: the place it belongs to, the bone, and the vertex times its weight. */
  private readonly to: Uint16Array
  private readonly bone: Uint16Array
  private readonly part: Float32Array

  constructor(bones: Bones, geometry: (name: string) => BufferGeometry) {
    const to: number[] = [], bone: number[] = [], part: number[] = []
    let n = 0
    const add = (b: number, x: number, y: number, z: number, weight: number) => { if (weight) { to.push(n * 3); bone.push(b * 16); part.push(x * weight, y * weight, z * weight, weight) } }
    for (const name of MIDDLE) { const b = bones.id(name); add(b, bones.restAt[b * 3], bones.restAt[b * 3 + 1], bones.restAt[b * 3 + 2], 1); n++ }
    for (const [name, vertices] of Object.entries(VERTICES) as [string, number[]][]) {
      const { position, skinIndex, skinWeight } = geometry(name).attributes
      for (const v of vertices) { for (let k = 0; k < 4; k++) add(skinIndex.getComponent(v, k), position.getX(v), position.getY(v), position.getZ(v), skinWeight.getComponent(v, k)); n++ }
    }
    this.places = new Float64Array(n * 3); this.to = Uint16Array.from(to); this.bone = Uint16Array.from(bone); this.part = Float32Array.from(part)
  }

  /** The places in the world, for skin matrices of a body that stands at (x, y, z) with this turn. */
  place(skin: Float32Array, x: number, y: number, z: number, yaw: number): Float64Array {
    const { places, to, bone, part } = this, sin = Math.sin(yaw), cos = Math.cos(yaw)
    places.fill(0)
    for (let i = 0; i < to.length; i++) {
      const o = to[i], m = bone[i], a = part[i * 4], b = part[i * 4 + 1], c = part[i * 4 + 2], w = part[i * 4 + 3]
      places[o] += skin[m] * a + skin[m + 4] * b + skin[m + 8] * c + skin[m + 12] * w
      places[o + 1] += skin[m + 1] * a + skin[m + 5] * b + skin[m + 9] * c + skin[m + 13] * w
      places[o + 2] += skin[m + 2] * a + skin[m + 6] * b + skin[m + 10] * c + skin[m + 14] * w
    }
    for (let o = 0; o < places.length; o += 3) {
      const a = places[o], c = places[o + 2]
      places[o] = x + a * cos + c * sin; places[o + 1] += y; places[o + 2] = z - a * sin + c * cos
    }
    return places
  }
}
