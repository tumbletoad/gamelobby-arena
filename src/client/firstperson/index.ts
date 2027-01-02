// The tools in the own hands. The game tells it what happens and what the picture shows, and it places everything in `engine.first`.
import { texture, uv } from 'three/tsl'
import { Color, Euler, Group, Mesh, Quaternion, Vector3, type Object3D } from 'three/webgpu'
import type { Frame } from '../../net/client.ts'
import type { Load } from '../../render/assets.ts'
import type { Engine, LitMaterial, View } from '../../render/engine.ts'
import { runnerState } from '../../render/engine.ts'
import { RUNNER } from '../../render/runner/index.ts'
import { DT, tools as rules } from '../../sim/tuning.ts'
import { Button, Tool, toolNames, type GameEvent } from '../../sim/types.ts'
import { Arms } from './arms.ts'
import { dress, eyeLight, type Grips, type Lamp } from './models.ts'
import { createMotion, type Sense } from './motion.ts'
import { Rig } from './rig.ts'
import { clamp, push, ramp, settle, spring, swing } from './springs.ts'
import { feel, tools } from './tuning.ts'

export interface FirstPersonOptions {
  /** Reads a file of the core package, as for the engine. */
  load: Load
  self: number
  /** Colour of the runner, for the sleeves. */
  color: string
}

export interface FirstPerson {
  /** For a viewer: these are now the hands of somebody else, or of nobody. */
  lend(slot: number, color: string): void
  event(event: GameEvent): void
  update(frame: Frame, view: View, preferences: { motion: boolean }): void
  /** Where a shot leaves the picture of the tool, as a place in the world for effects. */
  muzzle(out: Vector3): Vector3
  /** Palm of the left hand, where a charge leaves and the Ram strikes. */
  fist(out: Vector3): Vector3
}

interface Model {
  root: Object3D
  rig: Rig
  grips: Grips['tools'][string]
  turn: Quaternion
  lamps: Lamp[]
  dial: Object3D | undefined; axis: Vector3
  /** What a tool without ammunition does not have. */
  load: Object3D | undefined
  bob: Object3D | undefined; bubble: Object3D | undefined; bubbleAt: number
  leftTurn: Quaternion
}

const HOT = 0.25
const vector = (v: readonly number[]) => new Vector3(v[0], v[1], v[2])

export async function createFirstPerson(engine: Engine, { load, self, color }: FirstPersonOptions): Promise<FirstPerson> {
  const { first, assets } = engine
  engine.firstFov = 2 * Math.atan(Math.tan(feel.view / 2) * 16 / 9)
  const grips = await assets.data<Grips>('tools/grips.json')
  const hands = new Group()
  hands.name = 'Hands'
  hands.visible = false
  first.add(hands)

  const models: Model[] = await Promise.all(toolNames.map(async name => {
    const { scene, animations } = await assets.model(await load(`tools/${name}.glb`)), own = grips.tools[name]!
    const root = scene.getObjectByName('hands')!
    const lamps = dress(engine, scene)
    root.removeFromParent()
    root.visible = false
    root.traverse(node => { node.castShadow = false; node.frustumCulled = false })
    eyeLight(engine, root)
    hands.add(root)
    const rig = new Rig(root, animations, own.loops), { pitch, yaw, roll } = own.hold, deg = Math.PI / 180
    const bubble = rig.nodes.get('bubble')
    return {
      root, rig, grips: own, lamps, turn: new Quaternion().setFromEuler(new Euler(pitch * deg, yaw * deg, roll * deg, 'YXZ')),
      dial: rig.nodes.get('dial'), axis: vector(own.axes.dial!), load: rig.nodes.get(name === 'breaker' ? 'puck' : 'slug'),
      bob: rig.nodes.get('bob'), bubble, bubbleAt: bubble?.position.x ?? 0, leftTurn: own.left.turn ? new Quaternion(...own.left.turn) : new Quaternion(),
    }
  }))
  const arms = await loadArms(engine, load, color)
  hands.add(arms.root)
  eyeLight(engine, arms.root, feel.eyeLight.arms)

  const motion = createMotion()
  const sense: Sense = { dt: 0, yaw: 0, pitch: 0, side: 0, up: 0, ahead: 0, grounded: true, sliding: false, tool: 0, left: 0, zoom: 1, lively: true }
  const needle = spring(), finger = spring(), bobPitch = spring(), bobRoll = spring()
  const at = new Vector3(), turn = new Quaternion(), extra = new Quaternion(), euler = new Euler(0, 0, 0, 'YXZ'), right = new Vector3(), left = new Vector3(), leftTurn = new Quaternion(), free = new Quaternion()
  const tip = new Vector3(), palm = new Vector3(), cock = new Vector3(), out = new Vector3(), still = new Quaternion()
  let raised = 0, burning = 0, heat = 0, flash = 0, held = 0, side = 0, ahead = 0, alive = false, shown = -1, scaleX = 1, clock = 0
  const eye = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }

  function show(tool: number) {
    if (shown === tool) return
    if (shown >= 0) { models[shown]!.root.visible = false; models[shown]!.rig.stop() }
    models[tool]!.root.visible = true
    shown = tool
    heat = 0
    needle.x = -1; needle.v = 0
  }

  /** From the frame of the eye, seen with the angle of the hands, to the world, seen with the angle of the player. */
  function toWorld(place: Vector3): Vector3 {
    place.set(place.x * scaleX, place.y * scaleX, place.z)
    return place.applyQuaternion(extra.setFromEuler(euler.set(eye.pitch, eye.yaw, eye.roll))).add(cock.set(eye.x, eye.y, eye.z))
  }

  return {
    lend(slot, color) {
      self = slot
      // Whoever they were before, nothing of their movement goes on.
      alive = false
      arms.root.userData.runner.color.set(color)
    },
    event(e) {
      if (e.slot !== self) return
      const rig = models[motion.shown]!.rig
      switch (e.type) {
        case 'fire':
          motion.fire(e.alt)
          if (e.tool === Tool.arc) burning = 0.11
          else models[e.tool]!.rig.play(motion.work.clip, motion.work.rate)
          heat = Math.min(1, heat + feel.heat.perShot * (e.alt ? 3 : 1))
          push(needle, 0.02 * feel.needle.flick, feel.needle.rate)
          break
        case 'dry': rig.play('empty'); break
        case 'throw': motion.throwCharge(); break
        case 'ram': motion.startRam(); if (e.on !== 'air') motion.stopRam(); break
        case 'land': motion.land(e.speed); break
        case 'kick': motion.kick(e.nx * Math.cos(eye.yaw) - e.nz * Math.sin(eye.yaw)); break
        case 'spawn': alive = false; break
      }
    },

    update(frame, view, preferences) {
      const r = frame.self, dt = Math.min(0.1, frame.dt)
      Object.assign(eye, view)
      hands.visible = r.alive
      if (!r.alive) { alive = false; return }
      if (!alive) { alive = true; motion.spawn(r.tool); held = r.held }

      const sy = Math.sin(view.yaw), cy = Math.cos(view.yaw), before = side, faster = ahead
      side = r.vx * cy - r.vz * sy
      ahead = -r.vx * sy - r.vz * cy
      sense.dt = dt; sense.yaw = view.yaw; sense.pitch = view.pitch; sense.side = side; sense.up = r.vy; sense.ahead = ahead
      sense.grounded = r.grounded; sense.sliding = r.sliding; sense.tool = r.tool; sense.left = r.ready[r.tool]! * DT; sense.zoom = view.zoom; sense.lively = preferences.motion
      motion.update(sense)
      show(motion.shown)
      clock = (clock + dt) % 1000
      const model = models[shown]!, { rig, grips: own } = model, { pose, lens } = motion
      if (motion.raised !== raised) { raised = motion.raised; rig.stop(); rig.play(motion.work.clip, motion.work.rate, motion.work.at) }

      // Working parts.
      const pressed = r.held & ~held
      held = r.held
      if (shown === Tool.piledriver && pressed & Button.alt) {
        motion.jerk()
        // While the rack still winds its weight home, that weight shows how long the next shot takes.
        if (r.ready[Tool.piledriver] === 0) rig.play('alt')
      }
      settle(finger, r.held & Button.fire ? 1 : 0, feel.arms.trigger.rate, dt)
      burning = Math.max(0, burning - dt)
      if (shown === Tool.arc) { rig.hold('idle', true); rig.hold('fire', burning > 0 && !r.tether); rig.hold('alt', r.tether) }
      rig.update(dt)
      const spec = rules[toolNames[shown]!] as { ammo?: number }, part = spec.ammo ? r.ammo[shown]! / spec.ammo : 1
      if (model.load) model.load.visible = part > 0
      heat *= Math.exp(-feel.heat.cool * dt)
      const ready = 1 - r.toolAltWait * DT / (rules.riveter.alt.wait * DT)
      // The Riveter shows how hot its next rivet is. All others show what is left.
      swing(needle, (shown === Tool.riveter ? 0.12 + 0.8 * ready : clamp(part, 0, 1)) * 2 - 1, feel.needle.rate, feel.needle.damping, dt)
      model.dial?.quaternion.setFromAxisAngle(model.axis, -clamp(needle.x, -1.06, 1.06) * feel.needle.sweep)
      const { level } = feel, wound = 1 - Math.min(1, r.ready[Tool.plumbline]! / rules.plumbline.wait)
      if (wound < 1) flash = 1
      else flash = Math.max(0, flash - dt / level.fade)
      const flicker = 0.5 + 0.5 * Math.sin(clock * 61) * Math.sin(clock * 37.3 + 1.7)
      const light = shown === Tool.riveter ? 0.04 + 0.96 * ready * ready * (0.94 + 0.06 * flicker)
        : shown === Tool.arc ? part <= 0 ? 0.04 : (0.08 + 0.14 * part) * (0.8 + 0.2 * flicker) + (burning > 0 || r.tether ? 0.95 + 0.4 * flicker : 0)
        : shown === Tool.plumbline ? wound < 1 ? level.dim + (level.near - level.dim) * wound * wound : 1 + level.flash * flash : 1
      for (const { material, strength, spill } of model.lamps) material.emissiveIntensity = strength * (spill ? light + heat * HOT : light)

      // Hold, movement and the way to the lens.
      turn.copy(model.turn).slerp(still, lens)
      at.set(own.hold.at[0], own.hold.at[1], own.hold.at[2])
      if (own.lens && lens > 0) at.lerp(tip.set(-own.lens[0]!, -own.lens[1]!, feel.zoom.z - own.lens[2]!), lens)
      turn.multiply(extra.setFromEuler(euler.set(pose.pitch, pose.yaw, pose.roll)))
      at.x += pose.x; at.y += pose.y; at.z += pose.z
      model.root.position.copy(at)
      model.root.quaternion.copy(turn)

      if (model.bob) {
        const { bob3: b } = feel, lively = preferences.motion ? 1 : 0
        bobPitch.v += lively * (ahead - faster) * -b.pull
        bobRoll.v += lively * (side - before) * -b.pull
        const tilt = view.pitch + pose.pitch
        swing(bobPitch, clamp(-tilt, -b.most, b.most), b.rate, b.damping, dt)
        swing(bobRoll, clamp(-pose.roll - view.roll, -b.most, b.most), b.rate, b.damping, dt)
        model.bob.rotation.set(clamp(bobPitch.x, -1.2, 1.2), 0, clamp(bobRoll.x, -1.2, 1.2))
        if (model.bubble) model.bubble.position.x = model.bubbleAt + clamp((pose.roll + view.roll) * 0.05 - bobRoll.x * 0.006 + level.slack * (1 - wound), -level.slack, level.slack)
      }

      // Hands.
      right.fromArray(own.right.at).applyQuaternion(turn).add(at)
      const { left: support } = tools[shown]!
      left.fromArray(own.left.at).add(cock.fromArray(support.shift)).applyQuaternion(turn).add(at)
      leftTurn.copy(turn).multiply(model.leftTurn).multiply(extra.setFromEuler(euler.set(support.turn[0]!, support.turn[1]!, support.turn[2]!)))
      const { arms: a } = feel, u = Math.max(motion.ram, motion.throwing), ram = motion.ram >= motion.throwing
      if (u > 0) {
        // Off the grip, back to the shoulder and out, in one curve.
        cock.fromArray(ram ? a.ramCock : a.throwCock)
        out.fromArray(ram ? a.ramOut : a.throwOut)
        const v = 1 - u
        left.multiplyScalar(v * v).addScaledVector(cock, 2 * u * v).addScaledVector(out, u * u)
        const t = ram ? a.ramTurn : a.throwTurn
        leftTurn.slerp(free.setFromEuler(euler.set(t[0], t[1], t[2])), ramp(0, 0.5, u))
      }
      palm.copy(left)
      arms.leftFrom(support, ram ? a.ramFrom : a.throwFrom, ramp(0, 0.7, u))
      arms.update(right, turn, left, leftTurn, own.left.turn ? a.curlUnder : a.curlLeft, ram ? a.curlFist : a.curlOpen, ramp(0, 0.4, u), motion.ram, finger.x)

      tip.fromArray(own.muzzle).applyQuaternion(turn).add(at)
      scaleX = Math.tan(view.fov / 2) / view.zoom / Math.tan(engine.firstFov / 2)
    },
    muzzle(place) { return toWorld(place.copy(tip)) },
    fist(place) { return toWorld(place.copy(palm)) },
  }
}

/** The arms come from the art of the runner, in the colour of the player. */
async function loadArms(engine: Engine, load: Load, color: string): Promise<Arms> {
  const { assets, materials } = engine
  const map = (name: string, use: 'color' | 'data') => assets.shared(`${RUNNER}/arms_${name}.ktx2`, use)
  const [{ scene }, base, normal, orm, mask] = await Promise.all([load(RUNNER + '/arms.glb').then(file => assets.model(file)), map('base', 'color'), map('normal', 'data'), map('orm', 'data'), map('mask', 'data')])
  const material = materials.runner({ map: base, normalMap: normal, orm, mask }) as LitMaterial
  material.aoNode = (texture(orm, uv()) as any).x.max(feel.arms.open)
  scene.traverse(node => { if (node instanceof Mesh) { node.material = material; node.receiveShadow = true } })
  const state = runnerState(new Color(color))
  // The edge light tells runners apart from the works. Up close it would only wash the sleeves out.
  state.edge = 0.05
  scene.userData.runner = state
  return new Arms(scene)
}
