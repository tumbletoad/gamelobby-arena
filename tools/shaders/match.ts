// A match of the real game for tools/shaders.mjs: rules, bots, messages, map, runners, effects and engine. Only the card, the sound and the screen are missing.
import type { Match } from 'gamelobby-sdk'
import * as THREE from 'three/webgpu'
import * as TSL from 'three/tsl'
import { silent } from '../../src/audio/index.ts'
import { createBots, type NavData } from '../../src/bots/index.ts'
import { createCamera } from '../../src/client/camera.ts'
import { createCast } from '../../src/client/cast.ts'
import { wear } from '../../src/client/palette.ts'
import { plainView } from '../../src/client/plain.ts'
import type { Preferences } from '../../src/client/preferences.ts'
import type { MapPackage, ViewKit } from '../../src/map/view.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient, type Controls } from '../../src/net/client.ts'
import { createEngine } from '../../src/render/engine.ts'
import type { Quality } from '../../src/render/quality.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { Button } from '../../src/sim/types.ts'

export interface Start {
  canvas: HTMLCanvasElement
  nav: NavData
  read(pack: 'core' | 'map', path: string): Promise<ArrayBuffer>
  /** True from now on while everybody plays, false while the engine builds. What gets built during play is a hitch. */
  playing(on: boolean): void
}

const FPS = 30, tick = () => new Promise(requestAnimationFrame)

/** Answers with the draw calls of every picture at each level. */
export async function play(pack: MapPackage, { canvas, nav, read, playing }: Start): Promise<Record<string, number[]>> {
  const { sim } = pack, preferences = { motion: true, fov: 103 } as Preferences
  const match = {
    id: 'shaders', hostId: 'p0', gameId: 'arena', mapId: sim.id, gameSettings: { bots: 8, botSkill: 'hard' }, mapSettings: {},
    players: [{ id: 'p0', name: 'Mika', team: sim.teams ? 'ember' : null, settings: {} }],
  } as unknown as Match
  let steps = 0, now = 0
  const mail: Uint8Array[] = []
  const authority = new ArenaAuthority(sim, match, { send: payload => { mail.push(payload.slice()) }, update() {}, finish() {} } as ConstructorParameters<typeof ArenaAuthority>[2], (world, options) => createBots(world, { ...options, nav }))
  const client = createClient({ map: sim, match, selfId: 'p0', send: payload => authority.input('p0', payload, 0) }), { slot, slots } = client

  const engine = await createEngine(canvas, { load: path => read('core', path), map: path => read('map', path), quality: 'high' })
  engine.resize(1280, 720, 1)
  const colors = wear(slots)
  const kit: ViewKit = {
    THREE, TSL, engine, audio: silent, level: sim.level, file: path => read('map', path), panel: document.createElement('div'), newsLine: () => () => () => {}, still: false, team: slots[slot]!.team, slot, names: slots.map(s => s.name), colors,
    plain: () => plainView(kit),
  }
  const [place, cast] = await Promise.all([pack.view ? pack.view(kit) : kit.plain(), createCast(engine, { slots, self: slot, colors, level: sim.level })])
  const camera = createCamera(slot)
  await engine.compile()
  playing(true)

  /** Runs, turns and takes every tool in turn, so all of them are seen from their own side. */
  const hands: Controls = {
    take(ms) {
      const t = ms / 1000, part = t % 2.4
      return {
        yaw: Math.round(t * 0.13 * ANGLE_STEPS) % ANGLE_STEPS, pitch: Math.round(Math.sin(t) * ANGLE_STEPS / 24), forward: Math.sin(t * 0.7) > -0.3 ? 1 : -1, right: Math.round(Math.sin(t * 1.3)), tool: Math.floor(t / 2.4) % 5,
        buttons: (part > 0.8 && part < 1.7 ? Button.fire : 0) | (part > 1.7 && part < 2.1 ? Button.alt : 0) | (part > 2.2 ? Button.ram : 0) | (part < 0.1 ? Button.charge | Button.jump : 0),
      }
    },
  }
  const eyes = (engine.light as unknown as { places: { at: [number, number, number] }[] }).places ?? []
  const calls: Record<string, number[]> = {}
  let drawn = 0, heard = 0
  const picture = async (show: boolean) => {
    now += 1000 / FPS
    while ((steps + 1) * 1000 / TICK <= now) authority.tick(++steps)
    for (const payload of mail.splice(0)) client.receive(payload, now)
    // Everybody carries everything, and nobody runs out.
    if (steps % (2 * TICK) < TICK / FPS) for (const r of authority.world.runners) if (r.alive) Object.assign(r, { owned: 31, ammo: [0, 99, 400, 99, 99], charges: 4 })
    const frame = client.frame(now, hands)
    if (!frame) { engine.render(camera.view, 1 / FPS); return }
    heard = frame.net.ack
    for (const event of frame.events) { camera.event(event, true); cast.event(event, frame); place.event?.(event, frame) }
    const view = camera.update(frame, frame.self, preferences)
    place.update(frame)
    cast.update(frame, view, preferences, camera.watching)
    if (!show) return
    // The bones of a body move once per tick of the browser.
    await tick()
    // Every third picture looks from somewhere else on the map.
    const eye = eyes.length && ++drawn % 3 === 0 ? eyes[drawn / 3 % eyes.length]!.at : null
    engine.render(eye ? { ...view, x: eye[0], y: eye[1], z: eye[2], yaw: drawn } : view, 1 / FPS)
    ;(calls[engine.stats.quality] ??= []).push(engine.stats.drawCalls)
  }
  /** Two pictures with everything in them that can ever be seen. */
  const everything = async () => {
    const changed: [THREE.Object3D, boolean, boolean][] = []
    engine.scene.traverse(object => { changed.push([object, object.visible, object.frustumCulled]); object.visible = true; object.frustumCulled = false })
    for (let i = 0; i < 2; i++) { await tick(); engine.render(camera.view, 1 / FPS) }
    for (const [object, visible, culled] of changed) Object.assign(object, { visible, frustumCulled: culled })
  }

  const act = async (seconds: number, show: boolean) => { for (let i = 0; i < seconds * FPS; i++) await picture(show) }
  await act(4, false)
  for (const [level, seconds] of [[null, 6], ['low', 3], ['ultra', 3], ['medium', 2], ['high', 2]] as [Quality | null, number][]) {
    playing(false)
    if (level) await engine.setQuality(level)
    playing(true)
    await act(seconds, true)
    await everything()
    // The machine goes on, so the next level sees another part of the round.
    await act(8, false)
  }
  engine.resize(1000, 700, 1.25)
  await act(1, true)
  engine.resize(1280, 720, 1)
  await act(0.5, true)
  // The host drops input that it cannot read without a word, and then nobody plays.
  if (heard < steps / 2) throw new Error(`The host took ${heard} of ${steps} steps of the player.`)
  return calls
}
