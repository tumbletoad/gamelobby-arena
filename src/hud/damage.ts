// A small number beside whoever one hits: what one did to them, added up for as long as the hits keep coming.
// It tells no place that the eyes do not see. Nobody out of sight gets a number, and one that stands waits where its rival was seen last.
import type { Frame } from '../net/client.ts'
import { clamp } from '../sim/math.ts'
import { bodyAt, helmet, helmetAt } from '../sim/shapes.ts'
import { body as figure, TICK } from '../sim/tuning.ts'
import type { GameEvent } from '../sim/types.ts'
import type { View } from '../render/engine.ts'
import type { Preferences } from '../client/preferences.ts'
import { element, text } from './index.ts'
import { project, type Spot } from './signs.ts'

/** Seconds it stays after the last hit. The fade comes after. Hits that are no further apart on the host make one total, however late one of them arrives. */
export const stay = 0.9
const fade = 0.2
/** Seconds it still waits once its place is out of sight, so that it does not flicker behind a railing and soon leaves the wall in front. */
const linger = 0.15
/** Seconds that a special sign holds before a plain hit may take its place, so that it can be read under fast fire. */
const hold = 0.45

/** What the last blow was. Each has a sign of its own beside the number, so nobody needs the colour. A later one in this list wins over those before it. */
export const kinds = ['body', 'shield', 'head', 'broke', 'kill'] as const
export type Kind = typeof kinds[number]
/** The shield as its gauge has it, and the signs that the crosshair shows for a head, a broken shield and a kill. The body, as the most usual, has the number alone. */
const signs: Record<Kind, string> = {
  body: '',
  shield: 'M12 3.200 19.500 5.700v5.700c0 4.400-3 7.400-7.500 9-4.500-1.600-7.500-4.600-7.500-9V5.700z',
  head: 'M4 16.500 12 8.500 20 16.500',
  broke: 'M10 3.900 4.500 5.700v5.700c0 3.700 2.100 6.400 5.400 8.100L8.200 13.700 11 11zM15 4.200 19.500 5.700v5.700c0 4.100-2.600 7-6.600 8.700L12.100 14.700 15.300 11z',
  kill: 'M12 3.500 20.500 12 12 20.500 3.500 12Z',
}

/** In the font size of the screen: the circle around the crosshair that stays free, which holds its marks and the arc of the Ram, the gap beside a body, and half the height of a line with its air. */
const free = 2.7, gap = 0.7, tall = 0.66
/** Half the width of a body in metres, and the most of the screen it may push a number away, in half screen heights. */
const body = 0.42, most = 0.34

/**
 * How high a number stands whose box reaches from `left` to `right` and that belongs to somebody at the height `y`. Nothing covers the middle, where one aims:
 * it gives way down (`way` -1) or up (1), along the circle and then along a slope. So it never moves further than its rival, and jumps nowhere.
 * All in half screen heights from the middle, `em` is the font size of the screen.
 */
export function beside(left: number, right: number, y: number, em: number, way: number): number {
  const r = free * em, far = Math.max(0, left, -right), need = far < r * Math.SQRT1_2 ? Math.sqrt(r * r - far * far) : r * Math.SQRT2 - far
  return way * Math.max(way * y, need + tall * em)
}

type Scene = Pick<Frame, 'self' | 'runners' | 'time'> & { space: Pick<Frame['space'], 'sees' | 'water'> }
type Hit = Extract<GameEvent, { type: 'hit' }>
interface Mark {
  node: HTMLElement; line: HTMLElement; number: (value: number) => void; path: Element
  slot: number; sum: number; until: number; lost: number; held: number; kind: Kind; next: Kind
  /** The hit that its sign is from, and the life of its rival that it counts: after `from` until `died`. All in steps of the match. */
  tick: number; from: number; died: number
  /** Beside the body, 1 right and -1 left, and where it gives way to the middle and to others, 1 up and -1 down. Both stay as they began. `pushed`: it stands away from another number. */
  side: number; way: number; pushed: boolean
  /** The place it belongs to, and how high that is above the feet of its rival. `rests`: they fell there in sight, so it may stay without them. */
  x: number; y: number; z: number; up: number; rests: boolean
  /** Last point in sight, which may be a shoulder rather than the centre. */
  visible: { x: number; y: number; z: number }
  px: number; py: number; light: number; popped: number
}

export function createDamage(parent: HTMLElement, rival: (slot: number) => boolean, ended?: AbortSignal) {
  const box = element(parent, 'damage')
  // Everything else lies over them.
  parent.prepend(box)
  const marks: Mark[] = [], spot: Spot = { x: 0, y: 0, far: 0, out: false, side: 0 }, taken: { left: number; right: number; y: number }[] = []
  /** The step in which each rival fell last. What comes later from before it, because its packet was lost, belongs to that life. */
  const falls: number[] = []
  /** What one did to each rival in this life in the order of the host, seen or not. Only what the host took away counts. */
  const blows: { tick: number; amount: number; kind: Kind }[][] = []
  /** The step in which the own life began. Nothing from before it counts any more, because a new round begins with a new life for everybody. */
  let since = -1
  let on = true, motion = true

  function make(): Mark {
    const node = element(box, ''), line = element(node, '', 'p')
    line.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path/><path/></svg>')
    const number = text(element(line, '', 'b'))
    return { node, line, number, path: line.querySelector('svg')!, slot: -1, sum: 0, until: -Infinity, lost: Infinity, held: 0, kind: 'body', next: 'body', tick: 0, from: -1, died: Infinity, side: 1, way: -1, pushed: false, x: 0, y: 0, z: 0, up: 0, rests: false, visible: { x: 0, y: 0, z: 0 }, px: NaN, py: NaN, light: 0, popped: -1 }
  }

  function look(mark: Mark, kind: Kind) {
    mark.kind = mark.next = kind
    mark.line.className = kind
    for (const path of mark.path.querySelectorAll('path')) path.setAttribute('d', signs[kind])
  }

  const sample = { x: 0, y: 0, z: 0 }, head = { x: 0, y: 0, z: 0 }

  function follow(mark: Mark, r: Frame['runners'][number]) {
    mark.x = r.x; mark.y = r.y + mark.up; mark.z = r.z
    Object.assign(mark.visible, sample)
  }

  function inSight(at: typeof sample, space: Scene['space'], view: View, below: boolean) {
    const { x, y, z } = at
    return !project(at, view, wide / half, 1, spot).out && (space.water(x, y, z) > y) === below && space.sees(view.x, view.y, view.z, x, y, z)
  }

  /** Try the centre first, then the tips above or below cover and the sides beside a wall. */
  function sees(r: Frame['runners'][number], { space }: Scene, view: View): boolean {
    const below = space.water(view.x, view.y, view.z) > view.y
    const at = (x: number, y: number, z: number) => { sample.x = x; sample.y = y; sample.z = z; return inSight(sample, space, view, below) }
    // Whoever goes low in water lies under it before the eye is down, and less high than the helmet that shots look for: a head of 0.17 m to each side around 0.88 m, up to 1.07 m.
    const dives = r.low && space.water(r.x, r.y, r.z) > r.y
    if (dives) { head.x = r.x; head.y = r.y + 0.88; head.z = r.z } else helmetAt(r, head)
    const crown = dives ? r.y + 1.07 : head.y + helmet[1], trunk = dives ? bodyAt(figure.eyeLow).slice(0, 1) : bodyAt(r.eye)
    const parts = [{ x: head.x, y: head.y, z: head.z, wide: dives ? 0.17 : helmet[0] }, ...trunk.map(v => ({ x: r.x, y: r.y + (v.bottom + v.top) / 2, z: r.z, wide: v.radius }))]
    if (parts.some(p => at(p.x, p.y, p.z)) || at(head.x, crown, head.z) || at(r.x, r.y + 0.01, r.z)) return true
    const dx = r.x - view.x, dz = r.z - view.z, distance = Math.hypot(dx, dz)
    return distance > 0 && parts.some(({ x, y, z, wide }) => {
      const sx = dz * wide / distance, sz = -dx * wide / distance
      return at(x + sx, y, z + sz) || at(x - sx, y, z - sz)
    })
  }

  /** In each picture before anything new counts, also while something else has the screen. A number goes along as long as the eyes follow its rival, and never tells
   *  where somebody runs behind a wall or beside the picture. Whoever the host no longer shows is out of sight too. */
  function watch(mark: Mark, scene: Scene, view: View) {
    const now = scene.time, r = scene.runners.find(r => r.slot === mark.slot), seen = mark.died === Infinity && !!r && sees(r, scene, view)
    // Once it goes it stands still, and neither a kill out of sight nor somebody who is back keeps it there. Only the next hit in sight does.
    if (now >= mark.lost) mark.until = Math.min(mark.until, mark.lost)
    else if (seen || mark.rests && inSight(mark.visible, scene.space, view, scene.space.water(view.x, view.y, view.z) > view.y)) { if (seen) follow(mark, r!); mark.lost = Infinity }
    else if (mark.lost === Infinity) mark.lost = now + linger
  }

  /** What came since the last picture. It waits for the eyes of this one. */
  const came: Hit[] = [], fell: { slot: number; tick: number; mine: boolean }[] = []

  /** The hits that belong together at the end of a life: none is further from the next one than `stay`. */
  function burst({ slot, from, died }: Mark) {
    const all = blows[slot]!.filter(blow => blow.tick > from && blow.tick <= died)
    return all.slice(all.findLastIndex((blow, i) => !i || blow.tick - all[i - 1]!.tick > stay * TICK))
  }

  function add(e: Hit, scene: Scene, view: View) {
    const now = scene.time, kind: Kind = e.broke ? 'broke' : e.shield ? 'shield' : e.head ? 'head' : 'body'
    const stands = marks.find(m => m.slot === e.slot && now < m.until + fade), from = Math.max(since, falls[e.slot] ?? -1)
    let mark = stands && e.tick <= stands.died ? stands : undefined
    // A hit of an earlier life came late. Its number is gone.
    if (e.tick <= (mark?.from ?? from)) return
    const list = blows[e.slot] = [...(blows[e.slot] ?? []).filter(blow => blow.tick > (stands?.from ?? from)), { tick: e.tick, amount: e.amount - (e.spare ?? 0), kind }].sort((a, b) => a.tick - b.tick)
    // Nothing comes so late that it belongs before the oldest of so many. So that one goes into the next, or away when it was another burst.
    if (list.length > 64) { const old = list.shift()!; if (list[0]!.tick - old.tick <= stay * TICK) list[0]!.amount += old.amount }
    const r = scene.runners.find(r => r.slot === e.slot), seen = !!r && sees(r, scene, view), fresh = !mark
    if (!mark) {
      // A number never tells where somebody is whom one does not see.
      if (!seen) return
      mark = marks.find(m => m.slot === e.slot) ?? marks.find(m => now >= m.until + fade) ?? marks[marks.push(make()) - 1]!
      const up = e.y - r.y
      // On the wire the place is that of the blow, and the picture shows its rival a moment earlier. So only the height counts, if it can be true.
      Object.assign(mark, { slot: e.slot, held: 0, side: 1, pushed: false, tick: -1, from, died: Infinity, rests: false, up: up > 0.2 && up < r.eye + 0.3 ? up : r.eye * 0.72, px: NaN })
    }
    const all = burst(mark), last = all.at(-1)!
    mark.sum = all.reduce((sum, blow) => sum + blow.amount, 0)
    mark.number(Math.max(1, Math.round(mark.sum)))
    // One that comes late only adds. The sign is that of the last blow, also when that came before its rival was in sight, and that of a kill stays.
    if (mark.kind === 'kill' && !fresh || e.tick < mark.tick) return
    mark.tick = last.tick
    // Out of sight it counts on where it stands, but that does not keep it there. Where somebody fell it may stay, because it tells of no place.
    if (mark.died < Infinity ? mark.lost === Infinity : seen) { mark.until = now + stay; mark.lost = Infinity; if (mark.died === Infinity) follow(mark, r!) }
    // The sign of the total before says nothing about a new one.
    if (all.length === 1) mark.held = 0
    const sign = fresh ? kinds[Math.max(...all.filter(blow => blow.tick === last.tick).map(blow => kinds.indexOf(blow.kind)))]! : kind
    if (fresh || kinds.indexOf(sign) >= kinds.indexOf(mark.kind) || now >= mark.held) { look(mark, sign); mark.held = sign === 'head' || sign === 'broke' ? now + hold : 0 }
    else mark.next = sign
    // A steady stream only counts up. It would shake otherwise.
    if (motion && (now - mark.popped > 0.12 || kind === 'broke')) mark.line.animate([{ transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 110, easing: 'ease-out' })
    mark.popped = now
  }

  function end({ slot, tick, mine }: typeof fell[number], now: number) {
    falls[slot] = Math.max(tick, falls[slot] ?? -1)
    const mark = marks.find(m => m.slot === slot && now < m.until + fade && m.from < tick && m.died === Infinity)
    if (!mark) return
    mark.died = tick
    // Where somebody fell in sight it stays at the place without them. A kill out of sight gives it no longer than it had.
    mark.rests = mark.lost === Infinity
    if (!mine) return
    look(mark, 'kill')
    if (mark.rests) mark.until = now + stay
    if (motion) mark.line.animate([{ transform: 'scale(1.3)' }, { transform: 'none' }], { duration: 160, easing: 'ease-out' })
  }

  function clear() {
    came.length = fell.length = blows.length = 0
    for (const mark of marks) { mark.until = -Infinity; mark.slot = -1 }
  }

  let half = innerHeight / 2, wide = innerWidth / 2, em = 0.031
  const measure = () => { half = innerHeight / 2; wide = innerWidth / 2; em = (parseFloat(getComputedStyle(box).fontSize) || 16.7) / half }
  addEventListener('resize', measure, { signal: ended })
  measure()

  // The browser builds what it needs for the letters and the signs at their first look, and the picture waits for it. So they all stand there once during the countdown, too faint to see.
  let trial: Mark | null = null, looks = 0
  function rehearse() {
    trial ??= make()
    if (looks % 6 === 0) { look(trial, kinds[looks / 6 % kinds.length]!); trial.number(1234567890) }
    trial.node.style.opacity = '0.01'; trial.node.style.transform = `translate(${looks}px,60px)`
    if (++looks > 6 * kinds.length * 2) trial.node.remove()
  }

  return {
    hit(e: Hit) { if (on && rival(e.slot)) came.push(e) },
    /** Somebody went down in this step, `mine` by an own blow. */
    fell(slot: number, tick: number, mine: boolean) { if (on && rival(slot)) fell.push({ slot, tick, mine }) },
    /** The own life began in step `tick`. */
    begin(tick: number) { clear(); since = tick },
    configure({ damageNumbers, motion: moves }: Preferences) {
      on = damageNumbers; motion = moves
      if (on) return
      clear()
      trial?.node.remove(); trial = null
    },
    /** `shown` is false while something else has the screen. */
    update(scene: Scene, view: View, shown: boolean) {
      if (on && looks <= 6 * kinds.length * 2) rehearse()
      const now = scene.time
      for (const mark of marks) if (now < mark.until + fade) watch(mark, scene, view)
      for (const e of came) add(e, scene, view)
      for (const fall of fell) end(fall, now)
      came.length = fell.length = taken.length = 0
      for (const mark of marks) {
        if (mark.next !== mark.kind && now >= mark.held) look(mark, mark.next)
        const light = shown ? clamp((mark.until + fade - now) / fade, 0, 1) : 0
        const edge = wide / half, { x, y, far, out } = project(mark, view, edge, 1, spot), inside = light > 0 && !out
        if (inside) {
          const size = 1 / (Math.tan(view.fov / 2) * 9 / 16 / view.zoom * Math.max(0.5, far)), across = (1.5 + 0.55 * String(Math.round(mark.sum)).length) * em
          // On the right, and on the left only for whoever stands at the right edge. It changes only when it leaves the picture and has room on the other side. Down around the crosshair, and up for whoever stands above it.
          const beyond = Math.min(body * size, most) + gap * em, fresh = Number.isNaN(mark.px)
          if (fresh) mark.way = y > tall * em ? 1 : -1
          if (fresh ? x + beyond + across > edge * 0.96 : mark.side * x + beyond + across > edge && across + beyond - mark.side * x < edge) mark.side = -mark.side
          mark.node.className = mark.side < 0 ? 'left' : ''
          const inner = x + mark.side * beyond, left = Math.min(inner, inner + mark.side * across), right = left + across
          let up = beside(left, right, y, em, mark.way)
          // Whoever stands together has the numbers over each other. Each goes on until it meets none, and comes back only when there is some room beside it.
          const wanted = up, air = mark.pushed ? 0.4 * em : 0
          for (let hit = true; hit;) {
            hit = false
            for (const other of taken) if (Math.abs(other.y - up) < 2 * tall * em - 1e-9 && left < other.right + gap * em + air && right > other.left - gap * em - air) { up = other.y + mark.way * 2 * tall * em; hit = true }
          }
          mark.pushed = up !== wanted
          taken.push({ left, right, y: up })
          const grid = devicePixelRatio
          const px = Math.round((wide + inner * half) * grid) / grid - wide, py = Math.round((half - up * half) * grid) / grid - half
          if (px !== mark.px || py !== mark.py) mark.node.style.transform = `translate(${mark.px = px}px,${mark.py = py}px)`
        }
        const shows = inside ? light : 0
        if (Math.abs(shows - mark.light) > 0.02 || (shows === 0) !== (mark.light === 0)) mark.node.style.opacity = String(mark.light = shows)
      }
    },
  }
}
