import type { Sign, ViewFrame, ViewKit } from '../../src/map/view.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { high, redLine, water } from './plan.ts'
import { createGuide, overRaft } from './ways.ts'

// Says how the lock stands: two tanks with the red line, and a pipe between them for every pump. The own side is
// on the left, like the score above it. Each pipe carries the name of its pump, as the sign over the pump does, and
// an arrow shows which way it sends the water.

const colors = ['#ff8a6f', '#6fb8ff'], closed = '#c9d0d0'
const names = ['Middle', 'North', 'South']
/** As they lie for a runner who comes from the own side: the pump on the left hand first. */
const rows = [[1, 0, 2], [2, 0, 1]]
const dry = water.middle - water.swing, stay = 2.8

const style = `
.lock { display: flex; flex-direction: column; align-items: center }
.lock svg { width: 17.2em; height: 5em; overflow: visible }
.lock .tank { fill: rgba(12,16,18,.62); stroke-width: 2 }
.lock .wet { fill: #a8d9de; transform-box: fill-box; transform-origin: 50% 100% }
.lock .line { stroke: #ff4a30; stroke-width: 2.4 }
.lock .late .wet { fill: #ff8a6f }
.lock .late .tank { animation: late .9s ease-in-out infinite alternate }
@keyframes late { to { stroke: #ff4a30; stroke-width: 4 } }
.lock .pipe { stroke: rgba(12,16,18,.72); stroke-width: 12 }
.lock .way { fill: none; stroke: currentColor; stroke-width: 3 }
.lock text { fill: currentColor; font-size: 13.5px; font-weight: 700; text-anchor: middle }
.lock .whose { font-size: 12.5px }
.lock .plate { fill: rgba(12,16,18,.72) }
.lock .shut .way { visibility: hidden }
.lock .back .way { transform: scaleX(-1); transform-box: fill-box; transform-origin: 50% 50% }
.lock p { margin: .5em 0 0; padding: .2em .7em .25em; background: var(--plate); text-shadow: none; font-size: 1.12em; white-space: nowrap; opacity: 0 }
`

/** An arrow up, for a way instead of a place. */
const rise = 'M12 2.5l9 9.5h-5.5v9.5h-7v-9.5h-5.5z'

export function createPanel({ panel, slot, team, level }: Pick<ViewKit, 'panel' | 'slot' | 'team' | 'level'>) {
  const own = Math.max(0, team), sides = [own, 1 - own], order = rows[own]
  const tank = (x: number, side: number) => `<g><rect class="tank" x="${x}" y="1" width="42" height="52" stroke="${colors[side]}"/><rect class="wet" x="${x + 1.5}" y="8" width="39" height="43.5"/><path class="line" d="M${x - 3} 8h48"/><rect class="plate" x="${x - 1}" y="54" width="44" height="15"/><text class="whose" x="${x + 21}" y="65.5" style="color:${colors[side]}">${side === own ? 'Ours' : 'Theirs'}</text></g>`
  const pipe = (i: number, row: number) => { const y = 9 + row * 18; return `<g><path class="pipe" d="M46 ${y}h144"/><path class="way" d="M54 ${y}h32m64 0h31m-8-4.800 8 4.800-8 4.800"/><text x="118" y="${y + 4.8}">${names[i]}</text></g>` }
  panel.innerHTML = `<style>${style}</style><div class="lock"><svg viewBox="0 0 236 69">${order.map(pipe).join('')}${tank(2, sides[0])}${tank(192, sides[1])}</svg><p></p></div>`
  const groups = [...panel.querySelectorAll('g')], tanks = groups.slice(3), wet = [...panel.querySelectorAll<SVGElement>('.wet')], word = panel.querySelector('p')!
  const pools = sides.map(side => level.water.findIndex(w => w.id === ['ember', 'tide'][side] + '/chamber'))
  const drawn = [-1, -1], holders = [-2, -2, -2]
  // Clear of the lamps on the pumps.
  const signs: Sign[] = names.map((text, i) => {
    const [x, y, z] = level.marks['pump/' + i].at
    return { x, y: y + (y >= high ? 4.4 : 2.5), z, color: closed, full: false, text }
  })
  // The water that drowns a side also lifts its stair to the balcony. Whoever is losing gets shown the way.
  const side = ['ember', 'tide'][own], rafts = ['ember', 'tide'].map(name => level.movers.findIndex(m => m.id === name + '/stair')), [stairX, , stairZ] = level.marks[side + '/stair'].at
  const climb: Sign = { x: stairX - Math.sign(stairX) * 5.75, y: 0, z: stairZ, color: colors[own], full: true, text: 'Up', icon: rise, hidden: true }
  // Whoever has not been at a high pump yet does not know which stair goes there. A hollow sign stands over the nearest one.
  const guide = createGuide(level), hint: Sign = { x: 0, y: 0, z: 0, color: colors[own], full: false, text: 'Up', icon: rise, hidden: true }
  /** Equal water fills half of the drawing. Half way from there to the red line a normal jump reaches the balcony. */
  const reaches = (of: number) => drawn[sides.indexOf(of)] >= 0.72
  const key = (i: number) => `pump${i}`
  let fades: Animation | undefined
  /** Since when the own side holds no pump, in seconds of the match, and when it was last told so. */
  let bare = 0, told = -Infinity

  function say(message: string, color = '') {
    word.textContent = message
    word.style.color = color
    fades?.cancel()
    fades = word.animate([{ opacity: 0 }, { opacity: 1, offset: 0.06 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], stay * 1000)
  }

  return {
    goal: 'Open pumps with {ram} and flood their chamber to the red line',
    signs: [...signs, climb, hint],
    prompt(target: number, { state }: ViewFrame) {
      const holder = state[key(target)]
      return holder === own ? null : holder === -1 ? 'Open the pump' : 'Close their pump'
    },
    update({ state, machine, phase, time, self }: ViewFrame) {
      sides.forEach((_, i) => {
        const part = Math.min(1, Math.max(0.02, (machine.water[pools[i]] - dry) / (redLine - dry)))
        if (Math.abs(part - drawn[i]) < 0.003) return
        wet[i].style.transform = `scaleY(${(drawn[i] = part).toFixed(3)})`
        tanks[i].classList.toggle('late', part >= 0.8)
      })
      climb.y = overRaft(machine.poses[rafts[own]].y)
      climb.hidden = !reaches(own)
      const next = team < 0 || phase === 'over' ? null : guide.next(self, reaches)
      // One way up is enough.
      hint.hidden = !next || !climb.hidden
      if (next) {
        const { way, pump } = next
        Object.assign(hint, way.sign, { text: `Up to ${names[pump]}` })
        if (way.name === 'raft') hint.y = overRaft(machine.poses[rafts[way.side]].y)
      }
      if (phase !== 'live' || names.some((_, i) => state[key(i)] === own)) bare = time
      else if (time - bare > 4 && time - told > 20) { told = time; say('No pump works for us. Ram a yellow wheel') }
      for (let i = 0; i < 3; i++) {
        const holder = state[key(i)]
        if (holder === holders[i]) continue
        const group = groups[order.indexOf(i)], first = holders[i] === -2
        holders[i] = holder
        group.setAttribute('class', holder === -1 ? 'shut' : holder === own ? 'open' : 'open back')
        group.style.color = signs[i].color = holder === -1 ? closed : colors[holder]
        signs[i].full = holder !== -1
        if (!first) group.animate({ color: ['#fff', getComputedStyle(group).color] }, { duration: 500, easing: 'ease-out' })
      }
    },
    event(e: GameEvent) {
      if (e.type !== 'map') return
      const ours = Math.sign(level.marks[['ember', 'tide'][own] + '/chamber'].at[0]) === Math.sign(e.x)
      if (e.name === 'flood' && e.value < 75) { if (ours) say('Our chamber is filling. The stair now reaches the balcony', colors[0]) }
      else if (e.name === 'flood') say(`${ours ? 'Our' : 'Their'} chamber is ${e.value >= 90 ? 'about to flood' : 'nearly full'}`, ours ? colors[0] : '')
      else if (e.name === 'horn') say(e.value === own ? 'Their chamber is flooded' : 'Our chamber is flooded', colors[e.value])
      else if (e.name.startsWith('valve.') && e.slot === slot) {
        const pump = names[Number(e.name.split('.')[1])]
        say(e.value === own ? `${pump} now fills their chamber` : `${pump} is shut. Once more opens it for us`, colors[own])
      }
      else if (e.name.startsWith('tie.') && (e.slot === slot || e.value === slot)) say(`Both struck ${names[Number(e.name.split('.')[1])]} at once. Nobody got it`)
      else if (e.name === 'surge') say('All pumps run faster')
      else if (e.name === 'overtime') say('Overtime. The next pump decides')
    },
  }
}
