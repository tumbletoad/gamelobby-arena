import type { ClientOptions, Controls, Frame } from './client.ts'
import { createClient } from './client.ts'
import { ANGLE, clampPitch, wrapYaw } from '../sim/math.ts'
import { eyeHeight } from '../sim/move.ts'
import { Button } from '../sim/types.ts'

/** A repeatable sparring partner for transport and timing drills. Only uses the last picture. */
export function scriptedClient(options: ClientOptions) {
  const client = createClient(options)
  let picture: Frame | null = null
  const script: Controls = {
    take(ms) {
      const t = ms / 1000, side = client.slot % 2 ? -1 : 1
      let yaw = wrapYaw(t * side * .65 / ANGLE), pitch = 0, forward = 1, right = 0, buttons = 0
      if (picture) {
        const { self, runners, space } = picture
        let near = Infinity
        for (const r of runners) {
          if (r.slot === self.slot || !r.alive || (self.team >= 0 && self.team === r.team)) continue
          const x = r.x - self.x, z = r.z - self.z, d = Math.hypot(x, z)
          const y = r.y + (r.low ? .52 : 1.18), eye = self.y + eyeHeight(self)
          if (d >= near || !space.sees(self.x, eye, self.z, r.x, y, r.z)) continue
          near = d
          yaw = wrapYaw(Math.atan2(-x, -z) / ANGLE)
          pitch = clampPitch(Math.atan2(y - eye, d) / ANGLE)
        }
        if (near < Infinity) {
          buttons = Button.fire
          forward = near > 16 ? 1 : near < 5 ? -1 : 0
          right = Math.floor(t * .75) % 2 ? side : -side
          if (near < 2.5) buttons |= Button.ram
          if ((t + client.slot) % 5 < .05) buttons |= Button.charge
        } else {
          // On two-sided maps run towards the opposing base, varying the lane
          // when a wall stops us. In free play keep sweeping the courtyard.
          if (self.team >= 0) {
            const goal = options.map.level.spawns.find(p => p.team >= 0 && p.team !== self.team)
            if (goal) yaw = wrapYaw(Math.atan2(self.x - goal.at[0], self.z - goal.at[2]) / ANGLE)
            if (Math.hypot(self.vx, self.vz) < 3) right = Math.floor(t) % 2 ? side : -side
          }
          if (t % 2 < .1) buttons |= Button.jump
        }
      }
      return { yaw, pitch, forward, right, buttons, tool: -1 }
    },
  }
  return {
    ...client,
    frame(nowMs: number, input: Controls = script) { return picture = client.frame(nowMs, input) },
  }
}
