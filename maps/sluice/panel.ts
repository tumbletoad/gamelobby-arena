import type { Sign, ViewFrame, ViewKit } from '../../src/map/view.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { high, redLine, water } from './plan.ts'
import { drier, full, spare, warnings, worth } from './sim.ts'
import { createGuide, overRaft } from './ways.ts'

// Says how the lock stands: two tanks with the red line, and a pipe between them for every pump. The own side is
// on the left, like the score above it. Each pipe carries the name of its pump, as the sign over the pump does, and
// a small head shows which way it pushes. Pumps of both sides undo each other, so the one long arrow below shows where
// the water really goes, or a word says that it stands still.

const colors = ['#ff8a6f', '#6fb8ff'], closed = '#c9d0d0'
const names = ['Middle', 'North', 'South'], teams = ['Ember', 'Tide']
/** As they lie for a runner who comes from the own side: the pump on the left hand first. */
const rows = [[1, 0, 2], [2, 0, 1]]
const dry = water.middle - water.swing

const style = `
.lock { display: flex; flex-direction: column; align-items: center }
.lock svg { width: 17.2em; height: 5em; overflow: visible }
.lock .tank { fill: rgba(12,16,18,.62); stroke-width: 2 }
.lock .wet { fill: #a8d9de; transform-box: fill-box; transform-origin: 50% 100% }
.lock .line { stroke: #ff4a30; stroke-width: 2.4 }
.lock .late .wet { fill: #ffd23f }
.lock .late .tank { animation: late .9s ease-in-out infinite alternate }
@keyframes late { to { stroke: #ffd23f; stroke-width: 4 } }
.lock .pipe { stroke: rgba(12,16,18,.72); stroke-width: 12 }
.lock .way { fill: currentColor }
.lock text { fill: currentColor; font-size: 13.5px; font-weight: 700; text-anchor: middle }
.lock .whose { font-size: 12.5px }
.lock .plate { fill: rgba(12,16,18,.72) }
.lock .shut .way { visibility: hidden }
.lock .back .way { transform: translateX(-124px) scaleX(-1); transform-box: fill-box; transform-origin: 50% 50% }
.lock .net path { fill: currentColor; transform-box: view-box; transform-origin: 50% 50% }
.lock .net.back path { transform: scaleX(-1) }
`

/**
 * What a runner in `slot` of the side `own` reads about an event, and which side it is about. Nothing about a side concerns both. `flows` tells that one side has more pumps, and `theirs` that the others have one.
 * A stair that floats high enough has its sign and needs no word.
 */
export function lineOf(e: { name: string; value: number; slot: number }, own: number, slot: number, drowns: number, flows = false, theirs = false): [message: string, about?: number] | null {
  const [what, which] = e.name.split('.'), pump = names[Number(which)]
  if (what === 'flood') return e.value < 75 ? null : [`${drowns === own ? 'Our' : 'Their'} chamber is ${e.value >= 90 ? 'about to flood' : 'nearly full'}${drowns === own && theirs ? '. Close their pumps' : ''}`, drowns]
  if (what === 'horn') return [`${e.value === own ? 'Their' : 'Our'} chamber is flooded`, 1 - e.value]
  if (what === 'valve') return e.slot !== slot ? null : [e.value === own ? `${pump} now fills their chamber` : `${pump} is shut. Once more opens it for us`, own]
  if (what === 'tie') return e.slot === slot || e.value === slot ? [`Both struck ${pump} at once. Nobody got it`] : null
  if (what === 'surge') return ['All pumps run faster']
  return what === 'overtime' ? ['Overtime. The ' + (flows ? 'first side to be drier wins' : 'next pump decides')] : null
}

/** The same for a viewer, who is on neither side. Whose pump is whose stands in the panel. */
export function toldOf(e: { name: string; value: number }, drowns: number, flows = false): [message: string, about?: number] | null {
  const [what, which] = e.name.split('.')
  if (what === 'flood') return e.value < 75 ? null : [`${teams[drowns]}\u2019s chamber is ${e.value >= 90 ? 'about to flood' : 'nearly full'}`, drowns]
  if (what === 'horn') return [`${teams[1 - e.value]}\u2019s chamber is flooded`, 1 - e.value]
  if (what === 'tie') return [`Both struck ${names[Number(which)]} at once. Nobody got it`]
  return what === 'valve' ? null : lineOf({ ...e, slot: -1 }, 0, 0, drowns, flows)
}

/** Seconds that a line stands beside the panel. */
const stay = 2.8
/** So many wheels turned, and somebody knows what a wheel is for. */
const learned = 3
/** What a side reads that has no pump for a while, or nothing. Only a shut wheel is all yellow. */
export function callOf(held: readonly number[], own: number): string {
  if (held.includes(own)) return ''
  return held.includes(-1) ? 'No pump works for us. Ram a yellow wheel' : 'All pumps work for them. Ram one to close it'
}

/** Seconds before the end of the time from which the side that wins on time is named. */
const closing = 30
/** What decides at the end of the time: how many `floods` the own side is ahead, then the own chamber at this height. */
export function verdict(height: number, own: number, overtime: boolean, floods = 0, viewer = false): [message: string, about?: number] {
  const lead = floods || drier(spare(height)), first = lead > 0 ? own : 1 - own
  if (viewer && lead) return [`${teams[first]} is ${floods ? 'ahead' : 'drier'}. That wins on time`, first]
  if (floods) return floods > 0 ? ['We are ahead. That wins on time', own] : ['They are ahead. That wins on time', 1 - own]
  const ahead = drier(spare(height))
  if (ahead) return ahead > 0 ? ['We are drier. That wins on time', own] : ['They are drier. That wins on time', 1 - own]
  return [overtime ? 'The first side to be drier wins, or it is a draw' : 'The water is equal. That means overtime']
}

/** The arrow of the net flow. The more pumps a side is ahead, the thicker. */
const stream = (ahead: number) => { const half = [0, 2, 3.4, 4.8][ahead]; return `M54 ${61.5 - half}H168V55L184 61.5L168 68V${61.5 + half}H54Z` }

/** An arrow up, for a way instead of a place. */
const rise = 'M12 2.5l9 9.5h-5.5v9.5h-7v-9.5h-5.5z'

export function createPanel({ panel, newsLine, slot, team, level, viewer = false }: Pick<ViewKit, 'panel' | 'newsLine' | 'slot' | 'team' | 'level' | 'viewer'>) {
  const own = Math.max(0, team), sides = [own, 1 - own], order = rows[own]
  const tank = (x: number, side: number) => `<g><rect class="tank" x="${x}" y="1" width="42" height="52" stroke="${colors[side]}"/><rect class="wet" x="${x + 1.5}" y="8" width="39" height="43.5"/><path class="line" d="M${x - 3} 8h48"/><rect class="plate" x="${x - 1}" y="54" width="44" height="15"/><text class="whose" x="${x + 21}" y="65.5" style="color:${colors[side]}">${viewer ? teams[side] : side === own ? 'Ours' : 'Theirs'}</text></g>`
  const pipe = (i: number, row: number) => { const y = 9 + row * 18; return `<g><path class="pipe" d="M46 ${y}h144"/><path class="way" d="M176 ${y - 4.8}l8 4.8l-8 4.8z"/><text x="118" y="${y + 4.8}">${names[i]}</text></g>` }
  panel.innerHTML = `<style>${style}</style><div class="lock"><svg viewBox="0 0 236 69">${order.map(pipe).join('')}${tank(2, sides[0])}${tank(192, sides[1])}<g class="net"><rect class="plate" x="46" y="54" width="144" height="15"/><path d=""/><text x="118" y="65.8"></text></g></svg></div>`
  const groups = [...panel.querySelectorAll('g')], tanks = groups.slice(3, 5), net = groups[5], arrow = net.querySelector('path')!, calm = net.querySelector('text')!, wet = [...panel.querySelectorAll<SVGElement>('.wet')], say = newsLine()
  const pools = sides.map(side => level.water.findIndex(w => w.id === ['ember', 'tide'][side] + '/chamber'))
  const drawn = [-1, -1], holders = [-2, -2, -2]
  // Clear of the lamps on the pumps.
  const signs: Sign[] = names.map((text, i) => {
    const [x, y, z] = level.marks['pump/' + i].at
    return { x, y: y + (y >= high ? 4.4 : 2.5), z, ground: y, color: closed, full: false, text }
  })
  // The water that drowns a side also lifts its stair to the balcony. Whoever is losing gets shown the way.
  const side = ['ember', 'tide'][own], rafts = ['ember', 'tide'].map(name => level.movers.findIndex(m => m.id === name + '/stair')), [stairX, , stairZ] = level.marks[side + '/stair'].at
  const climb: Sign = { x: stairX - Math.sign(stairX) * 5.75, y: 0, z: stairZ, color: colors[own], full: true, text: 'Up', icon: rise, hidden: true }
  // Whoever has not been at a high pump yet does not know which stair goes there. A hollow sign stands over the nearest one.
  const guide = createGuide(level), hint: Sign = { x: 0, y: 0, z: 0, color: colors[own], full: false, text: 'Up', icon: rise, hidden: true }
  /** Equal water fills half of the drawing. Half way from there to the red line a normal jump reaches the balcony. */
  const reaches = (of: number) => drawn[sides.indexOf(of)] >= 0.72
  const key = (i: number) => `pump${i}`
  const heldOf = (state: ViewFrame['state']) => names.map((_, i) => state[key(i)])
  /** What is to say about all pumps at once, since when, in seconds of the match, when something was last said, and how many wheels the own Ram has turned. Whoever has turned `learned` of them needs no call. */
  const callNow = ({ state, phase }: ViewFrame) => viewer || phase !== 'live' || state.over ? '' : callOf(heldOf(state), own)
  let call = '', called = 0, told = -Infinity, turned = 0
  /** Until when somebody reads the line on the own side, and whether the word about faster pumps waits for that. Only what the own Ram did and the water itself may cut in. */
  let read = -Infinity, faster = false
  const tell = (time: number, line: string, about = -1) => { if (about !== 1 - own) read = time + stay; return say(line, about) }
  /** What stands beside the panel until it is no longer true, and how to take it back. */
  const claims = new Set<{ holds(frame: ViewFrame): boolean; back(): void }>()
  /** Whether a word is still true. One that got lost on the way is sent again, so it can come when things have gone on. `drowns` is the side whose chamber it is about. */
  function holds(e: { name: string; value: number }, drowns: number, { state, phase, machine }: ViewFrame) {
    const [what, which] = e.name.split('.')
    // The horn is the result, and stands for longer than any word can be late.
    if (what === 'horn') return true
    // After a flood no pump can be opened, and the water runs back by itself.
    if (state.over || phase === 'over') return false
    // A tie leaves the pump shut. Its value is a runner.
    if (which) return state[key(Number(which))] === (what === 'tie' ? -1 : e.value)
    if (what !== 'flood') return true
    // The water has not fallen since, nor come to the next warning. The picture may be a step behind the word.
    const part = -spare(machine.water[pools[sides.indexOf(drowns)]]) / full
    return part > e.value / 100 - 0.005 && !warnings.some(next => next * 100 > e.value && part >= next)
  }
  /** What the last seconds said about the water, and when. */
  let last = '', named = -Infinity
  /** How many pumps the own side is ahead, and the word for water that stands still. */
  let lead = NaN, word = ''
  function drawFlow(next: number, still: string) {
    if (next === lead && still === word) return
    lead = next
    calm.textContent = word = still
    arrow.setAttribute('d', next ? stream(Math.abs(next)) : '')
    net.setAttribute('class', next < 0 ? 'net back' : 'net')
    net.style.color = next ? colors[next > 0 ? own : 1 - own] : ''
  }

  return {
    goal: viewer ? 'Both sides pump the water at each other. A chamber filled to the red line is a point for the other side' : 'Open pumps with {ram} and flood their chamber to the red line',
    earns: `Turn a pump +${worth.wheel} · Take down a rival +${worth.kill}`,
    teamScoreLabel: 'Floods',
    // Where two lie in one direction, the first keeps its words. A pump also has its letter.
    signs: [hint, ...signs, climb],
    prompt(target: number, { state }: ViewFrame) {
      const holder = state[key(target)]
      // After a flood a Ram does nothing until all pumps are shut again.
      return holder === own || state.over ? null : holder === -1 ? 'Open the pump' : 'Close their pump'
    },
    update(frame: ViewFrame) {
      const { state, machine, phase, time, tick, teamPoints, self } = frame
      for (const claim of claims) if (!claim.holds(frame)) { claim.back(); claims.delete(claim) }
      sides.forEach((_, i) => {
        const part = Math.min(1, Math.max(0.02, (machine.water[pools[i]] - dry) / (redLine - dry)))
        if (Math.abs(part - drawn[i]) < 0.003) return
        wet[i].style.transform = `scaleY(${(drawn[i] = part).toFixed(3)})`
        tanks[i].classList.toggle('late', part >= 0.8)
      })
      climb.y = overRaft(machine.poses[rafts[own]].y)
      const next = team < 0 || phase === 'over' ? null : guide.next(self, reaches)
      climb.hidden = viewer || !reaches(own) || next?.pump === -1
      // One way up is enough.
      hint.hidden = !next || !climb.hidden
      if (next) {
        const { way, pump } = next
        Object.assign(hint, way.sign, { text: pump < 0 ? 'Way out' : `Up to ${names[pump]}` })
        if (way.name === 'raft') hint.y = overRaft(machine.poses[rafts[way.side]].y)
      }
      const held = heldOf(state), count = (side: number) => held.filter(holder => holder === side).length
      const now = callNow(frame)
      if (now !== call) { call = now; called = time }
      else if (call && turned < learned && time - called > 6 && time - told > 20 && time > read) {
        told = time
        claims.add({ holds: frame => callNow(frame) === now, back: tell(time, call, own) })
      }
      if (faster && time > read) { faster = false; if (phase === 'live' && !state.over) tell(time, 'All pumps run faster') }
      const more = state.over ? 0 : count(own) - count(1 - own)
      drawFlow(more, more || state.over ? '' : count(-1) < 3 ? 'Flow tied' : 'No flow')
      const left = state.ends - tick
      if (phase === 'live' && state.ends && !state.over && left > 0 && left < closing * TICK) {
        const [line, about] = verdict(machine.water[pools[0]], own, state.overtime === 1, teamPoints[own] - teamPoints[1 - own], viewer)
        if (line !== last && time - named > 3) { last = line; named = time; tell(time, line, about) }
      }
      for (let i = 0; i < 3; i++) {
        const holder = held[i]
        if (holder === holders[i]) continue
        const group = groups[order.indexOf(i)], first = holders[i] === -2
        holders[i] = holder
        group.setAttribute('class', holder === -1 ? 'shut' : holder === own ? 'open' : 'open back')
        group.style.color = signs[i].color = holder === -1 ? closed : colors[holder]
        signs[i].full = holder !== -1
        signs[i].theirs = holder === 1 - own
        if (!first) group.animate({ color: ['#fff', getComputedStyle(group).color] }, { duration: 500, easing: 'ease-out' })
      }
    },
    event(e: GameEvent, frame: ViewFrame) {
      if (e.type !== 'map') return
      const drowns = ['ember', 'tide'].findIndex(side => Math.sign(level.marks[side + '/chamber'].at[0]) === Math.sign(e.x))
      if (e.name.startsWith('valve') && e.slot === slot) turned++
      if (!holds(e, drowns, frame)) return
      if (e.name === 'surge' && frame.time <= read) { faster = true; return }
      // A word that asks to close their pumps goes with the last of them.
      const theirs = !viewer && e.name === 'flood' && drowns === own && heldOf(frame.state).includes(1 - own), line = viewer ? toldOf(e, drowns, lead !== 0) : lineOf(e, own, slot, drowns, lead !== 0, theirs)
      if (line) claims.add({ holds: now => holds(e, drowns, now) && (!theirs || heldOf(now.state).includes(1 - own)), back: tell(frame.time, ...line) })
    },
  }
}
