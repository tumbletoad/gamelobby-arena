// How the hands answer to what the runner does. Knows nothing of models or of the engine, so it can be tested alone.
// It only moves the picture of the tool. The aim goes in and never comes out.
import { clamp, nudge, push, ramp, settle, spring, swing, type Spring } from './springs.ts'
import { feel, tools, type Beat, type Recoil, type Shot } from './tuning.ts'

export interface Sense {
  dt: number
  /** Aim in radians. */
  yaw: number; pitch: number
  /** Velocity seen by the runner: to the right, up and ahead. */
  side: number; up: number; ahead: number
  grounded: boolean; sliding: boolean
  /** Slot of the tool in the hands of the simulation. */
  tool: number
  /** Seconds until that tool can fire again after its last shot. */
  left: number
  /** Enlargement of the picture, 1 without the lens. */
  zoom: number
  /** False for a player who wants a calm picture. */
  lively: boolean
}

/** What the parts inside the tool do: a clip, the second in it to start from, and how fast it runs. */
export interface Work { clip: 'raise' | 'fire' | 'alt'; at: number; rate: number }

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
  /** What the parts began with the last shot or when the tool came up. */
  readonly work: Work
  fire(alt: boolean): void
  land(speed: number): void
  /** `side` is the push of the wall to the right of the runner, -1 to 1. */
  kick(side: number): void
  /** Sets off a slug in the air. The tool gives a jerk and its work goes on. */
  jerk(): void
  startRam(): void
  stopRam(): void
  throwCharge(): void
  /** A new life: the tool comes up from below. */
  spawn(tool: number): void
  update(sense: Sense): void
}

const turn = Math.PI * 2
const quick = (t: number) => 1 - (1 - t) ** 4
/** Goes straight up at first and never passes 1. */
const bend = (x: number) => Math.tanh(x)
/** The sides that light shots push to, so a burst never looks like a machine drew it. */
const sides = [1, -0.6, 0.5, -1, 0.8, -0.45]
/** Out at once, gives a little like a piston, comes back softly. */
function stretch(age: number, out: number, stay: number, back: number, give: number): number {
  return age < out ? quick(age / out) : age < back ? (1 - give * ramp(out + 0.01, stay, age)) * (1 - ramp(stay, back, age)) : 0
}

export function createMotion(): Motion {
  const yaw = spring(), pitch = spring(), leanX = spring(), leanZ = spring(), air = spring(), dip = spring(), low = spring(), shove = spring(), tilt = spring(), aside = spring()
  const back = spring(), climb = spring(), twist = spring(), heave = spring()
  const all: Spring[] = [yaw, pitch, leanX, leanZ, air, dip, low, shove, tilt, aside, back, climb, twist, heave]
  const pose: Pose = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 }
  let lastYaw = 0, lastPitch = 0, fresh = true, clock = 0, stride = 0, pace = 0
  let beats: readonly Beat[] = [], beat = 0, beatAge = 0, shots = 0
  /** `second` says of each slow tool whether its last shot was the second fire. */
  const work: Work = { clip: 'raise', at: 0, rate: 1 }, second = tools.map(() => false)
  let shown = 0, target = 0, change = Infinity, away = 1, from = 1, raised = 0, ramAge = Infinity, throwAge = Infinity, ram = 0, throwing = 0, lens = 0

  /** A push on the whole tool. The heavier it is, the slower it swings back. */
  function jolt({ back: b = 0, climb: c = 0, roll: r = 0, heave: h = 0 }: Partial<Recoil>, side = 1) {
    const { recoil } = feel, rate = 1 / Math.sqrt(tools[target]!.weight)
    push(back, b, recoil.back)
    nudge(climb, c, recoil.climb * rate, recoil.swing)
    nudge(twist, r * side, recoil.roll * rate, recoil.swing)
    push(heave, h, recoil.heave)
  }
  /** Starts the work inside the tool, which the hands feel at its times. */
  function start(clip: Work['clip'], list: readonly Beat[] = [], rate = 1, at = 0) {
    work.clip = clip; work.at = at; work.rate = rate
    beats = list; beatAge = at
    for (beat = 0; beat < list.length && list[beat]!.at <= at; beat++);
  }
  const paced = ({ lock, wait }: Shot) => lock && wait ? lock / wait : 1
  /** A tool comes up, `late` seconds ago. One that went away in the middle of its work goes on with it, so it never looks ready before it is. */
  function rise(late = 0, left = 0) {
    const tool = tools[shown]!, alt = second[shown]!, shot = alt ? tool.alt : tool.fire, { up, lock } = feel.change
    raised++
    if (shot.lock && left > up - late) start(alt ? 'alt' : 'fire', shot.beats, paced(shot), Math.max(0, shot.lock - left * paced(shot)))
    else start('raise', tool.raise, lock / up, late * lock / up)
  }

  return {
    pose,
    get shown() { return shown }, get away() { return away }, get raised() { return raised },
    get ram() { return ram }, get throwing() { return throwing }, get lens() { return lens }, work,
    fire(alt) {
      const tool = tools[target]!, r = alt ? tool.alt : tool.fire
      // A tool that fires is up, even if its movement was not over.
      if (r.back > 0.005 && change < Infinity) { change = Infinity; if (shown !== target) { shown = target; raised++ } }
      jolt(r, r.even ? sides[shots++ % sides.length]! : 1)
      if (r.lock) second[target] = alt
      start(alt ? 'alt' : 'fire', r.beats, paced(r))
    },
    land(speed) { nudge(dip, -Math.min(feel.land.most, speed * feel.land.perSpeed), feel.land.rate, feel.land.damping) },
    kick(side) {
      push(shove, side * feel.kick.x, feel.kick.rate)
      push(tilt, -side * feel.kick.roll, feel.kick.rate)
    },
    jerk() { jolt(tools[target]!.alt) },
    startRam() { ramAge = 0; throwAge = Infinity },
    stopRam() { jolt(feel.ram.jolt) },
    throwCharge() { throwAge = 0 },
    spawn(tool) {
      for (const s of all) s.x = s.v = 0
      shown = target = tool
      change = feel.change.down
      from = away = 1
      rise()
      ramAge = throwAge = Infinity
      pace = stride = 0
      fresh = true
    },
    update({ dt, yaw: aimYaw, pitch: aimPitch, side, up, ahead, grounded, sliding, tool, left, zoom, lively }) {
      const { sway, bob, lean, land, slide, breath, recoil, change: c, ram: r } = feel
      if (tool !== target) {
        target = tool
        // Back to the tool that was going down: it comes up again from where it is.
        change = shown === tool ? c.down : 0
        from = away
        beats = []
      }
      change += dt
      if (change >= c.down && shown !== target) { shown = target; from = 1; rise(change - c.down, left) }
      if (change < c.down) { const t = change / c.down; away = Math.max(away, t * t) }
      else {
        // Slower and slower, so it comes to rest in the step in which it can fire and not before.
        away = from * (1 - clamp((change - c.down) / c.up, 0, 1)) ** 2
      }
      const weight = tools[shown]!.weight

      // The aim runs ahead and the tool follows. It comes back as soon as the turn ends and swings a little too far.
      if (fresh) { fresh = false; lastYaw = aimYaw; lastPitch = aimPitch }
      let turned = aimYaw - lastYaw
      turned -= Math.round(turned / turn) * turn
      const raisedBy = aimPitch - lastPitch, rate = sway.rate / Math.sqrt(weight)
      lastYaw = aimYaw; lastPitch = aimPitch
      if (dt > 0) {
        swing(yaw, -sway.mostYaw * bend(turned / dt / sway.full), rate, sway.damping, dt)
        swing(pitch, -sway.mostPitch * bend(raisedBy / dt / sway.full), rate, sway.damping, dt)
      }

      const speed = Math.hypot(side, ahead), walking = grounded && !sliding && speed > bob.from
      if (walking) stride += speed * dt / bob.stride
      else if (pace < 0.05) stride = 0
      const wish = walking ? ramp(bob.from, bob.full, speed) * (1 - (1 - bob.left) * ramp(bob.fade, bob.gone, speed)) : 0
      pace += (wish - pace) * (1 - Math.exp(-bob.rate * dt))
      stride %= 2

      settle(leanX, -side * lean.x, lean.rate, dt)
      settle(leanZ, ahead * lean.z, lean.rate, dt)
      settle(air, grounded ? 0 : clamp(-up * feel.air.y, -feel.air.most, feel.air.most), feel.air.rate, dt)
      swing(dip, 0, land.rate, land.damping, dt)
      settle(low, sliding ? 1 : 0, slide.rate, dt)
      settle(shove, 0, feel.kick.rate, dt)
      settle(tilt, 0, feel.kick.rate, dt)
      beatAge += dt * work.rate
      for (; beat < beats.length && beats[beat]!.at <= beatAge; beat++) jolt(beats[beat]!)
      const slow = 1 / Math.sqrt(tools[target]!.weight)
      settle(back, 0, recoil.back, dt)
      swing(climb, 0, recoil.climb * slow, recoil.swing, dt)
      swing(twist, 0, recoil.roll * slow, recoil.swing, dt)
      settle(heave, 0, recoil.heave, dt)

      ramAge += dt; throwAge += dt; clock += dt
      ram = stretch(ramAge, r.out, r.stay, r.back, r.give)
      throwing = stretch(throwAge, feel.throw.out, feel.throw.out + 0.03, feel.throw.back, 0)
      settle(aside, ramAge < r.stay ? 1 : 0, r.asideRate, dt)
      lens = ramp(1, feel.zoom.full, zoom)

      // Everything that a calm picture leaves out, then what a player causes on purpose.
      const rattle = low.x * slide.rattle * Math.min(1, speed / slide.full)
      const live = (lively ? 1 : 0) * (1 - (1 - feel.zoom.calm) * lens), step = Math.PI * stride
      const behindYaw = yaw.x * Math.sqrt(weight), behindPitch = pitch.x * Math.sqrt(weight)
      pose.x = live * (-behindYaw * sway.shift + Math.sin(step) * bob.x * pace * weight + leanX.x + low.x * slide.x + rattle * Math.sin(clock * 131) + shove.x + Math.sin(clock * breath.x1) * breath.x)
      pose.y = live * (behindPitch * sway.shift - Math.cos(2 * step) * bob.y * pace * weight + air.x + dip.x * weight + low.x * slide.y + rattle * (Math.sin(clock * 97) + Math.sin(clock * 163)) + Math.sin(clock * breath.y1) * breath.y)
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
