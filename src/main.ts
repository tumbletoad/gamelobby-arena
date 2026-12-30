import { connect } from 'gamelobby-sdk'
import { createHud } from './hud/index.ts'
import { createRenderer } from './render/index.ts'
import { complete, protectOpening } from './game.ts'
import { Guest, Host, neutral } from './network.ts'
import { STEP, type Fighter, type Frame } from './types.ts'

const canvas = document.querySelector<HTMLCanvasElement>('#game')!
const overlay = document.querySelector<HTMLCanvasElement>('#overlay')!
const status = document.querySelector<HTMLElement>('#status')!
const now = () => performance.now() / 1000

function controls(player: Fighter, hud: ReturnType<typeof createHud>) {
  let seq = 0, yaw = player.yaw, pitch = player.pitch, fire = false, tapped = false, dash = false
  const keys = new Set<string>()
  const locked = () => document.pointerLockElement === canvas
  const reset = () => {
    keys.clear()
    fire = tapped = dash = false
  }
  canvas.addEventListener('mousedown', e => {
    if (e.button !== 0) return
    canvas.focus()
    if (!locked()) {
      hud.unlock()
      canvas.requestPointerLock()?.catch(() => { status.textContent = 'Click to retry mouse capture.' })
    } else {
      fire = tapped = true
    }
  })
  document.addEventListener('pointerlockchange', () => {
    reset()
    if (locked()) status.textContent = ''
  })
  document.addEventListener('mouseup', e => { if (!e.button) fire = false })
  window.addEventListener('blur', reset)
  document.addEventListener('mousemove', e => {
    if (!locked()) return
    yaw = (yaw - e.movementX * hud.turnRate()) % (2 * Math.PI)
    pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * hud.turnRate()))
  })
  document.addEventListener('keydown', e => {
    if (!locked()) return
    if (e.code === 'Space' || e.code === 'Tab') e.preventDefault()
    if (e.code.startsWith('Shift') && !e.repeat) dash = true
    if (!e.repeat) hud.adjust(e.code)
    keys.add(e.code)
  })
  document.addEventListener('keyup', e => keys.delete(e.code))

  return {
    locked,
    scoreboard: () => keys.has('Tab'),
    aim: () => ({ yaw, pitch }),
    face: (p: Fighter) => { fire = tapped = dash = false; yaw = p.yaw; pitch = p.pitch },
    sample() {
      const input = {
        seq: ++seq, yaw, pitch, fire: fire || tapped, jump: keys.has('Space'), dash,
        forward: Number(keys.has('KeyW')) - Number(keys.has('KeyS')),
        right: Number(keys.has('KeyD')) - Number(keys.has('KeyA')),
      }
      tapped = dash = false
      return input
    },
  }
}

async function play() {
  const session = await connect()
  const { match, selfId } = session
  const index = match.players.findIndex(p => p.id === selfId)
  const host = selfId === match.hostId ? new Host(match) : undefined
  const guest = host ? undefined : new Guest(match, selfId)
  const state = () => host ? host.game.state : guest!.state
  const render = createRenderer(canvas, match, selfId)
  const hud = createHud(overlay, match, selfId)
  const input = controls(state().players[index], hud)
  const events: Frame['events'] = []
  let started = false, done = false
  let opensAt = 0, tickAt = 0, sendAt = 0, scoreAt = 0, lastFrame = now()
  const scores = () => Object.fromEntries(state().players.map(p => [p.id, p.score]))

  session.onMessage((sender, raw) => {
    if (!started || done) return
    if (host) host.receive(sender, raw)
    else {
      const before = state().players[index]
      guest!.receive(sender, raw, now())
      const after = state().players[index]
      if (after.hp && (!before.hp || before.deaths !== after.deaths)) input.face(after)
      events.push(...guest!.events.splice(0))
    }
    if (events.length > 128) events.splice(0, events.length - 128)
  })

  function step(time: number) {
    if (!started || done || time < opensAt) return
    // Keep host physics independent of the drawing rate, with bounded catch-up after a stall.
    tickAt = Math.max(tickAt, time - .25)
    while (time >= tickAt + STEP) {
      tickAt += STEP
      const me = state().players[index]
      const command = input.sample()
      if (host) {
        const dead = !me.hp
        host.tick(dead ? neutral(me) : command)
        if (dead && me.hp) input.face(me)
        if (complete(match, host.game.state)) {
          done = true
          session.finish(scores())
          return
        }
      } else {
        hud.trigger(me, command.fire, tickAt)
        guest!.tick(command, time)
      }
    }
    if (time >= sendAt) {
      if (host) {
        const packet = host.packet()
        session.send(packet)
        events.push(...packet.events)
        if (events.length > 128) events.splice(0, events.length - 128)
        if (time >= scoreAt) {
          session.update(scores())
          scoreAt = time + .51
        }
      } else session.send(guest!.batch())
      // Anchor sends to simulation ticks. A slightly late timer must not lower the send rate.
      sendAt += (Math.floor((time - sendAt) * 30) + 1) / 30
    }
  }

  function draw() {
    if (done) return
    const time = now()
    step(time)
    const dt = Math.min(.1, time - lastFrame)
    lastFrame = time
    const view = guest ? guest.view(time) : state()
    const self = { ...view.players[index], ...input.aim() }
    const frame = {
      state: view, self, events, started, countdown: Math.max(0, opensAt - time), locked: input.locked(), scoresOpen: input.scoreboard(),
    }
    render(frame, dt)
    hud.draw(frame, dt)
    events.length = 0
    requestAnimationFrame(draw)
  }

  session.onStart(() => {
    started = true
    protectOpening(state())
    opensAt = now() + 3
    tickAt = opensAt
    sendAt = tickAt + 1 / 30
  })
  status.textContent = ''
  draw()
  setInterval(() => step(now()), 12)
  session.ready()
}

play().catch(error => {
  status.textContent = error instanceof Error ? error.message : 'Arena could not start.'
})
