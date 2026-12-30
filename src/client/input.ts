import { ANGLE_STEPS, PITCH_LIMIT, clampPitch, wrapYaw } from '../sim/math.ts'
import { Button, type Runner } from '../sim/types.ts'
import { has } from '../sim/hands.ts'
import type { Preferences } from './preferences.ts'

/** What the player wanted during one simulation step. */
export interface Wish { yaw: number; pitch: number; forward: number; right: number; buttons: number; tool: number }

const actions = {
  jump: Button.jump, slide: Button.slide, fire: Button.fire, alt: Button.alt, ram: Button.ram, charge: Button.charge,
} as const
type Hold = keyof typeof actions
const isHold = (action: string): action is Hold => Object.hasOwn(actions, action)
/** Pressing one of these fixes the aim of its step. */
const aimed = Button.fire | Button.alt | Button.ram | Button.charge

/** 0.022 degrees per count at sensitivity 1, the convention players bring from other shooters. */
const COUNT = 0.022 / 360 * ANGLE_STEPS

type Change =
  | { at: number; dx: number; dy: number }
  | { at: number; action: string; down: boolean }

/**
 * Keeps mouse and keys on one timeline, so a step gets the aim and the buttons of its own moment,
 * whatever the frame rate is.
 */
export class Input {
  /** True while the score table is wanted. */
  scores = false
  zoomed = false
  private yaw = 0
  private pitch = 0
  private readonly queue: Change[] = []
  private readonly down = new Set<string>()
  private pendingTool = -1
  private lastTool = 0
  private owned: Pick<Runner, 'tool' | 'toolNext' | 'owned' | 'ammo'> | null = null
  private preferences: Preferences

  constructor(preferences: Preferences) { this.preferences = preferences }

  configure(preferences: Preferences): void { this.preferences = preferences }

  /** Point the view somewhere, for example after a spawn. */
  face(yaw: number, pitch: number): void { this.yaw = yaw; this.pitch = pitch; for (const c of this.queue) if ('dx' in c) c.dx = c.dy = 0 }

  /** Keep up with what the runner carries. */
  carry(runner: Pick<Runner, 'tool' | 'toolNext' | 'owned' | 'ammo'>): void {
    if (this.owned && this.owned.tool !== runner.tool) this.lastTool = this.owned.tool
    this.owned = { tool: runner.tool, toolNext: runner.toolNext, owned: runner.owned, ammo: runner.ammo }
  }

  request(tool: number): void { this.pendingTool = tool }

  turn(at: number, dx: number, dy: number): void { this.queue.push({ at, dx, dy }) }

  /** `code` is KeyboardEvent.code, Mouse0..4, WheelUp or WheelDown. Returns whether the game uses it. */
  press(at: number, code: string, down: boolean): boolean {
    const action = this.preferences.actions.get(code)
    if (!action) return false
    if (action === 'scores') this.scores = down
    else this.queue.push({ at, action, down })
    return true
  }

  /** Held keys repeat in the browser. The game ignores that, and so should the page. */
  uses(code: string): boolean { return this.preferences.actions.has(code) }

  /** Lets go of everything, for example when the mouse is released. */
  release(): void {
    this.queue.length = 0
    this.down.clear()
    this.scores = false
  }

  /** The newest aim, including movement that no step has used yet. */
  aim(): { yaw: number; pitch: number } {
    let yaw = this.yaw, pitch = this.pitch
    for (const c of this.queue) if ('dx' in c) { yaw -= c.dx * this.gain(); pitch = clampPitch(pitch - c.dy * this.gain()) }
    return { yaw: wrapYaw(yaw), pitch }
  }

  private gain(): number {
    const { sensitivity, zoomSensitivity, fov } = this.preferences
    if (!this.zoomed) return COUNT * sensitivity
    // The same hand movement covers the same distance on the screen, then the player's own factor.
    const half = Math.tan(fov * Math.PI / 360)
    return COUNT * sensitivity * zoomSensitivity * Math.tan(Math.atan(half / 2.6)) / half
  }

  /** Everything up to a moment, as one step. */
  take(until: number): Wish {
    let pressed = 0
    let aim: { yaw: number; pitch: number } | null = null
    const held = () => [...this.down].reduce((bits, action) => isHold(action) ? bits | actions[action] : bits, 0)
    const before = held()
    let used = 0
    for (const change of this.queue) {
      if (change.at > until) break
      used++
      if ('dx' in change) {
        this.yaw -= change.dx * this.gain()
        this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch - change.dy * this.gain()))
        continue
      }
      const { action, down } = change
      if (down) {
        this.down.add(action)
        this.choose(action)
        if (isHold(action)) {
          pressed |= actions[action]
          if (actions[action] & aimed & ~before && !aim) aim = { yaw: wrapYaw(this.yaw), pitch: clampPitch(this.pitch) }
        }
      } else this.down.delete(action)
    }
    this.queue.splice(0, used)
    this.yaw = ((this.yaw % ANGLE_STEPS) + ANGLE_STEPS) % ANGLE_STEPS
    const tool = this.pendingTool
    this.pendingTool = -1
    const axis = (plus: string, minus: string) => (this.down.has(plus) ? 1 : 0) - (this.down.has(minus) ? 1 : 0)
    return {
      ...(aim ?? { yaw: wrapYaw(this.yaw), pitch: clampPitch(this.pitch) }),
      forward: axis('forward', 'back'), right: axis('right', 'left'),
      // A tap shorter than a step still counts.
      buttons: held() | pressed, tool,
    }
  }

  private choose(action: string): void {
    const carried = this.owned
    if (!carried) return
    if (/^tool[1-5]$/.test(action)) { this.pendingTool = Number(action[4]) - 1; return }
    if (action === 'lastTool') { this.pendingTool = this.lastTool; return }
    const way = action === 'nextTool' ? 1 : action === 'previousTool' ? -1 : 0
    if (!way) return
    const from = this.pendingTool >= 0 ? this.pendingTool : carried.toolNext
    for (let i = 1; i <= 5; i++) {
      const tool = (from + way * i + 10) % 5
      if (has(carried as Runner, tool)) { this.pendingTool = tool; return }
    }
  }
}

/** Connects a canvas to an Input. The browser owns when the mouse can be captured. */
export function listen(canvas: HTMLCanvasElement, input: Input, captured: (active: boolean) => void): () => void {
  const stop = new AbortController()
  const on = <K extends keyof DocumentEventMap>(type: K, run: (event: DocumentEventMap[K]) => void, options: AddEventListenerOptions = {}) =>
    document.addEventListener(type, run, { signal: stop.signal, ...options })
  const active = () => document.pointerLockElement === canvas

  async function capture() {
    if (active()) return
    try {
      // Raw counts, without the acceleration of the desktop.
      await canvas.requestPointerLock({ unadjustedMovement: true })
    } catch {
      try { await canvas.requestPointerLock() } catch { /* The next click tries again. */ }
    }
  }
  canvas.addEventListener('mousedown', event => {
    if (active()) return
    event.preventDefault()
    // Without this the keys can stay with the page around the game.
    canvas.focus({ preventScroll: true })
    void capture()
  }, { signal: stop.signal })
  on('pointerlockchange', () => { input.release(); captured(active()) })
  on('pointermove', event => {
    if (!active()) return
    const parts = event.getCoalescedEvents?.() ?? []
    if (parts.length) for (const part of parts) input.turn(part.timeStamp, part.movementX, part.movementY)
    else input.turn(event.timeStamp, event.movementX, event.movementY)
  })
  on('mousedown', event => { if (active() && input.press(event.timeStamp, 'Mouse' + event.button, true)) event.preventDefault() })
  on('mouseup', event => { if (active() && input.press(event.timeStamp, 'Mouse' + event.button, false)) event.preventDefault() })
  on('contextmenu', event => event.preventDefault())
  on('wheel', event => {
    if (!active() || !event.deltaY) return
    const code = event.deltaY > 0 ? 'WheelDown' : 'WheelUp'
    if (input.press(event.timeStamp, code, true)) { input.press(event.timeStamp, code, false); event.preventDefault() }
  }, { passive: false })
  on('keydown', event => {
    if (!active()) return
    if (event.repeat ? input.uses(event.code) : input.press(event.timeStamp, event.code, true)) event.preventDefault()
  })
  on('keyup', event => { if (active() && input.press(event.timeStamp, event.code, false)) event.preventDefault() })
  window.addEventListener('blur', () => input.release(), { signal: stop.signal })
  return () => { stop.abort(); if (active()) document.exitPointerLock() }
}
