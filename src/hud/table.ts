import type { Frame } from '../net/client.ts'
import { element, text, type HudOptions } from './index.ts'

/** The score table, held open by the player and shown a moment after the round. */
export function createTable(parent: HTMLElement, { slots, self, colors, teamNames }: HudOptions) {
  const box = element(parent, 'table hidden'), goal = element(box, 'goal', 'p'), side = element(box, '', 'span'), beside = text(side)
  let shown = false, ended = false, written = '', at = 0, earns = '', teamScoreLabel = ''

  function cell(row: HTMLElement, value: string | number, tag = 'td') {
    const node = element(row, '', tag)
    node.textContent = String(value)
    return node
  }

  /** The first cell of a row. Its parts stand side by side, and a name that is too long ends in dots. */
  const parts = (row: HTMLElement) => element(element(row, '', 'td'), '', 'div')

  /** A map to practise on counts nothing. Its table says what one can do there and who is there. */
  const quiet = (frame: Frame) => frame.practice && !frame.score

  function title(frame: Frame): [string, string] {
    if (quiet(frame)) return ['Practice', '']
    if (frame.phase !== 'over') return ['Scores', '']
    const winner = frame.outcome?.winner ?? null
    if (winner === null) return [frame.practice ? 'Practice' : 'Draw', '']
    if (!slots[self]) return [(teamNames[winner] ?? slots[winner].name) + ' wins', '']
    if (teamNames.length) return [teamNames[winner] + ' wins', winner === slots[self].team ? 'Victory' : 'Defeat']
    const place = 1 + frame.points.filter((points, slot) => slot !== self && points > frame.points[self]).length
    return [slots[winner].name + ' wins', winner === self ? 'Victory' : `You came ${Math.max(2, place)}${['nd', 'rd'][Math.max(2, place) - 2] ?? 'th'}`]
  }

  function write(frame: Frame) {
    const plain = quiet(frame)
    const order = plain ? slots.flatMap((s, i) => s.bot ? [] : [i]) : slots.map((_, i) => i).sort((a, b) =>
      slots[a].team - slots[b].team || frame.points[b] - frame.points[a] || frame.tally[b].kills - frame.tally[a].kills)
    const [left, right] = title(frame), over = frame.phase === 'over'
    const key = JSON.stringify([left, order, frame.points, frame.teamPoints, frame.tally.map(t => [t.kills, t.deaths, over && Math.round(t.damage)]), frame.runners.map(r => r.alive)])
    // Twice a second is enough for a table. Only the end of the round cannot wait.
    if (key === written || (shown && over === ended && Math.abs(frame.time - at) < 0.5)) return
    written = key; at = frame.time; ended = over
    box.replaceChildren()
    const head = element(box, '', 'h2')
    cell(head, left, 'span'); head.append(side)
    if (over) beside(right)
    // Somebody who came back in the middle of a round has seen no countdown.
    if (goal.textContent && !over) box.append(goal)
    // After the end the points of a runner are not what decided it where the teams count something else.
    if (earns && !(over && teamScoreLabel)) element(box, 'earns', 'p').textContent = earns
    const table = element(box, '', 'table')
    const first = element(table, '', 'tr')
    // Where a point is a kill, one column says both.
    const same = /^kills?$/.test(frame.score?.unit ?? '')
    // The host keeps the damage of others to itself until the end, because it would tell who fights somewhere else.
    const labels = plain ? ['Players'] : ['Runner', ...(same ? [] : ['Points']), 'Kills', 'Deaths', ...(over ? ['Damage'] : [])]
    for (const label of labels) cell(first, label, 'th')
    let team = -1
    for (const slot of order) {
      const s = slots[slot], t = frame.tally[slot]
      if (s.team !== team && s.team >= 0) {
        team = s.team
        const row = element(table, 'total', 'tr')
        row.style.color = colors[slot]
        const line = parts(row), number = Math.round(frame.teamPoints[team] ?? 0)
        cell(line, teamNames[team], 'span')
        // A number with a word of its own is none of the points below it, so it stands beside the word and in no column.
        if (teamScoreLabel) { cell(line, teamScoreLabel, 'span'); cell(line, number, 'b') } else cell(row, number)
        while (row.children.length < labels.length) cell(row, '')
      }
      // After the end a dim row would only look like somebody who left.
      const dead = !over && frame.runners.find(r => r.slot === slot)?.alive === false
      const row = element(table, (slot === self ? 'own ' : '') + (dead ? 'dead' : ''), 'tr')
      const name = parts(row)
      element(name, '', 'i').style.background = colors[slot]
      // A viewer picks a runner by this number.
      cell(name, slots[self] ? s.name : `${slot + 1} ${s.name}`, 'span')
      if (plain) continue
      if (s.bot) cell(name, 'bot', 'small')
      if (!same) cell(row, Math.round(frame.points[slot]))
      cell(row, t.kills); cell(row, t.deaths)
      if (over) cell(row, Math.round(t.damage))
    }
  }

  return {
    box,
    /** What the round is about. The one who fills it knows the keys. */
    goal,
    /** What a runner gets points for, in the words of the map. */
    set earns(value: string) { earns = value },
    /** What the number of a team counts, in the words of the map. Without it the number stands with the points. */
    set teamScoreLabel(value: string) { teamScoreLabel = value },
    /** `soon` stands beside the title during a round: what the table covers and nobody wants to miss. */
    update(frame: Frame, show: boolean, soon = '') {
      if (show) write(frame)
      if (frame.phase !== 'over') beside(soon)
      if (show !== shown) box.classList.toggle('hidden', !(shown = show))
    },
  }
}
