import { cutOff, type Frame, type Slot } from '../net/client.ts'
import { ANGLE } from '../sim/math.ts'
import { TICK, tools, vitals } from '../sim/tuning.ts'
import { canFire } from '../sim/hands.ts'
import { ramReady } from '../sim/runner.ts'
import { Tool, toolNames, type GameEvent } from '../sim/types.ts'
import { byAge, newer, rank, type Rank } from '../sim/volley.ts'
import type { ItemKind } from '../map/contract.ts'
import type { Sign } from '../map/view.ts'
import type { View } from '../render/engine.ts'
import type { Input, Mouse } from '../client/input.ts'
import type { Preferences } from '../client/preferences.ts'
import { boxes, createAside } from './aside.ts'
import { crosshair } from './crosshair.ts'
import { createDamage, type Drawn } from './damage.ts'
import { causes, createFeed, word } from './feed.ts'
import { createFriends } from './friends.ts'
import { createLessons, lessons, stay } from './lessons.ts'
import { createScore } from './score.ts'
import { createSigns } from './signs.ts'
import { createTable } from './table.ts'
import { style } from './style.ts'

export const toolLabels = ['Riveter', 'Breaker', 'Arc', 'Piledriver', 'Plumbline'] as const
/** Words for what one picks up. A tool shows itself in the hands and in the rack, and health in its gauge. No number, because whoever is almost full gets less, and the edge of the screen says what one has. */
const labels: Partial<Record<ItemKind, string>> = { plate: 'Shield plate', charges: 'Charges' }

/** Seconds between the end and the results, so that the last blow stays in sight. */
const sight = 1

/** How many kills in a row. What was special about one of them has a sound and no word. */
const runs = ['', '', 'Double', 'Triple', 'Four in a row', 'Five in a row', 'Six in a row', 'Seven in a row']

/** Colours of runners as text: lighter, so names stay readable on dark. */
export const readable = (color: string) => `color-mix(in oklab, ${color} 72%, white)`

export function element(parent: Element, name: string, tag = 'div'): HTMLElement {
  const node = document.createElement(tag)
  if (name) node.className = name
  parent.append(node)
  return node
}

/** Writes to the page only when a value changed. */
export function text(node: HTMLElement) {
  let shown = ''
  return (value: string | number) => { const next = String(value); if (next !== shown) node.textContent = shown = next }
}
export function toggle(node: Element, name: string) {
  let on: boolean | null = null
  return (value: boolean) => { if (value !== on) node.classList.toggle(name, on = value) }
}
export function scale(node: HTMLElement) {
  let shown = -1
  return (value: number) => { if (Math.abs(value - shown) > 0.002) node.style.transform = `scaleX(${shown = Math.max(0, Math.min(1, value))})` }
}

/** The key of an action, as printed on a keyboard. */
export function keyName({ actions }: Preferences, action: string): string {
  const code = [...actions].find(([, a]) => a === action)?.[0] ?? ''
  if (code.startsWith('Mouse')) return ['Left click', 'Middle click', 'Right click'][Number(code[5])] ?? 'Mouse ' + (Number(code[5]) + 1)
  return code.replace(/^(Key|Digit|Arrow)/, '').replace(/([a-z])([A-Z])/g, '$1 $2')
}

export interface HudOptions {
  slots: readonly Slot[]
  self: number
  colors: readonly string[]
  teamNames: readonly string[]
  preferences: Preferences
  /** False where the browser cannot play any. */
  sound: boolean
}

export interface Readout { fps: number; backend: string; mouse?: Input['travel']; /** False while the graphics card is gone for a moment. */ picture: boolean }

export function createHud(root: HTMLElement, options: HudOptions) {
  const { slots, self, colors } = options
  element(root, '', 'style').textContent = style
  const rim = element(root, 'rim'), hud = element(root, 'hud')
  const aim = crosshair(hud)
  aim.configure(options.preferences)
  const hurt = element(hud, 'hurt')

  const vitalsBox = element(hud, 'vitals')
  /** The upper one goes first. Shape, colour, sign and word all tell them apart. */
  function gauge(name: string, sign: string) {
    const box = element(vitalsBox, 'gauge ' + name)
    box.innerHTML = `<svg viewBox="0 0 24 24">${sign}</svg>`
    const number = text(element(box, '', 'b')), word = text(element(box, '', 'span'))
    const bar = element(box, 'bar')
    const late = scale(element(bar, 'late', 'i')), now = scale(element(bar, '', 'i'))
    return { box, bar, number, word, late, now, danger: toggle(box, 'danger'), filling: toggle(box, 'filling'), down: toggle(box, 'down') }
  }
  const shield = gauge('shield', '<path d="M12 2.2 20.5 5v6.6c0 5-3.4 8.400-8.500 10.200-5.100-1.800-8.500-5.200-8.500-10.200V5z"/><path class="crack" d="M12.400 3 9 9.500 13 12.100 9.700 20.900h1.900L15.300 11.500 11.500 9 14.500 3z"/>')
  const health = gauge('health', '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>')
  const extra = scale(element(shield.bar, 'extra', 'i'))
  /** What flies off the gauge when the own shield breaks: its five parts, full once more. */
  const shards = [-1.3, 0.9, -1.7, 1.2, -1].map((rise, i) => { const node = element(shield.bar, 'shard'); node.style.left = `${i * 20}%`; return { node, rise, aside: (i - 2) * 0.7 } })

  const carry = element(hud, 'carry')
  const toolName = text(element(carry, 'name'))
  const ammoLine = element(carry, 'ammo')
  const ammo = text(element(ammoLine, '', 'span'))
  const chargeBox = element(carry, 'charges')
  const chargeKey = text(element(chargeBox, '', 'kbd'))
  const chargePips = Array.from({ length: tools.charge.most }, () => toggle(element(chargeBox, '', 'i'), 'on'))
  const rack = element(carry, 'rack')
  const rackSlots = toolNames.map((_, i) => {
    const node = element(rack, '', 'span')
    node.textContent = String(i + 1)
    return { on: toggle(node, 'on'), none: toggle(node, 'none') }
  })

  /** What the page calls ends with the display. */
  const ended = new AbortController()
  /** A friend gives no number, whatever the blow. */
  const damage = createDamage(hud, slot => slot !== self && (slots[self].team < 0 || slots[slot]?.team !== slots[self].team), ended.signal)
  damage.configure(options.preferences)
  const score = createScore(hud, options), panel = element(hud, 'panel'), friends = createFriends(), aside = createAside(), giveWay = toggle(hud, 'aside'), covers = boxes(score.box, panel, ended.signal)
  /** The most friends anybody has here. Three with four on each side. */
  const most = Math.max(0, ...options.teamNames.map((_, team) => slots.filter(s => s.team === team).length - 1))
  const { box: feed, fell } = createFeed(hud, options), drawSigns = createSigns(hud, panel, [vitalsBox, carry], most, feed, ended.signal)
  const notice = element(hud, 'notice'), taken = element(hud, 'taken')
  const countBox = element(hud, 'count hidden')
  const count = text(element(countBox, '', 'span')), countNote = element(countBox, '', 'small')
  const showCount = toggle(countBox, 'hidden'), started = toggle(countNote, 'gone'), reading = toggle(hud, 'reading'), results = toggle(hud, 'results')
  const promptBox = element(hud, 'prompt hidden'), promptCap = element(promptBox, '', 'kbd'), promptWait = element(promptCap, '', 'i'), promptKey = text(element(promptCap, '', 'b')), promptText = text(element(promptBox, '', 'span'))
  const showPrompt = toggle(promptBox, 'hidden')
  const grab = element(hud, 'grab'), grabText = text(element(grab, '', 'b')), grabMore = text(element(grab, '', 'span'))
  function missingSound(mode: 'partial' | 'silent') {
    element(grab, '', 'small').textContent = mode === 'silent' ? 'This browser plays no sound' : 'Some sounds are unavailable'
  }
  if (!options.sound) missingSound('silent')
  const showGrab = toggle(grab, 'hidden')
  const death = element(hud, 'death hidden')
  const deathWho = element(death, '', 'span'), deathName = element(death, '', 'b'), deathHow = element(death, '', 'span'), deathNote = text(deathHow)
  const respawn = scale(element(element(death, 'line'), '', 'i'))
  const showDeath = toggle(death, 'hidden')
  const net = element(hud, 'net'), netText = text(net), showNet = toggle(net, 'hidden')
  const trouble = element(hud, 'trouble hidden')
  const troubleText = text(trouble)
  const showTrouble = toggle(trouble, 'hidden')
  const table = createTable(hud, options)

  let preferences = options.preferences
  const killer: Sign = { x: 0, y: 0, z: 0, color: '#fff', full: true, text: '', above: true }
  let killerSlot = -1, told = false
  /** Height of the floor on which the own feet stood last. */
  let feet = 0
  let respawnTotal: number = vitals.respawn, goal = ''
  let readoutAt = 0
  let lossSince = 0, cutUntil = 0, wetUntil = 0
  let waitingSince = -1, catchingSince = -1, warned = false
  /** When this page saw the end, and whether the results have come since. */
  let overSince = Infinity, closed = false
  const name = (slot: number) => slots[slot]?.name ?? ''
  const fade = [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }]
  const teacher = createLessons(self)
  let clock = 0, saidUntil = 0, taught = -1, lesson: Animation | undefined
  /** The last fade of the edge. */
  let fading: Animation | undefined

  /** `praise` stands below it, and larger. */
  function say(message: string, ms = 1500, praise = '') {
    saidUntil = clock + ms / 1000
    notice.textContent = message
    if (praise) {
      const word = element(notice, '', 'b')
      word.textContent = praise
      word.animate([{ transform: 'scale(1.35)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 140, easing: 'cubic-bezier(.2,.8,.3,1)' })
    }
    notice.animate(fade, { duration: ms, fill: 'forwards' })
  }
  /** One line on the second fire of a tool, with its key, where the notices stand. They go first. */
  function teach(tool: number) {
    if (tool === taught) return
    taught = tool
    lesson?.cancel()
    if (tool < 0) return
    notice.textContent = ''
    element(notice, '', 'kbd').textContent = keyName(preferences, 'alt')
    notice.append(lessons[tool])
    lesson = notice.animate([{ opacity: 0 }, { opacity: 1, offset: 0.05 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }], stay * 1000)
  }

  /** The gauge comes apart. `light` is how much of it one sees. */
  function shatter(light = 1) {
    for (const { node, rise, aside } of shards) node.animate([{ opacity: light, transform: 'none' }, { opacity: light, offset: 0.25 },
      { opacity: 0, transform: preferences.motion ? `translate(${aside}em, ${rise}em) rotate(${aside * rise * 30}deg)` : 'none' }], { duration: 560, easing: 'cubic-bezier(.1,.7,.4,1)' })
  }
  // The browser builds shaders at the first look of its kind, and a picture waits for them. So a shield breaks once as the first picture comes, for both sides of it and too faint to see.
  let tried = false
  function rehearse() {
    tried = true
    const faint = 0.01
    shatter(faint); aim.broke(faint); aim.hit(0, false, true, faint)
    rim.classList.add('broke'); rim.animate([{ opacity: faint }, { opacity: 0 }], 520)
  }

  type Blow = Extract<GameEvent, { type: 'hit' | 'death' }>
  /**
   * One look and the news that it may show. Word comes late and in any order, so each piece is kept for a while and the look follows from all of them: the newest one by `rank` that
   * happened in this life and that nothing in `above` covers. Whatever comes in which order, the same news end in the same look.
   */
  function look(show: (e: Blow, frame: Frame) => void, drop: () => void, above: (() => Rank | undefined)[] = []) {
    /** From old to new. */
    const all: { e: Blow; rank: Rank }[] = []
    let shown: typeof all[number] | undefined
    const newest = () => all.findLast(one => one.rank.tick > born)
    return {
      rank: () => newest()?.rank,
      tell(e: Blow) { all.push({ e, rank: rank(e) }); all.sort((a, b) => byAge(a.rank, b.rank)); if (all.length > 32) all.shift() },
      settle(frame: Frame) {
        const best = newest(), now = best && above.every(other => { const over = other(); return !over || newer(best.rank, over) }) ? best : undefined
        if (now === shown) return
        shown = now
        if (now) show(now.e, frame); else drop()
      },
    }
  }
  // At the crosshair a break covers older hits, and a kill covers older breaks as well. What is newer stands beside them.
  const kills = look(() => aim.kill(), () => aim.drop('kill'))
  const breaks = look(() => aim.broke(), () => aim.drop('broke'), [kills.rank])
  const strikes = look(e => { if (e.type === 'hit') aim.hit(e.amount, e.head, e.shield) }, () => aim.drop('hit'), [kills.rank, breaks.rank])
  const edge = look(redden, () => fading?.cancel())
  const settle = (frame: Frame) => { for (const one of [kills, breaks, strikes, edge]) one.settle(frame) }
  /** The newest pickup and the newest row of kills that were named. */
  const latest: { pickup?: Rank; praise?: Rank } = {}
  function news(what: keyof typeof latest, one: Rank) {
    if (!newer(one, latest[what])) return false
    latest[what] = one
    return true
  }
  /** The step in which the own life began. Nothing of the one before shows in it. */
  let born = -1
  /** The edge of the picture says what the last hit took. */
  function redden(e: Blow) {
    if (e.type !== 'hit') return
    const wet = e.cause === 'water'
    rim.classList.toggle('held', e.shield); rim.classList.toggle('broke', e.broke && !wet); rim.classList.toggle('wet', wet)
    const opacity = wet ? 0.7 : e.broke ? preferences.motion ? 1 : 0.6 : Math.min(0.9, 0.2 + e.amount / 110)
    // The edge has the colour of the last hit. So the rest of a longer fade must not come back in it.
    fading?.cancel()
    // For a calm picture the edge of the shield keeps one tone from hit to hit instead of beating with them.
    fading = e.shield && !wet && !preferences.motion ? rim.animate([{ opacity }, { opacity, offset: 0.6 }, { opacity: 0 }], 480)
      : rim.animate([{ opacity }, { opacity: 0 }], { duration: wet ? 900 : e.broke ? 520 : 320, easing: 'ease-out' })
    if (!e.shield && !e.broke && preferences.motion) health.box.animate([{ transform: 'translateX(.5em)' }, { transform: 'translateX(-.3em)' }, { transform: 'none' }], 160)
  }
  /** What still moves from the last life stops in the first picture of this one, before anything new. This goes by the body, because the word of a new life can come later or get lost. */
  let begun = -1
  function meet({ spawn, time }: Frame) {
    if (!spawn || time === begun) return
    begun = time
    fading?.cancel(); hurt.replaceChildren(); wounds.length = wetUntil = 0
    for (const node of [shield.box.firstElementChild!, ...shards.map(one => one.node)]) for (const a of node.getAnimations()) a.cancel()
  }
  function event(e: GameEvent, frame: Frame) {
    meet(frame)
    teacher.event(e, frame)
    switch (e.type) {
      case 'hit':
        if (e.attacker === self && e.slot !== self) damage.hit(e)
        if (e.slot === self) {
          if (e.attacker >= 0 && e.attacker !== self && e.tick > born) point(e, frame)
          if (e.cause === 'water') wetUntil = frame.time + 0.8
          edge.tell(e)
        } else if (e.attacker === self) (e.broke ? breaks : strikes).tell(e)
        settle(frame)
        break
      case 'shield-break':
        if (e.slot !== self || e.tick <= born) break
        shield.box.firstElementChild!.animate([{ color: '#fff', transform: preferences.motion ? 'scale(1.35)' : 'none' }, { transform: 'none' }], { duration: 420, easing: 'ease-out' })
        shatter()
        break
      case 'death': {
        if (!fell(e, frame)) break
        damage.fell(e.slot, e.tick, e.attacker === self)
        if (e.attacker === self && e.slot !== self && e.run) {
          kills.tell(e); settle(frame)
          // Of two kills in one step the later one in the row is praised.
          if (runs[e.run] && news('praise', { tick: e.tick, at: e.tick, kind: e.run, amount: 0 })) say('', 2200, runs[e.run])
        }
        if (e.slot === self) {
          respawnTotal = Math.max(1, frame.self.respawnLeft); told = true
          const by = e.attacker >= 0 && e.attacker !== self
          deathWho.textContent = by ? 'Taken out by' : ''
          deathName.textContent = by ? name(e.attacker) : e.cause === 'fall' ? 'You fell' : e.cause === 'machine' ? 'Caught by the machine' : e.cause === 'water' ? 'You drowned' : 'Your own ' + causes[e.cause]
          killerSlot = by ? e.attacker : -1
          if (by) { killer.text = name(e.attacker); killer.color = readable(colors[e.attacker]) }
          deathName.style.color = by ? readable(colors[e.attacker]) : ''
          deathNote(by ? word(e) : '')
        }
        break
      }
      case 'pickup':
        if (e.slot !== self || !(e.kind in labels) || !news('pickup', { tick: e.tick, at: e.tick, kind: e.item, amount: 0 })) break
        taken.textContent = labels[e.kind]!
        taken.animate([{ opacity: 0, transform: 'translate(-50%, .5em)' }, { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.1 }, { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.7 }, { opacity: 0, transform: 'translate(-50%, 0)' }], { duration: 1300 })
        break
      case 'dry':
        if (e.slot !== self) break
        if (e.tool === Tool.arc && frame.self.ammo[Tool.arc] > 0) { aim.miss(); break }
        ammoLine.classList.remove('dry'); void ammoLine.offsetWidth; ammoLine.classList.add('dry')
        break
      case 'spawn':
        // No hit of the last life shows in this one.
        if (e.slot !== self || e.tick <= born) break
        born = e.tick
        damage.begin(born); settle(frame)
    }
  }

  /** Shows where a hit came from, turning with the view until it fades. */
  const wounds: { node: SVGElement; x: number; z: number; until: number; last: Rank }[] = []
  /** Of plain filled shapes, as everything here. For a mask, a blur or a filter the browser builds a shader when it first shows, and the game stands still for that long. */
  function arrow() {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    node.setAttribute('viewBox', '-50 -50 100 100')
    node.innerHTML = '<path d="M-13.60 -44.47L-7.57 -47.80A48.4 48.4 0 0 1 7.57 -47.80L13.60 -44.47L6.98 -44.05A44.6 44.6 0 0 0 -6.98 -44.05Z"/><path d="M-7.27 -45.93L-3.29 -47.09A47.2 47.2 0 0 1 3.29 -47.09L7.27 -45.93L3.19 -45.69A45.8 45.8 0 0 0 -3.19 -45.69Z"/>'
    hurt.append(node)
    return node
  }
  function point(e: Extract<GameEvent, { type: 'hit' }>, frame: Frame) {
    const from = frame.runners.find(r => r.slot === e.attacker)
    const x = from ? from.x : e.x, z = from ? from.z : e.z
    const known = wounds.find(w => Math.abs(w.x - x) + Math.abs(w.z - z) < 3), last = { tick: e.tick, at: e.tick, kind: 0, amount: e.amount }
    if (known && !newer(last, known.last)) return
    const wound = known ?? { node: arrow(), x, z, until: 0, last }
    wound.last = last; wound.x = x; wound.z = z; wound.until = frame.time + 0.9
    if (!known) wounds.push(wound)
    wound.node.animate([{ opacity: Math.min(1, 0.55 + e.amount / 100) }, { opacity: 0 }], { duration: 900, easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'forwards' })
  }

  /** What the Ram does to the thing in front. The key fills while the Ram returns, and is bright when a press works. */
  let filled = -1
  function prompt(message: string | null, ready: number) {
    const off = message === null || hands === 'free' || hands === 'refused'
    showPrompt(off)
    if (off) return
    if (ready !== filled) promptWait.style.transform = `scaleX(${(filled = ready).toFixed(3)})`
    promptText(message)
    promptKey(keyName(preferences, 'ram'))
  }

  /** The places of the map, or, after a death, who did it. Over them the friends in sight, also of a friend whom one watches. `drawn` tells where the figures of this picture are. */
  function signs(places: readonly Sign[] | undefined, view: View, frame: Frame, scores: boolean, drawn: Drawn) {
    const by = frame.self.alive || killerSlot < 0 || watched >= 0 ? undefined : frame.runners.find(r => r.slot === killerSlot && r.alive)
    if (by) { killer.x = by.x; killer.y = by.y + by.eye + 0.18; killer.z = by.z }
    // In the air the last floor counts, so no jump changes a sign.
    if (frame.self.grounded || frame.self.water > 1) feet = frame.self.y
    const free = !scores && frame.phase !== 'over'
    giveWay(free && aside(frame, view, covers, watched))
    // What the last blow did stays in sight with it, until the results come.
    damage.update(frame, view, !scores && watched < 0, drawn)
    // First the sentence at the start, then the places it is about.
    const reads = goal !== '' && frame.tick < frame.liveFrom
    drawSigns(frame.self.alive ? reads ? undefined : places : by && [killer], view, frame.time, free, !!by, most && free ? friends(frame, view, watched) : undefined, feet, frame.self.alive ? frame : undefined)
  }

  /** Writes the sentence of the map below the countdown and in the score table, with the key of the Ram where it says `{ram}`. */
  function writeGoal() {
    const [before, after] = goal.split('{ram}'), key = keyName(preferences, 'ram')
    for (const note of [countNote, table.goal]) {
      note.textContent = before
      if (after === undefined) continue
      if (key) element(note, '', 'kbd').textContent = key
      else note.append('the Ram')
      note.append(after)
    }
  }

  let hands: Mouse = 'free', slowed = false, tip = ''
  /** Without the mouse nothing answers, so the way back is always on the screen. */
  function mouse(now: Mouse, raw = true) {
    hands = now
    // What stood there about the mouse is no longer true.
    if (tip && notice.textContent === tip) { notice.textContent = ''; saidUntil = 0 }
    tip = ''
    grabText(now === 'refused' ? 'The browser kept the mouse' : 'Click to take control')
    grabMore(now === 'refused' ? 'Click to try again, or press Enter to play with a free mouse' : '')
    if (now === 'refused') grab.animate([{ transform: 'translateX(-50%) scale(1.06)' }, { transform: 'translateX(-50%)' }], { duration: 160, easing: 'ease-out' })
    if (now === 'open') tip = 'Free mouse. Push it to an edge to keep turning, Escape lets go.'
    if (now === 'held' && !raw && !slowed) { slowed = true; tip = 'No raw mouse input here, so your system\u2019s mouse speed counts too' }
    if (tip) say(tip, 5000)
  }
  mouse(hands)

  /** Nothing of an earlier life stays. */
  function forget() {
    told = false; killerSlot = -1
    deathWho.textContent = deathName.textContent = deathName.style.color = ''; deathNote('')
  }
  /** Somebody waits and no word of a death came. It got lost, or they came back too late for a start and had no life at all. So only the wait is named. */
  function waits(left: number) {
    told = true; respawnTotal = Math.max(1, left)
    deathName.textContent = left > 2 * vitals.respawn ? 'You return next round' : 'You return in a moment'
  }

  let watched = -1
  /** Names the runner on the picture while the own one waits for the next round. */
  function watch(slot: number, more: boolean) {
    if (slot >= 0) deathNote(more ? 'You return next round. Fire to watch another' : 'You return next round')
    if (slot === watched) return
    death.classList.toggle('watch', slot >= 0)
    watched = slot
    if (slot < 0) return
    deathWho.textContent = 'Watching'
    deathName.textContent = name(slot)
    deathName.style.color = readable(colors[slot])
  }

  function update(frame: Frame, yaw: number, scores: boolean, readout: Readout) {
    const r = frame.self
    const alive = r.alive
    clock = frame.time
    meet(frame)
    if (!tried) rehearse()
    teach(teacher.update(frame, clock >= saidUntil && !scores && (hands === 'held' || hands === 'open') && keyName(preferences, 'alt') !== ''))
    if (alive && told) forget()
    else if (!alive && !told) waits(r.respawnLeft)
    health.number(Math.ceil(r.health)); health.now(r.health / vitals.health); health.late(r.health / vitals.health)
    health.danger(alive && r.health <= vitals.faint)
    const base = Math.min(1, r.shield / vitals.shield)
    shield.number(Math.ceil(r.shield)); shield.now(base); shield.late(base); extra(Math.max(0, r.shield / vitals.shield - 1))
    shield.danger(alive && r.shield <= vitals.low)
    const filling = alive && r.shieldWait === 0 && r.shield < vitals.shield
    shield.filling(filling); shield.down(r.shield === 0)
    // Names what takes it, next to the number that falls.
    const wet = alive && frame.time < wetUntil
    shield.word(wet && r.shield > 0 ? 'Cold water' : filling ? 'Shield returns' : r.shield === 0 ? 'Shield down' : 'Shield')
    health.word(wet && r.shield === 0 ? 'Cold water' : 'Health')

    toolName(toolLabels[r.tool])
    ammo(r.tool === Tool.riveter ? '∞' : r.ammo[r.tool])
    chargeKey(keyName(preferences, 'charge'))
    chargePips.forEach((pip, i) => pip(i < r.charges))
    rackSlots.forEach((slot, i) => {
      slot.none((r.owned & (1 << i)) === 0 || (i > 0 && r.ammo[i] === 0))
      slot.on(i === r.toolNext)
    })
    vitalsBox.style.opacity = carry.style.opacity = alive ? '' : watched < 0 ? '.25' : '0'
    aim.update(ramReady(r), alive && !scores && frame.phase !== 'over', frame.tick >= frame.liveFrom && canFire(r))

    for (let i = wounds.length - 1; i >= 0; i--) {
      const w = wounds[i]
      if (frame.time > w.until || !alive) { w.node.remove(); wounds.splice(i, 1); continue }
      const bearing = Math.atan2(w.x - r.x, -(w.z - r.z)) + yaw * ANGLE
      w.node.style.transform = `rotate(${bearing}rad)`
    }

    const wait = (frame.liveFrom - frame.tick) / TICK
    showCount(!(frame.phase === 'countdown' || (frame.phase === 'live' && wait > -0.8)))
    count(wait > 0 ? Math.ceil(wait) : 'Go')
    started(wait <= 0 || !goal)
    showGrab(hands === 'held' || hands === 'open' || scores || frame.phase === 'over')
    showDeath(alive || frame.phase !== 'live')
    respawn(1 - r.respawnLeft / respawnTotal)
    score.update(frame)
    if (frame.phase === 'over' && !closed) {
      overSince = Math.min(overSince, frame.time)
      // Whoever asks for the scores has the results at once, and they stay.
      closed = scores || frame.time >= overSince + sight
      if (closed && !scores && preferences.motion) table.box.animate([{ opacity: 0 }, { opacity: 1 }], 160)
    }
    const open = scores || closed, back = r.alive ? 0 : r.respawnLeft
    reading(open); results(closed)
    table.update(frame, open, wait > 0 ? `Starts in ${Math.ceil(wait)}` : back > 0 && back <= 2 * vitals.respawn ? `Back in ${Math.ceil(back / TICK)}` : '')

    showNet(!preferences.frameRate)
    if (preferences.frameRate && frame.time - readoutAt > 0.4) {
      readoutAt = frame.time
      const { mouse } = readout, hand = mouse ? `\n${Math.round(mouse.counts)} ${mouse.raw ? 'raw counts' : 'counts'}   ${mouse.degrees.toFixed(1)}°` : ''
      netText(`${Math.round(readout.fps)} fps   ${Math.round(frame.net.rttMs)} ms   ${readout.backend}${hand}`)
    }
    if (frame.net.loss < 0.15) lossSince = frame.time
    // Long enough to be read, and one sign instead of two when the line comes back in jerks.
    if (cutOff(frame.net)) cutUntil = frame.time + 0.6
    const problem = frame.time < cutUntil || frame.time - lossSince >= 0.7
    // A local pause does not imply a broken connection. Skip a short wait,
    // and leave the words long enough to read unless a real warning takes over.
    if (!readout.picture || problem || frame.phase === 'over') waitingSince = catchingSince = -1
    else if (frame.net.recovering) {
      if (waitingSince < 0) waitingSince = frame.time
      // A connection warning was already visible. Keep a sign until the first fresh input is confirmed.
      if (catchingSince < 0 && (warned || frame.time >= waitingSince + 0.15)) catchingSince = frame.time
    } else {
      waitingSince = -1
      if (frame.time >= catchingSince + 0.3) catchingSince = -1
    }
    warned = problem && readout.picture && frame.phase !== 'over'
    troubleText(!readout.picture ? 'The graphics stopped. Starting them again.' : catchingSince >= 0 ? 'Catching up' : 'Connection problem')
    showTrouble(readout.picture && (frame.phase === 'over' || !problem && catchingSince < 0))
  }

  return {
    panel, event, update, say, watch, prompt, mouse, signs, forgetDeath: forget,
    missingSound,
    /** The sentence below the countdown. */
    set goal(value: string) { if (value !== goal) { goal = value; writeGoal() } },
    /** The line under the heading of the score table. */
    set earns(value: string) { table.earns = value },
    /** What the number of a team counts, for its row in the score table. */
    set teamScoreLabel(value: string) { table.teamScoreLabel = value },
    configure(next: Preferences) { preferences = next; aim.configure(next); damage.configure(next); writeGoal() },
    dispose() { ended.abort(); root.replaceChildren() },
  }
}
export type Hud = ReturnType<typeof createHud>
