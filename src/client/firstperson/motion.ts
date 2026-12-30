// How the hands answer to what the runner does. Knows nothing of models or of the engine, so it can be tested alone.
// It only moves the picture of the tool. The aim goes in and never comes out.
import { clamp, follow, push, ramp, settle, soft, spring, type Spring } from './springs.ts'
import { feel, tools } from './tuning.ts'

export interface Sense {
  dt: number
  /** Aim in radians. */
  yaw: number; pitch: number
  /** Velocity seen by the runner: to the right, up and ahead. */
  side: number; up: number; ahead: number
  grounded: boolean; sliding: boolean
  /** Slot of the tool in the hands of the simulation. */
  tool: number
  /** Enlargement of the picture, 1 without the lens. */
  zoom: number
  /** False for a player who wants a calm picture. */
  lively: boolean
}

export interface Pose { x: number; y: number; z: number; pitch: number; yaw: number; roll: number }

export interface Motion {
  /** Added to the hold of the tool. */
  readonly pose: Pose
  /** The tool to show. It is still the old one while that goes down. */
  readonly shown: number
  /** 1 while the tool is out of sight, 0 when it is ready. */
  readonly away: number
  /** 0 on the grip of the tool to 1 with the arm stretched. */
  readonly ram: number
  readonly throwing: number
  /** 0 to 1 while the lens comes before the eye. */
  readonly lens: number
  /** Goes up by one each time a tool comes up. */
  readonly raised: number
  fire(alt: boolean): void
  land(speed: number): void
  /** `side` is the push of the wall to the right of the runner, -1 to 1. */
  kick(side: number): void
  startRam(): void
  stopRam(): void
  throwCharge(): void
  /** A new life: the tool comes up from below. */
  spawn(tool: number): void
  update(sense: Sense): void
}

const turn = Math.PI * 2
const quick = (t: number) => 1 - (1 - t) ** 4
/** Out at once, stays, comes back softly. */
function stretch(age: number, out: number, stay: number, back: number): number {
  return age < out ? quick(age / out) : age < stay ? 1 : age < back ? 1 - ramp(stay, back, age) : 0
}

export function createMotion(): Motion {
  const yaw = spring(), pitch = spring(), leanX = spring(), leanZ = spring(), air = spring(), dip = spring(), low = spring(), shove = spring(), tilt = spring(), aside = spring()
  const back = spring(), climb = spring(), twist = spring(), heave = spring()
  const all: Spring[] = [yaw, pitch, leanX, leanZ, air, dip, low, shove, tilt, aside, back, climb, twist, heave]
  const pose: Pose = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 }
  let lastYaw = 0, lastPitch = 0, fresh = true, clock = 0, stride = 0, pace = 0
  let shown = 0, target = 0, change = Infinity, away = 1, from = 1, raised = 0, ramAge = Infinity, throwAge = Infinity, ram = 0, throwing = 0, lens = 0

  return {
    pose,
    get shown() { return shown }, get away() { return away }, get raised() { return raised },
    get ram() { return ram }, get throwing() { return throwing }, get lens() { return lens },
    fire(alt) {
      const r = alt ? tools[target]!.alt : tools[target]!.fire, { recoil } = feel
      // A tool that fires is up, even if its movement was not over.
      if (r.back > 0.005 && change < Infinity) { change = Infinity; if (shown !== target) { shown = target; raised++ } }
      push(back, r.back, recoil.back)
      push(climb, r.climb, recoil.climb)
      push(twist, r.roll, recoil.roll)
      push(heave, r.heave, recoil.heave)
    },
    land(speed) { push(dip, -Math.min(feel.land.most, speed * feel.land.perSpeed), feel.land.rate) },
    kick(side) {
      push(shove, side * feel.kick.x, feel.kick.rate)
      push(tilt, -side * feel.kick.roll, feel.kick.rate)
    },
    startRam() { ramAge = 0; throwAge = Infinity },
    stopRam() { push(back, feel.ram.jolt, feel.recoil.back) },
    throwCharge() { throwAge = 0 },
    spawn(tool) {
      for (const s of all) s.x = s.v = 0
      shown = target = tool
      change = feel.change.down
      from = away = 1
      raised++
      ramAge = throwAge = Infinity
      pace = stride = 0
      fresh = true
    },
    update({ dt, yaw: aimYaw, pitch: aimPitch, side, up, ahead, grounded, sliding, tool, zoom, lively }) {
      const { sway, bob, lean, land, slide, breath, recoil, change: c, ram: r } = feel
      if (tool !== target) {
        target = tool
        // Back to the tool that was going down: it comes up again from where it is.
        change = shown === tool ? c.down : 0
        from = away
      }
      change += dt
      if (change >= c.down && shown !== target) { shown = target; raised++; from = 1 }
      if (change < c.down) { const t = change / c.down; away = Math.max(away, t * t) }
      else {
        const t = clamp((change - c.down) / c.up, 0, 1)
        away = t >= 1 ? 0 : from * (1 - quick(t))
      }
      const weight = tools[shown]!.weight

      // The aim runs ahead and the tool follows. Its spring lives in the frame of the aim, so it stays small.
      if (fresh) { fresh = false; lastYaw = aimYaw; lastPitch = aimPitch }
      let turned = aimYaw - lastYaw
      turned -= Math.round(turned / turn) * turn
      const raisedBy = aimPitch - lastPitch, rate = sway.rate / Math.sqrt(weight)
      lastYaw = aimYaw; lastPitch = aimPitch
      follow(yaw, 0, turned, rate, dt); yaw.x -= turned
      follow(pitch, 0, raisedBy, rate, dt); pitch.x -= raisedBy

      const speed = Math.hypot(side, ahead), walking = grounded && !sliding && speed > bob.from
      if (walking) stride += speed * dt / bob.stride
      else if (pace < 0.05) stride = 0
      const wish = walking ? ramp(bob.from, bob.full, speed) * (1 - (1 - bob.left) * ramp(bob.fade, bob.gone, speed)) : 0
      pace += (wish - pace) * (1 - Math.exp(-bob.rate * dt))
      stride %= 2

      settle(leanX, -side * lean.x, lean.rate, dt)
      settle(leanZ, ahead * lean.z, lean.rate, dt)
      settle(air, grounded ? 0 : clamp(-up * feel.air.y, -feel.air.most, feel.air.most), feel.air.rate, dt)
      settle(dip, 0, land.rate, dt)
      settle(low, sliding ? 1 : 0, slide.rate, dt)
      settle(shove, 0, feel.kick.rate, dt)
      settle(tilt, 0, feel.kick.rate, dt)
      settle(back, 0, recoil.back, dt)
      settle(climb, 0, recoil.climb, dt)
      settle(twist, 0, recoil.roll, dt)
      settle(heave, 0, recoil.heave, dt)

      ramAge += dt; throwAge += dt; clock += dt
      ram = stretch(ramAge, r.out, r.stay, r.back)
      throwing = stretch(throwAge, feel.throw.out, feel.throw.out + 0.03, feel.throw.back)
      settle(aside, ramAge < r.stay ? 1 : 0, r.asideRate, dt)
      lens = ramp(1, feel.zoom.full, zoom)

      // Everything that a calm picture leaves out, then what a player causes on purpose.
      const live = (lively ? 1 : 0) * (1 - (1 - feel.zoom.calm) * lens), step = Math.PI * stride
      const behindYaw = soft(yaw.x * weight, sway.mostYaw), behindPitch = soft(pitch.x * weight, sway.mostPitch)
      pose.x = live * (-behindYaw * sway.shift + Math.sin(step) * bob.x * pace * weight + leanX.x + low.x * slide.x + shove.x + Math.sin(clock * breath.x1) * breath.x)
      pose.y = live * (behindPitch * sway.shift - Math.cos(2 * step) * bob.y * pace * weight + air.x + dip.x * weight + low.x * slide.y + Math.sin(clock * breath.y1) * breath.y)
      pose.z = live * (leanZ.x + low.x * slide.z)
      pose.yaw = live * behindYaw
      pose.pitch = live * (behindPitch + dip.x * land.pitch + air.x / feel.air.y * feel.air.pitch + low.x * slide.pitch)
      pose.roll = live * (behindYaw * sway.roll + Math.sin(step) * bob.roll * pace + leanX.x / lean.x * lean.roll + low.x * slide.roll + tilt.x)

      const shot = (lively ? 1 : feel.quiet) * (1 - (1 - feel.zoom.recoil) * lens)
      pose.z += shot * (back.x + heave.x)
      pose.y += shot * heave.x * recoil.heaveY
      pose.pitch += shot * (climb.x + heave.x * recoil.heavePitch)
      pose.roll += shot * twist.x

      pose.x += aside.x * r.x + away * c.x
      pose.y += aside.x * r.y + away * c.y
      pose.z += aside.x * r.z + away * c.z
      pose.yaw += aside.x * r.yaw
      pose.pitch += away * c.pitch
      pose.roll += aside.x * r.roll + away * c.roll
    },
  }
}
