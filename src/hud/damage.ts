// A small number beside whoever one hits: what one did to them, added up for as long as the hits keep coming.
// It tells no place that the eyes do not see. Nobody out of sight gets a number, and one that stands waits where its rival was seen last.
import type { Frame } from '../net/client.ts'
import { clamp } from '../sim/math.ts'
import { TICK } from '../sim/tuning.ts'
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
/** Seconds after which the word of a hit comes no more. The host gives up a line that has not confirmed something for two. */
const latest = 3
/** Seconds that a special sign holds before a plain hit may take its place, so that it can be read under fast fire. */
const hold = 0.45

/** What the last blow was. Each has a sign of its own beside the number, so nobody needs the colour. A later one in this list wins over those before it. */
export const kinds = ['body', 'shield', 'head', 'broke', 'kill'] as const
export type Kind = typeof kinds[number]
const special = (kind: Kind) => kind === 'head' || kind === 'broke'
/** What one step did to somebody, in this order: the shield, its break, and then the body. */
const course: readonly Kind[] = ['shield', 'broke', 'head', 'body']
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

type Scene = Pick<Frame, 'self' | 'runners' | 'time'> & { space: Pick<Frame['space'], 'glimpse' | 'water'> }
/** Places in the world on the figure of somebody as this picture draws it, three numbers each: the middle first, then all that reaches furthest. Nothing for whoever the picture does not have. */
export type Drawn = (slot: number) => ArrayLike<number> | null
interface Place { x: number; y: number; z: number }
type Hit = Extract<GameEvent, { type: 'hit' }>
interface Mark {
  node: HTMLElement; line: HTMLElement; number: (value: number) => void; path: Element
  slot: number; sum: number; until: number; lost: number; held: number; kind: Kind; next: Kind
  /** The last hit that it counts, and the life of its rival that it counts: after `from` until `died`. All in steps of the match. */
  tick: number; from: number; died: number
  /** Beside the body, 1 right and -1 left, and where it gives way to the middle and to others, 1 up and -1 down. Both stay as they began. `pushed`: it stands away from another number. */
  side: number; way: number; pushed: boolean
  /** The place it belongs to, and how high that is above the feet of its rival. `rests`: they fell there in sight, so it may stay without them. */
  x: number; y: number; z: number; up: number; rests: boolean
  /** The last place of theirs in sight, which may be a shoulder rather than the middle. */
  visible: Place
  px: number; py: number; light: number; popped: number
}

export function createDamage(parent: HTMLElement, rival: (slot: number) => boolean, ended?: AbortSignal) {
  const box = element(parent, 'damage')
  // Everything else lies over them.
  parent.prepend(box)
  const marks: Mark[] = [], spot: Spot = { x: 0, y: 0, far: 0, out: false, side: 0 }, taken: { left: number; right: number; y: number }[] = []
  /** The steps in which each rival fell, `mine` by an own blow, and when the word of it came. A hit from before one of them, whose packet was lost, belongs to that life. */
  const falls: { tick: number; mine: boolean; time: number }[][] = []
  /** What one did to each rival in this life in the order of the host, seen or not, and when the word of it came. Only what the host took away counts. */
  const blows: { tick: number; amount: number; kind: Kind; time: number }[][] = []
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

  function follow(mark: Mark, r: Frame['runners'][number], at: Place) {
    mark.x = r.x; mark.y = r.y + mark.up; mark.z = r.z
    mark.visible = at
  }

  let scene: Scene, view: View, drawn: Drawn
  /** What each rival has in sight in this picture, as far as somebody asked. */
  const looked = new Map<number, Place | null>()
  /** Turns the view, which is the same for every place of a picture. */
  const eyes = { c: 1, s: 0, cp: 1, sp: 0, cr: 1, sr: 0, side: 1, up: 1, below: false }
  function open() {
    const { x, y, z, yaw, pitch, roll, fov, zoom } = view
    eyes.c = Math.cos(yaw); eyes.s = Math.sin(yaw); eyes.cp = Math.cos(pitch); eyes.sp = Math.sin(pitch); eyes.cr = Math.cos(roll); eyes.sr = Math.sin(roll)
    eyes.up = Math.tan(fov / 2) * 9 / 16 / zoom; eyes.side = eyes.up * wide / half
    eyes.below = scene.space.water(x, y, z) > y
    looked.clear()
  }
  /** Inside the picture, and on the same side of the water as the eyes. */
  function wanted(x: number, y: number, z: number) {
    const { c, s, cp, sp, cr, sr, side, up, below } = eyes, dx = x - view.x, dy = y - view.y, dz = z - view.z, flat = -dx * s - dz * c, ahead = flat * cp + dy * sp
    const right = dx * c - dz * s, high = dy * cp - flat * sp
    return ahead >= 0.1 && Math.abs(right * cr + high * sr) <= side * ahead && Math.abs(high * cr - right * sr) <= up * ahead && (scene.space.water(x, y, z) > y) === below
  }
  /** The first of these places in sight. */
  function glimpse(places: ArrayLike<number>): Place | null {
    const i = 3 * scene.space.glimpse(view.x, view.y, view.z, places, wanted)
    return i < 0 ? null : { x: places[i], y: places[i + 1], z: places[i + 2] }
  }
  /** A place on the drawn figure of somebody that the eyes reach, if there is one. */
  function sees(slot: number): Place | null {
    let at = looked.get(slot)
    if (at === undefined) { const places = drawn(slot); looked.set(slot, at = places && glimpse(places)) }
    return at
  }

  /** In each picture before anything new counts, also while something else has the screen. A number goes along as long as the eyes follow its rival, and never tells
   *  where somebody runs behind a wall or beside the picture. Whoever the host no longer shows is out of sight too. */
  function watch(mark: Mark) {
    const now = scene.time
    // Once it goes it stands still, and neither a kill out of sight nor somebody who is back keeps it there. Only the next hit in sight does.
    if (now >= mark.lost) { mark.until = Math.min(mark.until, mark.lost); return }
    const r = mark.died === Infinity ? scene.runners.find(r => r.slot === mark.slot) : undefined, at = r && sees(mark.slot)
    if (at) follow(mark, r, at)
    if (at || mark.rests && glimpse([mark.visible.x, mark.visible.y, mark.visible.z])) mark.lost = Infinity
    else if (mark.lost === Infinity) mark.lost = now + linger
  }

  /** What came since the last picture. It waits for the eyes of this one. */
  const came: Hit[] = [], fell: { slot: number; tick: number; mine: boolean }[] = []

  /** The hits that belong together at the end of a life: none is further from the next one than `stay`. */
  function burst({ slot, from, died }: Mark) {
    const all = blows[slot]!.filter(blow => blow.tick > from && blow.tick <= died)
    return all.slice(all.findLastIndex((blow, i) => !i || blow.tick - all[i - 1]!.tick > stay * TICK))
  }

  /** The life of a rival that a step belongs to: after `from`, and up to its end if that is known. */
  function life(slot: number, tick: number) {
    const all = falls[slot] ?? []
    return { from: Math.max(since, ...all.filter(fall => fall.tick < tick).map(fall => fall.tick)), end: all.find(fall => fall.tick >= tick) }
  }

  /** Writes the total and the sign. Both follow from the hits and the falls that are known by now and not from the order of their word. */
  function write(mark: Mark) {
    const all = burst(mark), last = all.at(-1)!, end = life(mark.slot, last.tick).end
    mark.sum = all.reduce((sum, blow) => sum + blow.amount, 0)
    mark.number(Math.max(1, Math.round(mark.sum)))
    mark.tick = last.tick
    if (end?.mine) { if (mark.kind !== 'kill') look(mark, 'kill'); return }
    // A break and a head hold against plain hits for a moment, and a break against a head. Then the sign is that of the last hit.
    let kind: Kind = 'body', held = -Infinity
    for (const blow of all) if (kinds.indexOf(blow.kind) >= kinds.indexOf(kind) || blow.tick >= held) { kind = blow.kind; held = special(kind) ? blow.tick + hold * TICK : -Infinity }
    // The word that took the shortest way tells when a step was, so a late one makes no moment longer.
    look(mark, kind); mark.next = last.kind; mark.held = Math.min(...all.map(blow => blow.time - blow.tick / TICK)) + held / TICK
  }

  function add(e: Hit) {
    const now = scene.time, kind: Kind = e.broke ? 'broke' : e.shield ? 'shield' : e.head ? 'head' : 'body'
    if (e.tick <= since) return
    const list = blows[e.slot] = [...blows[e.slot] ?? [], { tick: e.tick, amount: e.amount - (e.spare ?? 0), kind, time: now }].sort((a, b) => a.tick - b.tick || course.indexOf(a.kind) - course.indexOf(b.kind))
    // What lies before a pause that nothing can fill any more belongs to no number.
    const newest = list.at(-1)!.tick, old = list.findLastIndex((blow, i) => i > 0 && blow.tick < newest - latest * TICK && blow.tick - list[i - 1]!.tick > stay * TICK)
    if (old > 0) list.splice(0, old)
    const { from, end } = life(e.slot, newest)
    // A hit of an earlier life came late. Its number is gone.
    if (e.tick <= from) return
    const stands = marks.find(m => m.slot === e.slot && now < m.until + fade), r = scene.runners.find(r => r.slot === e.slot), at = r ? sees(e.slot) : null
    let mark = stands?.from === from ? stands : undefined
    const late = !!mark && e.tick < mark.tick
    if (!mark) {
      // A number never tells where somebody is whom one does not see. After a fall one begins only as long as it would have stood there in time.
      if (!r || !at || end && (now >= end.time + stay || end.tick - list.at(-1)!.tick > (stay + fade) * TICK)) return
      mark = marks.find(m => m.slot === e.slot) ?? marks.find(m => now >= m.until + fade) ?? marks[marks.push(make()) - 1]!
      const up = e.y - r.y
      // On the wire the place is that of the blow, and the picture shows its rival a moment earlier. So only the height counts, if it can be true.
      Object.assign(mark, { slot: e.slot, side: 1, pushed: false, tick: -1, from, died: end?.tick ?? Infinity, rests: !!end, lost: Infinity, kind: 'body', up: up > 0.2 && up < r.eye + 0.3 ? up : r.eye * 0.72, px: NaN })
      if (end) { mark.until = now + stay; follow(mark, r, at) }
    }
    write(mark)
    // One that comes late only adds, and after a kill nothing gives it more time.
    if (late || end?.mine) return
    // Out of sight it counts on where it stands, but that does not keep it there. Where somebody fell it may stay, because it tells of no place.
    if (mark.died < Infinity ? mark.lost === Infinity : at) { mark.until = now + stay; mark.lost = Infinity; if (mark.died === Infinity) follow(mark, r!, at!) }
    // A steady stream only counts up. It would shake otherwise.
    if (motion && (now - mark.popped > 0.12 || kind === 'broke')) mark.line.animate([{ transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 110, easing: 'ease-out' })
    mark.popped = now
  }

  function fall({ slot, tick, mine }: typeof fell[number], now: number) {
    const all = falls[slot] ??= []
    if (tick <= since || all.some(one => one.tick === tick)) return
    all.push({ tick, mine, time: now }); all.sort((a, b) => a.tick - b.tick)
    if (all.length > 4) all.shift()
    const mark = marks.find(m => m.slot === slot && now < m.until + fade)
    if (!mark) return
    const { from, end } = life(slot, blows[slot]!.at(-1)!.tick)
    // The word of an earlier death came after that of the first hits on the next life. Those alone count now.
    if (from !== mark.from) { mark.from = from; write(mark) }
    if (end?.tick !== tick) return
    mark.died = tick
    // Where somebody fell in sight it stays at the place without them. A kill out of sight gives it no longer than it had.
    mark.rests = mark.lost === Infinity
    if (!mine) return
    write(mark)
    if (mark.rests) mark.until = now + stay
    if (motion) mark.line.animate([{ transform: 'scale(1.3)' }, { transform: 'none' }], { duration: 160, easing: 'ease-out' })
  }

  function clear() {
    came.length = fell.length = blows.length = falls.length = 0
    for (const mark of marks.splice(0)) mark.node.remove()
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
    begin(tick: number) {
      since = tick
      for (const list of [...blows, ...falls]) if (list) for (let i = list.length; i--;) if (list[i]!.tick <= tick) list.splice(i, 1)
      // Hits of the new life may have been told first.
      for (const mark of marks) if (mark.tick <= tick) { mark.until = -Infinity; mark.slot = -1 } else if (mark.from < tick) { mark.from = tick; write(mark) }
    },
    configure({ damageNumbers, motion: moves }: Preferences) {
      on = damageNumbers; motion = moves
      if (on) return
      clear()
      trial?.node.remove(); trial = null
    },
    /** `shown` is false while something else has the screen. */
    update(frame: Scene, eye: View, shown: boolean, figures: Drawn) {
      scene = frame; view = eye; drawn = figures; open()
      if (on && looks <= 6 * kinds.length * 2) rehearse()
      const now = scene.time
      for (const mark of marks) if (now < mark.until + fade) watch(mark)
      for (const e of came) add(e)
      for (const one of fell) fall(one, now)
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
