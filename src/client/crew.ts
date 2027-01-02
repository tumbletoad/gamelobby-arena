// The bodies of all runners: where they are, what they hold and what the events of the game do to them.
import { Color, Vector3 } from 'three/webgpu'
import type { Frame, Slot, VisibleRunner } from '../net/client.ts'
import type { Engine, View } from '../render/engine.ts'
import { footing } from '../render/footing.ts'
import { strike } from '../render/material/runner.ts'
import { Runners, type Ground, type RunnerInput, type World } from '../render/runner/index.ts'
import { brightness, shines, stops } from '../render/runner/near.ts'
import { ANGLE } from '../sim/math.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import type { Space } from '../sim/space.ts'
import { toolNames, type GameEvent } from '../sim/types.ts'
import type { Things } from './firstperson/things.ts'

/** Feet follow the floor within this distance. Further away nobody sees them float. */
const NEAR = 45
/** Seconds after which somebody who comes back into view starts from a fresh pose. */
const GONE = 0.3
/** Seconds after which nothing of a hit shows any more. */
const SPENT = 1
/** The picture can show somebody alive for a moment after the word of their death. After this many seconds it is their next life. */
const LAG = 1
/** Seconds that a body goes on falling out of sight. */
const FALL = 3
/** The picture leaves the own body this far behind before that body shows, or it would look out through the plates. */
const CLEAR = 1.3
/** Metres that the eye cannot go from one picture to the next. The engine forgets its last picture after the same way. */
const JUMP = 2.5

export interface CrewOptions { slots: readonly Slot[]; self: number; colors: readonly string[] }

export async function createCrew(engine: Engine, { slots, self, colors }: CrewOptions, loaded: Promise<Things>) {
  const { assets, materials, scene } = engine
  const [kit, things] = await Promise.all([Runners.load(assets, materials, assets.load), loaded])
  const crew = slots.map((_, slot) => {
    const body = kit.create(new Color(colors[slot]), slot)
    body.carry(toolNames.map(name => things.tool(name)))
    body.root.visible = false
    scene.add(body.root)
    engine.contacts.add(body.root, footing(body))
    const input: RunnerInput = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, eye: 1.62, grounded: true, sliding: false, water: 0, tool: 0, tether: false, tetherX: 0, tetherY: 0, tetherZ: 0, alive: false }
    // Times of the last picture, of their death as long as it lasts, and up to when their hits have aged. Then the start of the round in which their life began.
    return { body, input, seen: -Infinity, died: Infinity, drowned: false, aged: 0, round: -1 }
  })
  type One = (typeof crew)[number]

  /** Whoever is right before the eye in this picture, the light behind them, how much of the ring around the aim shows, and the slot and the colour of whoever stops a shot. */
  const close: VisibleRunner[] = [], by = new Color()
  let light = 0, ring = 0, stopper = -1, ended = false
  /** Where and through whose eyes the last picture was seen. */
  const from = { x: 0, y: 0, z: 0, slot: -1 }
  let space: Space | undefined, won = false
  const under = createTrace(), foot = 0.05, place = new Vector3()
  const ground: Ground = (x, y, z, out) => {
    if (!space) return false
    const top = y + 0.55, low = y - 0.6
    space.sweep(under, x, top, z, x, low, z, foot, foot, foot, Blocks.runners)
    if (under.t >= 1 || under.inside) return false
    out.y = top + (low - top) * under.t - foot
    out.nx = under.nx; out.ny = under.ny; out.nz = under.nz
    return true
  }
  /** What a fallen body meets. */
  const world: World = {
    walls(x0, y0, z0, x1, y1, z1, half, out) {
      if (!space) return false
      space.sweep(under, x0, y0, z0, x1, y1, z1, half, half, half, Blocks.runners)
      out.t = under.t; out.nx = under.nx; out.ny = under.ny; out.nz = under.nz; out.inside = under.inside
      return under.t < 1 || under.inside
    },
    surface: (x, y, z) => space ? space.water(x, y, z) : -Infinity,
  }
  for (const { body } of crew) body.rig.world = world

  /** Hits age by the clock, whether anybody sees them or not. */
  function age(one: One, time: number) {
    const { state } = one.body
    if (state.hitAge < SPENT) {
      state.hitAge += time - one.aged
      for (const hit of state.earlier) hit.age += time - one.aged
    }
    one.aged = time
  }
  function calm({ body: { state } }: One) {
    if (state.hitAge >= SPENT) return
    state.hitAge = 10
    for (const hit of state.earlier) hit.age = 10
  }
  function begin(one: One, { liveFrom }: Frame) {
    calm(one)
    one.body.rig.reset()
    one.body.state.fresh = true
    one.body.state.shield = 1
    one.died = Infinity
    one.input.alive = true
    one.round = liveFrom
    // With a new life of whoever looks nothing of the last picture counts, and the ring for somebody does not go on in their next life.
    if (one === crew[from.slot]) from.slot = -1
    if (one === crew[stopper]) stopper = -1
  }
  /** The word of a death or of a new life can get lost, and nobody tells of the new life of somebody out of sight. A new round is a new life too, also for whoever lived through the last one. */
  const anew = (one: One, { time, liveFrom }: Frame) => !one.input.alive || one.round !== liveFrom || time - one.died > LAG
  /** Whoever is in a picture with a new life or after a gap starts from a fresh pose: once, ahead of the first thing that this picture tells of them, or of its drawing. */
  function ready(one: One, frame: Frame, born = false) {
    if (born || anew(one, frame)) begin(one, frame)
    else if (frame.time - one.seen > GONE) { one.body.rig.reset(); one.body.state.fresh = true }
    one.seen = frame.time
  }
  /** Somebody died out of sight. Their body starts to fall in the first picture that has it, where it would otherwise stand. */
  function drop({ body: { rig }, input, drowned }: One) {
    rig.reset()
    rig.update({ ...input, alive: true }, 0)
    rig.die(input.vx, input.vy, input.vz, drowned)
  }

  /** Nothing is down there that could stop a body. */
  const below = ({ body: { rig }, input }: One, { level }: Space) => input.y + rig.at[rig.anatomy.pelvis * 3 + 1]! < Math.min(level.floor, level.min[1])

  function event(e: GameEvent, frame: Frame) {
    const one = crew[e.slot]
    if (!one) return
    const { body: { rig, state }, input } = one, born = e.type === 'spawn', begun = one.round === frame.liveFrom, shown = frame.runners.find(r => r.slot === e.slot)
    // Nobody can do anything up to the start of a round. What is told from then happened in the last one, however late it comes. Only the return counts, and only when nothing has begun this life yet.
    if (e.tick <= frame.liveFrom && (!born || begun)) return
    if (shown?.alive) ready(one, frame, born)
    // Out of sight as well, a hit or a broken shield belongs to the life that they have by now.
    else if (born || !shown && (e.type === 'hit' ? anew(one, frame) : !begun)) begin(one, frame)
    switch (e.type) {
      case 'fire': rig.fire(e.tool); break
      case 'jump': rig.jump(); break
      case 'kick': rig.kick(e.nx, e.nz); break
      case 'land': rig.land(e.speed); break
      case 'throw': rig.throw(); break
      case 'ram': rig.ramUp(e.on, input.pitch); break
      case 'shield-break': state.shield = 0; break
      case 'shield-return': state.shield = 1; break
      case 'hit': {
        const from = frame.runners.find(r => r.slot === e.attacker) ?? e
        rig.hit(input.x - from.x, input.z - from.z, e.amount)
        if (!e.shield) break
        // The place goes along with the runner, whose body still stands where the last picture had it.
        const at = shown ?? input
        // The picture of this moment already shows the hit, as old as the time since the last one.
        age(one, frame.time - frame.dt)
        strike(state, one.body.root.worldToLocal(place.set(input.x + e.x - at.x, input.y + e.y - at.y, input.z + e.z - at.z)), e.amount)
        break
      }
      case 'death':
        calm(one)
        one.died = frame.time; one.drowned = e.cause === 'water'
        rig.die(e.vx, e.vy, e.vz, one.drowned)
        break
    }
  }

  /** `side` is the team of whoever looks. */
  function draw(r: VisibleRunner, frame: Frame, view: View, eyes: number, side: number) {
    const one = crew[r.slot]!, { body, input } = one, { rig, state } = body
    let unseen = false
    if (r.alive) ready(one, frame)
    else {
      calm(one)
      const back = frame.time - one.seen > GONE, missed = r.slot === self && frame.missedLife
      if (one.died === Infinity || (missed && one.died !== frame.time)) { one.died = frame.time; one.drowned = false }
      // A body that already lies here from this death stays as it is.
      unseen = missed || (back && (input.alive || one.died > one.seen || Math.hypot(r.x - input.x, r.z - input.z) > 1))
      if (back || unseen) state.fresh = true
      one.seen = frame.time
    }
    Object.assign(input, {
      x: r.x, y: r.y, z: r.z, vx: r.vx, vy: r.vy, vz: r.vz, yaw: r.yaw * ANGLE, pitch: r.pitch * ANGLE, eye: r.eye, grounded: r.grounded, sliding: r.sliding, water: r.water,
      tool: r.tool, tether: r.tether, tetherX: r.tetherX, tetherY: r.tetherY, tetherZ: r.tetherZ, alive: r.alive,
    })
    const far = Math.hypot(r.x - view.x, r.y - view.y, r.z - view.z)
    rig.ground = r.alive && (far > NEAR || r.slot === self) ? null : ground
    if (unseen) drop(one)
    age(one, frame.time)
    state.friend = !!r.safeLeft || r.team >= 0 && r.team === side
    // Whoever's eyes the picture uses has a body only for the look back after a death. Nobody asks how near a body is that is in no picture.
    const { root } = body, shows = r.slot !== self && r.slot !== eyes || !r.alive && Math.hypot(r.x - view.x, r.y + 0.8 - view.y, r.z - view.z) > CLEAR
    root.visible = shows
    body.update(input, frame.dt, far * Math.tan(view.fov / 2) * 9 / 16 / view.zoom / Math.tan(Math.PI / 6), shows ? view : null)
    // Whoever fell out of the map while nobody looked does not hang there.
    if (!r.alive && rig.ragdoll?.still && below(one, frame.space)) root.visible = false
    if (root.visible && state.veil.cover) close.push(r)
  }

  /** What all who are right before the eye share. It takes a few looks at the place, and none as long as nobody is there. `looks` is whoever's eyes the picture uses. */
  function touch(frame: Frame, view: View, looks: VisibleRunner) {
    if (!close.length) { light = ring = 0; stopper = -1; return }
    light = shines(brightness(view, frame.space, engine.light), frame.dt, light)
    // Before the start and after the end nobody is hit. And while the body itself still stands before the aim, that says enough.
    const first = frame.phase === 'live' ? stops(looks, view, close, frame) : null, told = first && crew[first.slot]!.body.state, slot = first && told?.veil.open ? first.slot : -1
    // The ring comes in two pictures, for each of them anew, and is gone in the very picture in which the shot passes.
    ring = slot < 0 ? 0 : slot === stopper ? 1 : 0.5
    stopper = slot
    if (told) by.copy(told.color)
    for (const { slot } of close) Object.assign(crew[slot]!.body.state.veil, { light, ring, by })
  }

  return {
    event,
    /** The runner whose `eyes` the picture uses is not drawn. */
    update(frame: Frame, view: View, eyes = -1) {
      space = frame.space
      for (const { body } of crew) body.root.visible = false
      const looks = frame.runners.find(r => r.slot === eyes) ?? frame.self, side = looks.team
      if (looks.alive) ready(crew[looks.slot]!, frame)
      // Nothing of an old picture counts through other eyes, in a new life, at another place or after a pause.
      if (looks.slot !== from.slot || frame.dt > GONE || Math.hypot(view.x - from.x, view.y - from.y, view.z - from.z) > JUMP) {
        light = ring = 0; stopper = -1
        for (const { body } of crew) body.state.fresh = true
      }
      Object.assign(from, { x: view.x, y: view.y, z: view.z, slot: looks.slot })
      close.length = 0
      for (const r of frame.runners) if (r.slot !== self) draw(r, frame, view, eyes, side)
      // A viewer has no body.
      if (crew[self]) draw(frame.self, frame, view, eyes, side)
      touch(frame, view, looks)
      // Whoever was seen to fall goes on falling out of sight.
      for (const one of crew) {
        const { body, input, seen } = one, { ragdoll } = body.rig
        if (input.alive || seen === frame.time || !ragdoll || ragdoll.still || frame.time - seen > FALL) continue
        if (below(one, space)) ragdoll.still = true
        else body.update(input, frame.dt)
      }
      if (frame.phase !== 'over') won = false
      else if (!won) {
        won = true
        const winner = frame.outcome?.winner ?? -1
        for (const r of frame.runners) if (r.alive && winner >= 0 && winner === (r.team < 0 ? r.slot : r.team)) crew[r.slot]!.body.rig.win(r.slot % 2 ? 'a' : 'b')
      }
    },
    muzzle: (slot: number, out: Vector3) => crew[slot]!.body.muzzle(out),
    ram: (slot: number, out: Vector3) => crew[slot]!.body.point('ram_face', out),
    /** See `RunnerBody.outline`. Nothing for whoever the picture does not have. */
    outline: (slot: number) => { const body = crew[slot]?.body; return body?.root.visible ? body.outline() : null },
    dispose() {
      if (ended) return
      ended = true
      for (const { body } of crew) body.dispose()
      kit.dispose()
    },
  }
}
