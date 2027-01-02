// The screen of somebody who only watches: the score, the map and the feed as for everybody, and nothing of a runner of their own.
// Over each runner stand their number, their name, and what they have left, also through walls. H takes all of it away.
import type { Mouse } from '../client/input.ts'
import { spare, type Preferences } from '../client/preferences.ts'
import type { Sign } from '../map/view.ts'
import type { Frame } from '../net/client.ts'
import type { View } from '../render/engine.ts'
import { TICK, tools, vitals } from '../sim/tuning.ts'
import type { Runner } from '../sim/types.ts'
import { createFeed } from './feed.ts'
import { element, keyName, readable, scale, text, toggle, toolLabels, type HudOptions } from './index.ts'
import { createScore } from './score.ts'
import { createSigns, project, type Spot } from './signs.ts'
import { style } from './style.ts'
import { createTable } from './table.ts'

const own = `
.hud.clean { display: none }
.hud .tags { inset: 0; overflow: hidden }
.hud .tag { position: absolute; left: 50%; top: 50%; will-change: transform; font-size: 1.05em; white-space: nowrap }
.hud .tag > div { position: absolute; bottom: .5em; left: 0; transform: translateX(-50%); transform-origin: 50% 100%; text-align: center }
.hud .tag span { -webkit-text-stroke: .18em rgba(8,12,14,.85); paint-order: stroke fill; text-shadow: none }
.hud .tag.hurt .bar.life { color: #ff7a5c }
.hud .left { width: 4.6em; margin: .12em auto 0; padding: 1px; background: rgba(8,12,14,.72) }
.hud .left .bar { height: .26em; margin: 0 }
.hud .left .bar + .bar { margin-top: 1px }
.hud .left .bar.armour { color: #8fe3f5 }
.hud .with { left: 50%; bottom: 1.6em; transform: translateX(-50%); padding: .5em 1.3em .65em; text-align: center; background: var(--plate); text-shadow: none }
.hud .with b { font-size: 1.35em; font-weight: 600 }
.hud .with span { margin-left: .7em; opacity: .85 }
.hud .with .left { width: auto; min-width: 13em; margin-top: .35em; background: none }
.hud .with .left .bar { height: .42em }
.hud .keys { left: 50%; bottom: 7.2em; transform: translateX(-50%); display: flex; flex-wrap: wrap; justify-content: center; gap: .35em 1.3em; width: max-content; max-width: calc(100% - 3em); padding: .45em .9em .5em; background: var(--plate); text-shadow: none; transition: opacity .4s }
.hud .keys.hidden { visibility: visible }
.hud .keys kbd { font: inherit; font-weight: 600; margin-right: .45em; padding: .08em .45em .02em; color: #15181a; background: #f6f2ea }
.hud .speed { left: 50%; bottom: 4.2em; transform: translateX(-50%); padding: .25em .8em .3em; background: var(--plate); text-shadow: none; transition: opacity .25s }
`
/** Seconds that the keys stand there, at the start and again with the first runner whom one goes along with, and that the speed does. */
const stay = { keys: 10, speed: 0.9 }
/** Metres within which a tag has its full size, the least part of it, and metres from which it is only a number. */
const near = 18, least = 0.72, far = 42

interface Left { armour: (v: number) => void; life: (v: number) => void; hide: (v: boolean) => void }
function bars(parent: HTMLElement): Left {
  const box = element(parent, 'left'), bar = (name: string) => scale(element(element(box, 'bar ' + name), '', 'i'))
  return { armour: bar('armour'), life: bar('life'), hide: toggle(box, 'hidden') }
}
/** What was charged on top of a full shield shows as full. */
const fill = ({ armour, life }: Left, r: Runner) => { armour(Math.min(1, r.shield / vitals.shield)); life(r.health / vitals.health) }

/** What the picture shows now: whom it goes along with, or -1, whether through their eyes, and how fast it flies. */
export interface Flight { watching: number; eyes: boolean; speed: number }

export function createWatch(root: HTMLElement, options: HudOptions) {
  const { slots, colors } = options, ended = new AbortController()
  element(root, '', 'style').textContent = style + own
  const hud = element(root, 'hud'), clean = toggle(hud, 'clean'), results = toggle(hud, 'results'), reading = toggle(hud, 'reading')
  const score = createScore(hud, options), panel = element(hud, 'panel'), { box: feed, fell } = createFeed(hud, options)
  const layer = element(hud, 'tags'), drawSigns = createSigns(hud, panel, [], 0, feed, ended.signal)
  hud.prepend(layer)
  const tags = slots.map((s, slot) => {
    const node = element(layer, 'tag hidden'), box = element(node, ''), name = element(box, '', 'span')
    name.style.color = readable(colors[slot])
    return { node, box, name: text(name), left: bars(box), hide: toggle(node, 'hidden'), hurt: toggle(node, 'hurt'), full: `${slot + 1} ${s.name}`, place: '' }
  })
  const beside = element(hud, 'with hidden'), who = element(beside, '', 'b'), whoText = text(who), holds = text(element(beside, '', 'span')), has = bars(beside), showWith = toggle(beside, 'hidden')
  const countBox = element(hud, 'count hidden'), count = text(element(countBox, '', 'span')), note = element(countBox, '', 'small'), showCount = toggle(countBox, 'hidden'), started = toggle(note, 'gone')
  const keys = element(hud, 'keys'), showKeys = toggle(keys, 'hidden'), speedBox = element(hud, 'speed hidden'), speedText = text(speedBox), showSpeed = toggle(speedBox, 'hidden')
  const grab = element(hud, 'grab'), grabText = text(element(grab, '', 'b')), grabMore = text(element(grab, '', 'span')), showGrab = toggle(grab, 'hidden')
  const net = element(hud, 'net'), netText = text(net), showNet = toggle(net, 'hidden')
  const trouble = element(hud, 'trouble hidden'), troubleText = text(trouble), showTrouble = toggle(trouble, 'hidden')
  const table = createTable(hud, options)
  const spot: Spot = { x: 0, y: 0, far: 0, out: false, side: 0 }
  let preferences = options.preferences, hands: Mouse = 'free', goal = '', overSince = Infinity, closed = false, readoutAt = 0
  /** Whether the keys that stand there are those for going along, seconds that they still do, and whether somebody has read those for a runner. */
  let along: boolean | undefined, left: number = stay.keys, learned = false, speed = 0, speedUntil = 0

  function missingSound(mode: 'partial' | 'silent') {
    element(grab, '', 'small').textContent = mode === 'silent' ? 'This browser plays no sound' : 'Some sounds are unavailable'
  }
  if (!options.sound) missingSound('silent')

  /** What the keys do right now, as the player has set them. One without a use stays out. */
  function teach() {
    const key = (action: string) => keyName(preferences, action), fly = ['forward', 'left', 'back', 'right'].map(key).filter(Boolean).join(' ')
    const all = slots.slice(0, 8).map((_, i) => i + 1), free = all.filter(n => spare(preferences, 'Digit' + n))
    const numbers = free.length > 1 && free.length === all.length ? `1 to ${free.length}` : free.join(' ')
    const rows = along
      ? [...slots.length > 1 ? [[key('fire'), 'Next runner'], [key('alt'), 'Previous']] : [], [key('jump'), 'Eyes or behind'], [fly, 'Fly on from here']]
      : [[fly, 'Fly'], [key('jump'), 'Up'], [key('slide'), 'Down'], [key('previousTool'), 'Faster'], [key('nextTool'), 'Slower'], [key('fire'), 'Go along with a runner'], [numbers, 'Pick one'], [spare(preferences, 'KeyH') ? 'H' : '', 'Hide all of this']]
    keys.replaceChildren(...rows.filter(([key]) => key).map(([key, does]) => {
      const row = document.createElement('span'), cap = document.createElement('kbd')
      cap.textContent = key
      row.append(cap, does)
      return row
    }))
  }

  function mouse(now: Mouse) {
    hands = now
    grabText(now === 'refused' ? 'The browser kept the mouse' : 'Click to fly')
    grabMore(now === 'refused' ? 'Click to try again, or press Enter to fly with a free mouse' : '')
  }
  mouse(hands)

  /** Over everybody but the one whom the picture goes along with. A tag gets smaller and loses its name with the distance, so many of them do not cover a fight. */
  function tag(frame: Frame, view: View, watching: number) {
    const half = innerHeight / 2, wide = innerWidth / 2 / half
    for (const r of frame.runners as Runner[]) {
      const { node, box, name, left, hide, hurt, full } = tags[r.slot], shown = tags[r.slot]
      const { x, y, far: away, out } = project({ x: r.x, y: r.y + r.eye + 0.2, z: r.z }, view, wide, 1, spot)
      const off = !r.alive || out || r.slot === watching
      hide(off)
      if (off) continue
      const long = away / view.zoom, place = `translate(${Math.round(x * half)}px,${Math.round(-y * half)}px)`
      if (place !== shown.place) node.style.transform = shown.place = place
      const size = Math.max(least, Math.min(1, near / long)).toFixed(2)
      if (box.dataset.size !== size) { box.dataset.size = size; box.style.transform = `translateX(-50%) scale(${size})` }
      name(long > far ? String(r.slot + 1) : full)
      left.hide(long > far)
      hurt(r.shield <= 0)
      fill(left, r)
      // Behind a wall it is fainter, so one knows who is in the open.
      const light = frame.space.sees(view.x, view.y, view.z, r.x, r.y + r.eye * 0.72, r.z) ? '1' : '.55'
      if (node.style.opacity !== light) node.style.opacity = light
    }
  }

  function update(frame: Frame, view: View, flight: Flight, scores: boolean, readout: { fps: number; backend: string; picture: boolean }, hidden: boolean) {
    const { time, dt, phase } = frame, active = hands === 'held' || hands === 'open', r = frame.runners[flight.watching] as Runner | undefined
    clean(hidden)
    score.update(frame)
    tag(frame, view, flight.watching)
    if (phase === 'over' && !closed) { overSince = Math.min(overSince, time); closed = scores || time >= overSince + 1 }
    const open = scores || closed, wait = (frame.liveFrom - frame.tick) / TICK
    reading(open); results(closed)
    table.update(frame, open, wait > 0 ? `Starts in ${Math.ceil(wait)}` : '')
    layer.style.visibility = open ? 'hidden' : ''

    showWith(!r || open)
    if (r) {
      const tool = toolLabels[r.tool], ammo = 'ammo' in tools[tool.toLowerCase() as 'arc'] ? ' ' + r.ammo[r.tool] : ''
      whoText(tags[r.slot].full); who.style.color = readable(colors[r.slot])
      holds(r.alive ? tool + ammo : 'Down')
      fill(has, r)
    }

    showCount(!(phase === 'countdown' || phase === 'live' && wait > -0.8))
    count(wait > 0 ? Math.ceil(wait) : 'Go'); started(wait <= 0 || !goal)
    // The keys wait for the mouse, because before that none of them works.
    if (r && !learned) { learned = true; left = stay.keys }
    if (along !== (along = !!r)) teach()
    if (active && !open) left -= dt
    showKeys(!active || open || left <= 0 || phase === 'over')
    if (flight.speed !== speed) { if (speed) speedUntil = time + stay.speed; speed = flight.speed }
    speedText(`${speed < 10 ? speed.toFixed(1) : Math.round(speed)} m/s`); showSpeed(time >= speedUntil || !!r || open)
    showGrab(active || open)

    showNet(!preferences.frameRate)
    if (preferences.frameRate && time - readoutAt > 0.4) { readoutAt = time; netText(`${Math.round(readout.fps)} fps   ${readout.backend}`) }
    troubleText(readout.picture ? 'Connection problem' : 'The graphics stopped. Starting them again.')
    showTrouble(readout.picture && (phase === 'over' || frame.net.silentMs < 800))
  }

  function write() {
    // A viewer has no key for the Ram that would do anything.
    for (const node of [note, table.goal]) node.textContent = goal.replace('{ram}', 'the Ram')
  }
  return {
    panel, update, mouse, missingSound,
    event(e: Parameters<typeof fell>[0], frame: Frame) { fell(e, frame) },
    signs(places: readonly Sign[] | undefined, view: View, frame: Frame, scores: boolean) {
      drawSigns(goal !== '' && frame.tick < frame.liveFrom ? undefined : places, view, frame.time, !scores && frame.phase !== 'over')
    },
    set goal(value: string) { if (value !== goal) { goal = value; write() } },
    set earns(value: string) { table.earns = value },
    set teamScoreLabel(value: string) { table.teamScoreLabel = value },
    configure(next: Preferences) { preferences = next; teach() },
    dispose() { ended.abort(); root.replaceChildren() },
  }
}
export type Watch = ReturnType<typeof createWatch>
