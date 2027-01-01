/** Trigonometry with the same result in every engine. Built-in sin and cos may differ in the last bits. */
export const PI = 3.141592653589793
export const TURN = 6.283185307179586

function kernel(x: number, cosine: boolean): number {
  const z = x * x
  return cosine
    ? 1 + z * (-0.5 + z * (4.1666666666666664e-2 + z * (-1.3888888888888889e-3 +
        z * (2.48015873015873e-5 + z * (-2.7557319223985893e-7 + z * 2.08767569878681e-9)))))
    : x * (1 + z * (-0.16666666666666666 + z * (8.333333333333333e-3 + z * (-1.984126984126984e-4 +
        z * (2.7557319223985893e-6 + z * (-2.505210838544172e-8 + z * 1.6059043836821613e-10))))))
}

export function sin(angle: number): number {
  const quarter = Math.round(angle / (PI / 2))
  const x = angle - quarter * (PI / 2)
  const side = ((quarter % 4) + 4) % 4
  const value = kernel(x, side % 2 === 1)
  return side < 2 ? value : -value
}

export function cos(angle: number): number {
  return sin(angle + PI / 2)
}

/** View angles travel as whole steps, so the authority aims exactly where the player did. */
export const ANGLE_STEPS = 1 << 20
export const ANGLE = TURN / ANGLE_STEPS
export const PITCH_LIMIT = Math.floor(89 / 360 * ANGLE_STEPS)

export function wrapYaw(steps: number): number {
  const whole = Math.round(steps) % ANGLE_STEPS
  return whole < 0 ? whole + ANGLE_STEPS : whole
}

export function clampPitch(steps: number): number {
  return Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, Math.round(steps)))
}

export interface Vec { x: number; y: number; z: number }

/** The direction a runner looks. Yaw 0 is -Z and grows to the left. */
export function aim(yaw: number, pitch: number, out: Vec): Vec {
  const y = yaw * ANGLE, p = pitch * ANGLE
  const flat = cos(p)
  out.x = -sin(y) * flat
  out.y = sin(p)
  out.z = -cos(y) * flat
  return out
}

export function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value
}

export function length(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z)
}

/** Everything that is replicated rests on this grid, so a snapshot loses nothing. */
export const GRID = 1024
export function snap(value: number): number {
  return Math.round(value * GRID) / GRID
}
