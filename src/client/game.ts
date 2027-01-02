import * as THREE from 'three/webgpu'
import * as TSL from 'three/tsl'
import type { GameSession } from 'gamelobby-sdk'
import { createAudio, createHearing, lifeOf, silent, type HearingView } from '../audio/index.ts'
import { createHud, readable } from '../hud/index.ts'
import { createNews } from '../hud/news.ts'
import { createWatch } from '../hud/watch.ts'
import { simFor } from '../map/modes.ts'
import type { MapPackage, MapView, ViewKit } from '../map/view.ts'
import { createClient, type Frame } from '../net/client.ts'
import { teamIds } from '../net/slots.ts'
import { createViewer } from '../net/viewer.ts'
import { createEngine, type View } from '../render/engine.ts'
import { clock, timed, times } from '../render/trace.ts'
import { has, ramWorks } from '../sim/hands.ts'
import { ramReady } from '../sim/runner.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import { TICK, vitals } from '../sim/tuning.ts'
import { Button, toolNames } from '../sim/types.ts'
import { createCamera } from './camera.ts'
import { createCast } from './cast.ts'
import { DroneInput } from './drone.ts'
import { Input, listen } from './input.ts'
import { createKills } from './kills.ts'
import { teamColors, wear } from './palette.ts'
import { plainView } from './plain.ts'
import { readPreferences } from './preferences.ts'
import type { Failure } from './round.ts'
import { createSteady } from './steady.ts'
import { createWatching } from './watch.ts'

const teamNames = teamIds.map(id => id[0].toUpperCase() + id.slice(1))

/** Loads one round, tells the lobby when its first picture is complete, and plays until the lobby closes it. `fail` hears when there will be no picture any more. */
export async function play(session: GameSession, map: MapPackage, fail: Failure): Promise<void> {
  const started = clock('start')
  const canvas = document.getElementById('world') as HTMLCanvasElement
  const screen = document.getElementById('screen')!
  let preferences = readPreferences(session.localSettings)
  const sim = simFor(map.sim, session.match.modeId), still = sim !== map.sim
  // Whoever only watches has the slot after the last one, no side and no runner.
  const viewer = session.spectator === true
  const client = viewer ? createViewer({ map: sim, match: session.match }) : createClient({ map: sim, match: session.match, selfId: session.selfId, send: payload => session.send(payload) })
  fail.keep(client)
  session.onMessage((_, payload) => client.receive(payload, performance.now()))
  const { slot, slots } = client
  const colors = wear(slots), team = viewer ? -1 : slots[slot].team
  const drone = viewer ? new DroneInput(preferences) : null, input = drone ?? new Input(preferences)

  const line = createTrace()
  let frame: Frame | null = null
  const audio = createAudio(path => session.asset('core', path), {
    mapLoad: path => session.asset('map', path), volume: preferences.volume, headphones: preferences.headphones,
    trace: (a, b) => frame !== null && frame.space.ray(line, a.x, a.y, a.z, b.x, b.y, b.z, Blocks.sight).t < 1,
  })
  // Sounds are the last files to arrive. The place gets built meanwhile, and nobody plays before both are there.
  fail.keep(audio)
  const hearing = createHearing(audio)
  fail.keep(hearing)
  // A page out of sight gets no pictures, so nothing there would end a sound that lasts. The map makes its sounds while it loads, so this comes first.
  const look = () => { audio.mute(document.hidden); if (document.hidden) hearing.rest() }
  addEventListener('visibilitychange', look)
  fail.keep({ dispose() { removeEventListener('visibilitychange', look) } })
  look()
  const sounds = timed('sound', audio.ready)
  sounds.catch(() => {})
  const engine = await timed('engine', createEngine(canvas, {
    load: path => session.asset('core', path), map: path => session.asset('map', path), quality: preferences.quality, onlost: () => fail('graphics'),
    // The match goes on while the graphics start again, and nobody runs or fires blind meanwhile.
    ongone: () => { input.blind = true },
    onprogress: fraction => session.progress(fraction),
  }))
  // A start that breaks off for any other reason may not leave an engine behind that brings its picture back.
  fail.keep(engine)
  // The graphics can go for good while something loads. So the start looks after every wait whether anybody still needs it.
  if (fail.over) return
  const resize = () => { if (!fail.over) engine.resize(innerWidth, innerHeight, devicePixelRatio) }
  resize()
  addEventListener('resize', resize)

  const screenOf = { slots, self: slot, colors, teamNames: sim.teams ? teamNames : [], preferences, sound: audio !== silent }
  const sheet = viewer ? createWatch(screen, screenOf) : null, own = sheet ? null : createHud(screen, screenOf), display = (sheet ?? own)!
  fail.keep(display)
  // A viewer reads about Ember on the left, like the score above it.
  const newsLine = () => createNews(display.panel, viewer && sim.teams ? 0 : team < 0 ? slot : team, (sim.teams ? teamColors : colors).map(readable))
  const kit: ViewKit = {
    THREE, TSL, engine, audio, level: sim.level, file: path => session.asset('map', path),
    // When only kills count, the words of the map go nowhere.
    ...still ? { panel: document.createElement('div'), newsLine: () => () => () => {} } : { panel: display.panel, newsLine }, still, viewer, team, slot, names: slots.map(s => s.name), colors, plain: () => plainView(kit),
  }
  const [scene, cast] = await Promise.all([
    timed('map', map.view ? map.view(kit) : kit.plain()).then(scene => { fail.keep(scene); return scene }),
    // The shaders of the runners, tools and effects do not need the map. If they fail, `compile()` says so.
    timed('cast', createCast(engine, { slots, self: slot, colors, level: sim.level })).then(cast => { fail.keep(cast); if (!fail.over) engine.warm().catch(() => {}); return cast }),
  ])
  if (fail.over) return
  const kills = still ? createKills({ ...kit, newsLine, practice: client.practice, sides: sim.teams ? teamNames : [] }) : null
  const place: MapView = kills ? { goal: kills.goal, update: frame => scene.update(frame), event: (e, frame) => scene.event?.(e, frame), dispose: () => scene.dispose() } : scene
  display.earns = place.earns ?? ''
  display.teamScoreLabel = place.teamScoreLabel ?? ''
  const camera = createCamera(slot), steady = createSteady()
  const ears: HearingView = { self: slot, runners: [], ear: camera.view }

  // Also calls at once when somebody changed them in the lobby while the map was loading.
  session.onLocalSettings(next => {
    if (fail.over) return
    preferences = readPreferences(next)
    input.configure(preferences); display.configure(preferences); audio.settings(preferences)
    void engine.setQuality(preferences.quality)
  })

  const [, missing] = await Promise.all([timed('compile', engine.compile()), sounds])
  if (fail.over) return
  if (missing) display.missingSound(missing)
  // The device may be lost while the last sounds arrive. From here to the first picture nothing waits any more.
  await engine.settled()
  if (fail.over) return
  // The waiting picture looks at the place from a first spawn.
  const spawns = sim.spawns ?? sim.level.spawns, start = spawns.find(s => s.team === team) ?? spawns[0]
  const watching = sheet && drone ? createWatching({ level: sim.level, start, input: drone, hud: sheet, place, audio, engine, cast, hearing }) : null
  if (!watching) Object.assign(camera.view, { x: start.at[0], y: start.at[1] + 1.62, z: start.at[2], yaw: start.yaw * Math.PI / 180 })
  const waiting = watching?.view ?? camera.view
  waiting.fov = preferences.fov * Math.PI / 180
  engine.render(waiting, 0)

  // The engine has its own while it brings back a lost device. The match keeps that of the screen.
  const tick = requestAnimationFrame
  let before = 0, fps = 0, counted = Infinity, starts = 0, ended = false, fired = false
  const body = { health: 0, shield: 0, shieldReturning: false, water: 0, ramReady: false }
  const speed = { x: 0, y: 0, z: 0 }

  /** Whoever sees something again may play again. */
  const draw = (view: View, dt: number) => { if (engine.render(view, dt)) input.blind = false }

  function picture(now: number) {
    // One picture is already on its way when the round ends.
    if (fail.over) return
    tick(picture)
    const dt = before ? (now - before) / 1000 : 0
    before = now
    if (dt > 0) fps += (1 / dt - fps) * Math.min(1, dt * 3)
    frame = client.frame(now, input)
    if (!frame) { draw(waiting, dt); return }
    if (watching) {
      announce(frame)
      kills?.update(frame, frame.score?.goal ?? 0)
      draw(watching.update(frame, now, preferences, fps), dt)
      return
    }
    const hud = own!
    // Only the camera knows of a death before it is certain.
    const shown = steady(frame), { self } = shown
    if (frame.missedLife) { camera.forgetDeath(frame); hud.forgetDeath() }
    if (frame.spawn) input.face(frame.spawn.yaw, frame.spawn.pitch)
    input.carry(self)

    ears.body = self; ears.runners = shown.runners; ears.items = frame.items; ears.projectiles = frame.projectiles
    ears.tick = frame.tick; ears.news = frame.net.serverTick; ears.life = lifeOf(frame, slot)
    for (const event of frame.events) {
      camera.event(event, preferences.motion)
      if (event.type === 'pickup' && event.slot === slot && preferences.autoSwitch) {
        const tool = toolNames.indexOf(event.kind as typeof toolNames[number])
        // A new tool comes up by itself, unless the hands are busy. It would cut a line that somebody hangs on.
        if (tool > 0 && tool > self.toolNext && has(self, tool) && !(self.held & (Button.fire | Button.alt)) && !self.tether) input.request(tool)
      }
    }
    announce(frame)
    // A Ram does nothing before the guess is settled, so no new offer appears.
    if (shown === frame) offer(frame)

    const firing = (self.held & Button.fire) !== 0
    if (camera.watching >= 0 && firing && !fired) camera.next(frame)
    fired = firing
    const view = camera.update(frame, input.aim(), preferences)
    speed.x = self.vx; speed.y = self.vy; speed.z = self.vz
    // The ears turn first. What starts in this picture comes from where it is now.
    audio.listener(view, view.yaw, view.pitch, speed)
    for (const cue of frame.cues) hearing.cue(cue, ears)
    for (const event of frame.events) hearing.hear(event, ears)
    // After a death the picture shows only whom the fallen one sees, and nothing that points at anybody else.
    const seen = camera.seen(shown)
    for (const event of frame.events) {
      hud.event(event, seen)
      const drawn = camera.drawn(event, seen)
      if (drawn) { cast.event(drawn, seen); place.event?.(drawn, seen) }
    }
    hud.watch(camera.watching, camera.watching >= 0 && camera.choices(frame).length > 1)
    place.update({ ...seen, sees: runner => camera.shows(seen, runner) })
    kills?.update(seen, seen.score?.goal ?? 0)
    cast.update(seen, view, preferences, camera.watching)
    body.health = self.alive ? self.health : 0; body.shield = self.shield; body.water = self.water
    body.shieldReturning = self.shieldWait === 0 && self.shield < vitals.shield; body.ramReady = ramReady(self) === 1
    audio.state(body)
    hearing.frame(ears, dt)
    hud.goal = place.goal ?? ''
    hud.signs(place.signs, view, seen, input.scores, cast.outline)
    hud.update(shown, input.aim().yaw, input.scores, { fps, backend: engine.stats.backend, picture: engine.ready, mouse: input.travel })
    draw(view, dt)
  }

  /** Names what the Ram does to the machine part in front, only where a press now or a moment later really works it. */
  function offer(frame: Frame) {
    const { self, targets, space } = frame, { yaw, pitch } = camera.view
    let message: string | null = null
    if (self.alive && frame.phase === 'live' && place.prompt) {
      const flat = Math.cos(pitch), x = -Math.sin(yaw) * flat, y = Math.sin(pitch), z = -Math.cos(yaw) * flat
      for (const t of targets) {
        if (ramWorks(space, t, self.x, self.y + self.eye, self.z, x, y, z) && (message = place.prompt(t.id, frame))) break
      }
    }
    own!.prompt(input.scores ? null : message, ramReady(self))
  }

  function announce(frame: Frame) {
    // A map can start another round inside the match.
    if (frame.liveFrom !== starts) { starts = frame.liveFrom; counted = Infinity }
    const left = Math.ceil((frame.liveFrom - frame.tick) / TICK)
    if (left < counted) {
      if (left > 0 && left <= 3) audio.play('countdown')
      else if (left <= 0 && counted !== Infinity && counted > 0) audio.play('start')
      counted = left
    }
    if (frame.phase === 'over' && !ended) {
      ended = true
      const winner = frame.outcome?.winner ?? null
      audio.play(winner === null ? 'draw' : viewer || winner === (sim.teams ? team : slot) ? 'won' : 'lostRound')
    }
  }

  fail.keep({ dispose: listen(canvas, input, (mouse, raw) => {
    display.mouse(mouse, raw)
    if (mouse === 'held' || mouse === 'open') session.input({ raw })
  }) })
  // The lobby still covers the game, and browsers give a covered page one frame a second. So nothing waits for one.
  picture(performance.now()); session.progress(1); session.ready(); started()
  if (preferences.frameRate) console.log(times())
}
