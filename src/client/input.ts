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

/** 0.022 degrees per count at sensitivity 1, as in Counter-Strike. */
const COUNT = 0.022 / 360 * ANGLE_STEPS
/** Horizontal degrees of the picture on a 4:3 screen, the measure of Counter-Strike, from the tangent of half the angle at 16:9. */
const narrow = (half: number) => Math.atan(half * 3 / 4)
/** Milliseconds of rest after which the count of the mouse starts again. */
const REST = 1000

/** One request for the mouse. `raw` says that it was for counts without the acceleration of the desktop, and that the browser understood it. */
interface Question { raw: boolean; refuse(error?: unknown): void }
type Change =
  /** Counts to the right and down. `own` ones come from the mouse, others from the edge of the screen. */
  | { at: number; dx: number; dy: number; own: boolean }
  | { at: number; action: string; down: boolean }

/**
 * Keeps mouse and keys on one timeline, so a step gets the aim and the buttons of its own moment,
 * whatever the frame rate is.
 */
export class Input {
  /** The actions pressed on the latest step, including taps. */
  pressed = 0
  /** Everything that went down on that step, in the order of the hand. */
  readonly downs: string[] = []
  /** True while the score table is wanted. */
  scores = false
  /** What the mouse sent sideways since it last rested, and how far the view turned to the right for it. `raw` says that no acceleration of the system is in it. */
  readonly travel = { counts: 0, degrees: 0, raw: false, at: 0 }
  /** Of the latest step or picture. Counts that no step has used yet go by it. */
  private zoom = 1
  private dark = false
  private yaw = 0
  private pitch = 0
  private readonly queue: Change[] = []
  private readonly down = new Set<string>()
  private pendingTool = -1
  private lastTool = 0
  private owned: Pick<Runner, 'tool' | 'toolNext' | 'owned' | 'ammo'> | null = null
  protected preferences: Preferences

  constructor(preferences: Preferences) { this.preferences = preferences }

  configure(preferences: Preferences): void { this.preferences = preferences }

  /** What a key or button stands for. */
  protected action(code: string): string | undefined { return this.preferences.actions.get(code) }

  /** Point the view somewhere, for example after a spawn. With `keep` what the mouse does after the latest step still turns it. */
  face(yaw: number, pitch: number, keep = false): void {
    this.yaw = yaw; this.pitch = pitch
    if (!keep) for (const c of this.queue) if ('dx' in c) c.dx = c.dy = 0
    this.recount()
  }

  /** Keep up with what the runner carries. */
  carry(runner: Pick<Runner, 'tool' | 'toolNext' | 'owned' | 'ammo'>): void {
    if (this.owned && this.owned.tool !== runner.tool) this.lastTool = this.owned.tool
    this.owned = { tool: runner.tool, toolNext: runner.toolNext, owned: runner.owned, ammo: runner.ammo }
  }

  request(tool: number): void { if (!this.dark) this.pendingTool = tool }

  turn(at: number, dx: number, dy: number, own = true): void { if (!this.dark) this.queue.push({ at, dx, dy, own }) }

  /** `code` is KeyboardEvent.code, Mouse0..4, WheelUp or WheelDown. Returns whether the game uses it. */
  press(at: number, code: string, down: boolean): boolean {
    const action = this.action(code)
    if (!action) return false
    if (this.dark) return true
    if (action === 'scores') this.scores = down
    else this.queue.push({ at, action, down })
    return true
  }

  /** Held keys repeat in the browser. The game ignores that, and so should the page. */
  uses(code: string): boolean { return !!this.action(code) }

  /** Leave held attacks behind. A last click on the death picture may still be in the queue. */
  leaveSpectator(): void {
    for (const key of this.down) if (isHold(key) && actions[key] & aimed) this.down.delete(key)
    for (const c of this.queue) if ('action' in c && isHold(c.action) && actions[c.action] & aimed) c.down = false
  }

  /** After a capture the mouse may count in another way, and after a spawn the view did not turn there by its counts. */
  recount(): void { this.travel.counts = this.travel.degrees = 0 }

  /** Lets go of everything, for example when the mouse is released. */
  release(): void {
    this.queue.length = 0
    this.down.clear()
    this.pressed = this.downs.length = 0
    this.scores = false
  }

  /**
   * True while the player has no picture. It lets go of everything, and nothing moves the aim or fires. What is still held when the picture comes back
   * counts only after a new press.
   */
  set blind(value: boolean) {
    if (value === this.dark) return
    this.dark = value
    this.release()
    this.pendingTool = -1
  }

  /** The newest aim, including movement that no step has used yet. `zoom` is that of the picture. */
  aim(zoom = this.zoom): { yaw: number; pitch: number } {
    this.zoom = zoom
    let yaw = this.yaw, pitch = this.pitch
    const gain = this.gain(), up = this.preferences.invertY ? gain : -gain
    for (const c of this.queue) if ('dx' in c) { yaw -= c.dx * gain; pitch = clampPitch(pitch + c.dy * up) }
    return { yaw: wrapYaw(yaw), pitch }
  }

  private gain(): number {
    const { sensitivity, zoomSensitivity, fov } = this.preferences
    if (this.zoom === 1) return COUNT * sensitivity
    // As in Counter-Strike: slower by as much as the angle of the picture gets smaller, then the player's own factor.
    const half = Math.tan(fov * Math.PI / 360)
    return COUNT * sensitivity * zoomSensitivity * narrow(half / this.zoom) / narrow(half)
  }

  /** Still down after the last sample, including when a fresh stream has no first step yet. */
  get held(): number {
    return [...this.down].reduce((bits, action) => isHold(action) ? bits | actions[action] : bits, 0)
  }

  /** When the next key goes down or up, if that is not after `until`. */
  next(until: number): number | undefined {
    let at = -Infinity
    for (const c of this.queue) {
      if (c.at > until) return
      at = Math.max(at, c.at)
      if ('action' in c) return at
    }
  }

  /** What is down after the latest step. */
  get keys(): Pick<Wish, 'forward' | 'right' | 'buttons'> {
    const axis = (plus: string, minus: string) => (this.down.has(plus) ? 1 : 0) - (this.down.has(minus) ? 1 : 0)
    return { forward: axis('forward', 'back'), right: axis('right', 'left'), buttons: this.held }
  }

  /** Everything up to a moment, as one step. With `single` it ends behind the first key that goes down or up. `zoom` is that of the step, so it never matters when a picture comes. */
  take(until: number, zoom = this.zoom, single = false): Wish {
    this.zoom = zoom
    const gain = this.gain(), up = this.preferences.invertY ? gain : -gain
    let pressed = 0
    let aim: { yaw: number; pitch: number } | null = null
    const before = this.held
    let used = 0
    this.downs.length = 0
    for (const change of this.queue) {
      if (change.at > until) break
      used++
      if ('dx' in change) {
        const { travel } = this, { at, dx, dy, own } = change
        if (own) {
          if (at - travel.at > REST) this.recount()
          travel.at = at; travel.counts += dx; travel.degrees += dx * gain / ANGLE_STEPS * 360
        }
        this.yaw -= dx * gain
        this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch + dy * up))
        continue
      }
      const { action, down } = change
      if (down) {
        this.down.add(action)
        this.downs.push(action)
        this.choose(action)
        if (isHold(action)) {
          pressed |= actions[action]
          if (actions[action] & aimed & ~before && !aim) aim = { yaw: wrapYaw(this.yaw), pitch: clampPitch(this.pitch) }
        }
      } else this.down.delete(action)
      if (single) break
    }
    this.pressed = pressed
    this.queue.splice(0, used)
    this.yaw = ((this.yaw % ANGLE_STEPS) + ANGLE_STEPS) % ANGLE_STEPS
    const tool = this.pendingTool
    this.pendingTool = -1
    const { forward, right, buttons } = this.keys
    return {
      ...(aim ?? { yaw: wrapYaw(this.yaw), pitch: clampPitch(this.pitch) }),
      forward, right,
      // A tap shorter than a step still counts.
      buttons: buttons | pressed, tool,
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

/** `refused` follows a click that did not capture the mouse. `open` is play without capture. */
export type Mouse = 'free' | 'refused' | 'held' | 'open'

/** An open mouse turns the view by itself in this part of the screen along its edges. */
const EDGE = 0.12
/** Counts per second at the very edge. */
const EDGE_TURN = 3200

/** Connects a canvas to an Input. The browser owns when the mouse can be captured. `changed` also hears whether the counts are raw, which a free mouse never has. */
export function listen(canvas: HTMLCanvasElement, input: Input, changed: (mouse: Mouse, raw: boolean) => void): () => void {
  const stop = new AbortController()
  const on = <K extends keyof DocumentEventMap>(type: K, run: (event: DocumentEventMap[K]) => void, options: AddEventListenerOptions = {}) =>
    document.addEventListener(type, run, { signal: stop.signal, ...options })
  const locked = () => document.pointerLockElement === canvas
  let mouse: Mouse = 'free', turning: ReturnType<typeof setInterval> | undefined
  /** The newest one. Whatever answers an older one counts for nothing. */
  let question: Question | undefined
  /** Runs while an answer may still come. */
  let waiting: ReturnType<typeof setTimeout> | undefined
  /** The browser has said that it has no raw counts. */
  let plain = false
  const edge = { x: 0, y: 0 }
  const active = () => mouse === 'held' || mouse === 'open'

  function become(next: Mouse, raw = false) {
    if (next === mouse && next !== 'refused') return
    mouse = next
    input.release()
    input.recount()
    input.travel.raw = raw
    canvas.style.cursor = next === 'open' ? 'none' : ''
    clearInterval(turning)
    edge.x = edge.y = 0
    if (next === 'open') turning = setInterval(() => { if (edge.x || edge.y) input.turn(performance.now(), edge.x * EDGE_TURN / 125, edge.y * EDGE_TURN / 125, false) }, 8)
    changed(next, raw)
  }

  const wait = (ms: number, then: () => void) => { clearTimeout(waiting); waiting = setTimeout(() => { waiting = undefined; then() }, ms) }
  const giveUp = () => { if (!active()) become('refused') }

  /** A browser says yes with an event. It says no with a promise, with an event, with both a moment apart, or not at all, and a yes can come after a long silence. */
  function ask(raw: boolean) {
    let why: string | undefined
    const mine: Question = question = {
      raw: false,
      refuse(error?: unknown) {
        if (error instanceof DOMException) why = error.name
        if (why === 'NotSupportedError') plain = true
        if (question !== mine || waiting === undefined) return
        // The second half of a refusal must not count as the answer to the next question.
        // Plain counts are for a browser without raw ones. Any other refusal, such as a click too soon after Escape, would bring the acceleration back for the whole match.
        wait(40, () => { if (raw && (!why || plain)) ask(false); else giveUp() })
      },
    }
    wait(800, giveUp)
    // A browser that does not know the wish never reads it.
    const options = raw ? { get unadjustedMovement() { mine.raw = true; return true } } : undefined
    try { Promise.resolve(canvas.requestPointerLock(options)).catch(mine.refuse) } catch (error) { mine.refuse(error) }
  }

  /** How far into the edge a place is, from -1 to 1. */
  const depth = (at: number, size: number) => {
    const from = at / size
    return from < EDGE ? -((1 - from / EDGE) ** 2) : from > 1 - EDGE ? (1 - (1 - from) / EDGE) ** 2 : 0
  }

  canvas.addEventListener('mousedown', event => {
    if (active()) return
    event.preventDefault()
    // Without this the keys can stay with the page around the game.
    canvas.focus({ preventScroll: true })
    if (waiting === undefined) ask(!plain)
  }, { signal: stop.signal })
  on('pointerlockchange', () => {
    if (!locked()) { become('free'); return }
    clearTimeout(waiting); waiting = undefined
    become('held', question?.raw)
  })
  on('pointerlockerror', () => question?.refuse())
  on('pointermove', event => {
    if (!active()) return
    const parts = event.getCoalescedEvents?.() ?? []
    if (parts.length) for (const part of parts) input.turn(part.timeStamp, part.movementX, part.movementY)
    else input.turn(event.timeStamp, event.movementX, event.movementY)
    if (mouse === 'open') { edge.x = depth(event.clientX, innerWidth); edge.y = depth(event.clientY, innerHeight) }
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
    if (mouse === 'refused' && event.code === 'Enter') { event.preventDefault(); become('open'); return }
    if (mouse === 'open' && event.code === 'Escape') { become('free'); return }
    if (!active()) return
    if (event.repeat ? input.uses(event.code) : input.press(event.timeStamp, event.code, true)) event.preventDefault()
  })
  on('keyup', event => { if (active() && input.press(event.timeStamp, event.code, false)) event.preventDefault() })
  window.addEventListener('blur', () => { if (mouse === 'open') become('free'); else input.release() }, { signal: stop.signal })
  return () => {
    stop.abort(); clearInterval(turning); clearTimeout(waiting); waiting = undefined
    if (locked()) document.exitPointerLock()
    // The browser may still hand over the mouse, to nobody.
    else if (question) document.addEventListener('pointerlockchange', function late() {
      if (!locked()) return
      document.removeEventListener('pointerlockchange', late)
      document.exitPointerLock()
    })
  }
}
