// Stands in for the lobby's loader inside the game frame, and lets a script play through the same events a person causes.
import type { Turn } from './host.ts'

const { port1: loader, port2 } = new MessageChannel()
const fail = (why: unknown) => loader.postMessage({ failed: String(why) })
addEventListener('securitypolicyviolation', event => fail('policy ' + event.violatedDirective + ' ' + event.blockedURI))
addEventListener('error', event => fail(event.error?.stack ?? event.message))
addEventListener('unhandledrejection', event => fail(event.reason?.stack ?? event.reason))

let captured = false
const capture = (on: boolean) => { captured = on; document.dispatchEvent(new Event('pointerlockchange')) }
// A person has a mouse of their own.
if (location.search !== '?play') {
  Object.defineProperty(document, 'pointerLockElement', { get: () => captured ? document.getElementById('world') : null })
  HTMLCanvasElement.prototype.requestPointerLock = async () => capture(true)
  document.exitPointerLock = () => capture(false)
}

let turning: { until: number; from: number; x: number; y: number; dx: number; dy: number } | null = null
function turn(dx: number, dy: number) { if (dx || dy) document.dispatchEvent(new PointerEvent('pointermove', { movementX: dx, movementY: dy, bubbles: true })) }
/** Spreads a turn over time, in the small parts a real mouse sends. */
function follow() {
  if (!turning) return
  const part = Math.min(1, (performance.now() - turning.from) / (turning.until - turning.from))
  const x = Math.round(turning.dx * part), y = Math.round(turning.dy * part)
  turn(x - turning.x, y - turning.y)
  turning.x = x; turning.y = y
  if (part === 1) turning = null
}
setInterval(follow, 2)

const down = new Set<string>()
function key(code: string, on: boolean) {
  if (code.startsWith('Mouse')) document.dispatchEvent(new MouseEvent(on ? 'mousedown' : 'mouseup', { button: Number(code[5]), bubbles: true, cancelable: true }))
  else if (code.startsWith('Wheel')) document.dispatchEvent(new WheelEvent('wheel', { deltaY: code === 'WheelDown' ? 100 : -100, bubbles: true, cancelable: true }))
  else document.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }))
}

loader.onmessage = ({ data }: MessageEvent<Turn>) => {
  if ('scripts' in data) {
    for (const source of data.scripts) {
      const script = document.createElement('script')
      script.textContent = source
      document.body.append(script)
      script.remove()
    }
  } else if ('capture' in data) capture(data.capture)
  else if ('turn' in data) turning = { from: performance.now(), until: performance.now() + Math.max(1, data.ms), x: 0, y: 0, dx: data.turn[0], dy: data.turn[1] }
  else if ('hand' in data) {
    const { move, keys, tap } = data.hand
    turn(...move)
    for (const code of down) if (!keys.includes(code)) { down.delete(code); key(code, false) }
    for (const code of keys) if (!down.has(code)) { down.add(code); key(code, true) }
    if (tap) { key(tap, true); key(tap, false) }
  } else key(data.code, data.down)
}
parent.postMessage('gamelobby:load:2', '*', [port2])
