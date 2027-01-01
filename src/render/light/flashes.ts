// Short lights such as muzzle flashes, blasts and hot rivets. A fixed number of slots, so a new light never compiles a shader.
import { Color, Vector4, type Vector3 } from 'three/webgpu'
import { renderGroup, uniformArray } from 'three/tsl'
import { shared, type Vec4 } from '../tsl.ts'

export const FLASHES = 12
export interface Flash {
  /** Reach in metres. */
  radius: number
  color: Color
  /** Strength at one metre, in the units of the sun. */
  power: number
  /** Seconds until the light is gone. Infinity keeps it until `end()`. */
  life: number
}
interface Slot extends Flash { x: number; y: number; z: number; age: number; importance: number }

export class Flashes {
  private readonly slots: Slot[] = []
  private readonly rows = uniformArray(Array.from({ length: FLASHES * 2 }, () => new Vector4()), 'vec4').setGroup(renderGroup)
  readonly count = shared(0)

  /** Adds a light and returns a handle to move it, to change its power or to end it. */
  add(at: Vector3, flash: Flash): { move(at: Vector3): void; dim(power: number): void; end(): void } {
    const slot: Slot = { ...flash, color: flash.color.clone(), x: at.x, y: at.y, z: at.z, age: 0, importance: 0 }
    this.slots.push(slot)
    return { move(at) { slot.x = at.x; slot.y = at.y; slot.z = at.z }, dim(power) { slot.power = power }, end() { slot.life = 0 } }
  }

  update(seconds: number, eye: Vector3): void {
    const { slots } = this
    for (let i = slots.length - 1; i >= 0; i--) {
      const slot = slots[i]!
      slot.age += seconds
      if (slot.age >= slot.life) { slots[i] = slots[slots.length - 1]!; slots.pop(); continue }
      slot.importance = strength(slot) * slot.radius / (1 + Math.hypot(slot.x - eye.x, slot.y - eye.y, slot.z - eye.z))
    }
    if (slots.length > FLASHES) slots.sort((a, b) => b.importance - a.importance)
    const count = Math.min(slots.length, FLASHES), rows = this.rows.array as Vector4[]
    for (let i = 0; i < count; i++) {
      const slot = slots[i]!, power = strength(slot)
      rows[i * 2]!.set(slot.x, slot.y, slot.z, 1 / slot.radius)
      rows[i * 2 + 1]!.set(slot.color.r * power, slot.color.g * power, slot.color.b * power, 0)
    }
    this.count.value = count
  }

  clear(): void { this.slots.length = 0 }
  /** Position and 1 / radius, then the colour. */
  row(index: any): Vec4 { return this.rows.element(index) as unknown as Vec4 }
}
const strength = (slot: Slot) => slot.power * (Number.isFinite(slot.life) ? (1 - slot.age / slot.life) ** 2 : 1)
