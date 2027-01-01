import { resolve } from 'node:path'
import type { MapSim } from '../../src/map/contract.ts'
import { Nav, type NavData } from '../../src/bots/nav.ts'
import { skillNames } from '../../src/bots/skill.ts'
import { heat, lines, nearest, unvisited } from './floors.ts'
import { hex } from './paint.ts'
import type { RoundRecord } from './round.ts'

const mean = (list: number[]) => list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0
const at = (list: number[], part: number) => list.length ? [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))] : 0
const spread = (list: number[], unit = 's') => list.length ? `${at(list, 0.5).toFixed(1)} ${unit} (${at(list, 0.1).toFixed(1)} to ${at(list, 0.9).toFixed(1)})` : 'none'
const part = (v: number) => (v * 100).toFixed(0) + '%'
const merged = (records: RoundRecord[], key: 'damage' | 'fired' | 'struck' | 'plans' | 'announced') => {
  const sum: Record<string, number> = {}
  for (const r of records) for (const [k, v] of Object.entries(r[key])) sum[k] = (sum[k] ?? 0) + v
  return sum
}

/** Chance that a fair coin is at least this lopsided. */
function luck(wins: number, games: number): number {
  if (!games) return 1
  const most = Math.max(wins, games - wins)
  let term = 1, tail = 0
  for (let k = 0; k <= games; k++) { if (k >= most) tail += term; term = term * (games - k) / (k + 1) }
  return Math.min(1, 2 * tail / 2 ** games)
}

/** What is healthy, taken from Sluice and Heliostat with 4 to 8 bots. The table in docs/maps.md says the same. */
const healthy = {
  minutes: [3, 12], life: [10, 25], firstEnemy: [1, 5], early: [0, 0.02], quiet: [0, 0.25], stuck: [0, 0.03], turned: [0.15, 0.7], better: [0.7, 1], side: [0.05, 1],
} as const satisfies Record<string, readonly [number, number]>
interface Judged { minutes: number; life: number; firstEnemy: number; early: number; quiet: number; stuck: number; /** Null where it cannot be known. */ turned: number | null; better: number | null; side: number | null }

/** The numbers that matter most, each as one sentence with a judgement. */
export function verdict(v: Judged, rounds: number, best: string): string[] {
  const says: Record<keyof Judged, [text: string, low: string, high: string]> = {
    minutes: [`A match lasts ${v.minutes.toFixed(1)} minutes.`, 'Ask for more points.', 'Ask for fewer points, or let the machine give them faster.'],
    life: [`A life lasts ${v.life.toFixed(0)} s.`, 'Give more cover, or starts farther from the fights.', 'Fights are rare or easy to leave. Bring the routes together.'],
    firstEnemy: [`A new life sees an enemy after ${v.firstEnemy.toFixed(1)} s.`, 'Hide the starts better.', 'The way back is long. Move the starts closer or make the map smaller.'],
    early: [`${part(v.early)} of the lives end within 3 s.`, '', 'Some starts are not safe. tools/play/returns.ts names them.'],
    quiet: [`Runners meet nobody for ${part(v.quiet)} of the time.`, '', 'The map is too large, or gives no reason to meet.'],
    stuck: [`Bots are stuck for ${part(v.stuck)} of the time.`, '', 'The places stand above, after Stuck. People get caught there too.'],
    turned: [`Who leads at half time still loses ${part(v.turned ?? 0)} of the rounds.`, 'The first half decides. Give those behind a way back.', 'The first half counts for nothing. Let an early point stay worth something.'],
    better: [`The ${best} runners win ${part(v.better ?? 0)} of the rounds.`, 'Being better is worth too little. Look at how points are made.', ''],
    side: ['Both teams win about as often.', 'One team wins more than chance explains. Look for what differs between the sides.', ''],
  }
  const lines = (Object.keys(healthy) as (keyof Judged)[]).flatMap(key => {
    const value = v[key], [least, most] = healthy[key], [text, low, high] = says[key]
    if (value === null) return []
    if (value >= least && value <= most) return ['Good     ' + text]
    return [`Look at  ${key === 'side' ? low : `${text} ${value < least ? low : high}`}`]
  })
  if (v.turned === null) lines.push('Unknown  Whether the first half decides. Play 20 rounds with one skill.')
  if (v.better === null) lines.push('Unknown  What being better is worth. Play again with --skill expert,regular.')
  if (rounds < 16) lines.push(`Careful  ${rounds} rounds are few. Take 20 or more before you change something.`)
  return lines
}

export function summary(map: MapSim, data: NavData, records: RoundRecord[], wall: number) {
  const nav = new Nav(data), { level } = map, out: string[] = []
  const say = (label: string, value: string) => out.push(label.padEnd(26) + value)
  const kills = records.flatMap(r => r.kills), fair = kills.filter(k => k.killer >= 0)
  const seconds = records.reduce((s, r) => s + r.seconds, 0), alive = records.reduce((s, r) => s + r.alive, 0), quiet = records.reduce((s, r) => s + r.quiet, 0)
  const teams = map.teams > 0, count = records[0].teams.length
  const minutes = seconds / 60

  // Who was ahead at half time, and did it last?
  let halves = 0, turned = 0
  const deepest: number[] = [], margins: number[] = []
  for (const r of records) {
    const half = r.course[Math.floor(r.course.length / 2)] ?? [], top = Math.max(...half)
    const ahead = half.filter(v => v === top).length === 1 ? half.indexOf(top) : -1
    if (ahead >= 0 && r.winner !== null) { halves++; if (ahead !== r.winner) turned++ }
    if (r.winner !== null) deepest.push(Math.max(0, ...r.course.map(row => Math.max(...row) - row[r.winner!])))
    const final = [...r.course[r.course.length - 1]].sort((a, b) => b - a)
    margins.push(final[0] - (final[1] ?? 0))
  }
  out.push(`${map.id}: ${records.length} rounds, ${count} bots, ${[...new Set(records[0].skills)].join(' and ')}, ${minutes.toFixed(0)} minutes of play in ${wall.toFixed(1)} s`, '')
  say('Match length', spread(records.map(r => r.seconds)))
  if (records.some(r => r.parts.length > 1)) say('Rounds in a match', `${mean(records.map(r => r.parts.length)).toFixed(1)}, each ${spread(records.flatMap(r => r.parts))}`)
  say('Lead changes per round', `${mean(records.map(r => r.leadChanges)).toFixed(1)}`)
  say('Ahead at half, lost', halves ? `${part(turned / halves)} of ${halves}` : 'no round had a leader')
  say('Winner was behind by', spread(deepest, 'points'))
  say('Margin at the end', spread(margins, 'points'))
  const wins: Record<string, number> = {}
  for (const r of records) wins[String(r.winner)] = (wins[String(r.winner)] ?? 0) + 1
  const draws = wins.null ?? 0
  let side: { wins: number[]; chance: number } | null = null
  if (teams) {
    side = { wins: [wins[0] ?? 0, wins[1] ?? 0], chance: luck(wins[0] ?? 0, records.length - draws) }
    say('Side bias', `team 0 won ${side.wins[0]}, team 1 won ${side.wins[1]}, draws ${draws}. A fair map does this ${part(side.chance)} of the time`)
    const early = records.filter(r => r.winner !== null && r.teams[0] === r.winner).length
    say('Order of the players', `the team of the first player won ${early}, the other ${records.length - draws - early}`)
  } else say('Wins per slot', Array.from({ length: count }, (_, i) => wins[i] ?? 0).join(' ') + (draws ? `, draws ${draws}` : ''))
  if (new Set(records[0].skills).size > 1) {
    const by: Record<string, { kills: number; deaths: number; points: number; wins: number; n: number }> = {}
    for (const r of records) r.tally.forEach((t, i) => {
      const b = by[r.skills[i]] ??= { kills: 0, deaths: 0, points: 0, wins: 0, n: 0 }
      b.kills += t.kills; b.deaths += t.deaths; b.points += t.points; b.n++
      if (r.winner === (teams ? r.teams[i] : i)) b.wins++
    })
    for (const [k, b] of Object.entries(by)) say('  ' + k, `${(b.kills / Math.max(1, b.deaths)).toFixed(2)} kills per death, ${(b.points / b.n).toFixed(1)} points, wins ${part(b.wins / b.n)}`)
  }
  const said = merged(records, 'announced')
  say('Machine per round', Object.entries(said).map(([k, v]) => `${k} ${(v / records.length).toFixed(1)}`).join(', ') || 'silent')

  out.push('', 'FIGHTS')
  say('Kills per minute', `${(fair.length / minutes).toFixed(1)}, own faults and falls ${((kills.length - fair.length) / minutes).toFixed(2)}`)
  say('Time to kill', spread(fair.map(k => k.time)))
  say('Range of kills', spread(fair.map(k => k.range), 'm'))
  say('Length of a life', spread(kills.map(k => k.life)))
  const damage = merged(records, 'damage'), fired = merged(records, 'fired'), struck = merged(records, 'struck')
  const sum = Object.values(damage).reduce((a, b) => a + b, 0) || 1
  const causes = ['riveter', 'breaker', 'arc', 'piledriver', 'plumbline', 'ram', 'charge', 'fall', 'machine', 'water']
  const tools: Record<string, object> = {}
  out.push('  ' + 'tool'.padEnd(13) + ['kills', 'damage', 'uses', 'dmg/use', 'range', 'to kill', 'carried', 'in hand', 'kills/min'].map(h => h.padStart(9)).join(''))
  for (const c of causes) {
    const mine = kills.filter(k => k.cause === c), uses = c === 'ram' ? fired['ram on runner'] ?? 0 : (fired[c] ?? 0) + (fired[c + ' 2nd'] ?? 0)
    if (!mine.length && !damage[c] && !uses) continue
    const range = at(mine.filter(k => k.killer >= 0).map(k => k.range), 0.5), time = at(mine.filter(k => k.killer >= 0).map(k => k.time), 0.5)
    // How often it was at hand, and what it did in a minute in the hands.
    const slot = causes.indexOf(c), share = (of: 'carried' | 'held') => records.reduce((s, r) => s + (r[of][slot] ?? 0) * r.alive, 0) / Math.max(1, records.reduce((s, r) => s + r.alive, 0))
    const carried = slot < 5 ? share('carried') : 0, held = slot < 5 ? share('held') : 0
    const pace = held ? mine.length / (held * records.reduce((s, r) => s + r.alive, 0) / 60) : 0
    tools[c] = { carried, held, pace, kills: mine.length / Math.max(1, kills.length), damage: (damage[c] ?? 0) / sum, uses, perUse: uses ? (damage[c] ?? 0) / uses : 0, range, time }
    out.push('  ' + c.padEnd(13) + [part(mine.length / Math.max(1, kills.length)), part((damage[c] ?? 0) / sum), String(uses), uses ? ((damage[c] ?? 0) / uses).toFixed(1) : '-', range.toFixed(1), time.toFixed(1), ...(slot < 5 ? [part(carried), part(held), pace.toFixed(1)] : [])].map(h => h.padStart(9)).join(''))
  }
  const second = Object.entries(fired).filter(([k]) => k.endsWith('2nd')).map(([k, v]) => `${k.replace(' 2nd', '')} ${v}`).join(', ')
  if (second) say('  Second functions', second)
  const rams = Object.entries(fired).filter(([k]) => k.startsWith('ram on')).map(([k, v]) => `${k.replace('ram on ', '')} ${v}`).join(', ')
  if (rams) say('  Ram met', rams)

  out.push('', 'FLOW')
  const early = kills.filter(k => k.life < 3).length, lives = records.reduce((s, r) => s + r.kills.length + r.teams.length, 0)
  say('New life to first enemy', spread(records.flatMap(r => r.firstSight)))
  say('New life to first damage', spread(records.flatMap(r => r.firstDamage)))
  say('Killed within 3 s', `${part(early / Math.max(1, lives))} of lives, within 5 s ${part(kills.filter(k => k.life < 5).length / Math.max(1, lives))}`)
  say('Time without contact', `${part(quiet / Math.max(1, alive))}, longest per runner ${spread(records.flatMap(r => r.longestQuiet))}`)
  const plans = merged(records, 'plans'), planned = Object.values(plans).reduce((a, b) => a + b, 0) || 1
  say('Time spent on', Object.entries(plans).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${part(v / planned)}`).join(', '))
  say('Speed', `${mean(records.map(r => r.speed)).toFixed(1)} m/s on average, faster than running ${part(mean(records.map(r => r.fast)))} of the time`)
  const stuck = records.reduce((s, r) => s + r.stuck, 0) / Math.max(1, alive)
  say('Stuck', `${(stuck * 100).toFixed(1)}% of the time` + spots(level, records.flatMap(r => r.stuckAt)))
  const stays = records.flatMap(r => r.stays.map(s => ({ ...s, seed: r.seed }))).sort((a, b) => b.seconds - a.seconds)
  say('Stays over 6 s', `${stays.length} without a reason, freed itself ${records.reduce((s, r) => s + r.freed, 0)} times`)
  for (const s of stays.slice(0, 8)) out.push(`    ${s.seconds.toFixed(0)} s at ${s.at.join(', ')} (${nearest(level, ...s.at)}), seed ${s.seed}, slot ${s.slot}, second ${s.time}, ${s.plan}`)

  const circles = records.flatMap(r => r.circles.map(s => ({ ...s, seed: r.seed }))).sort((a, b) => b.seconds - a.seconds), turning = circles.reduce((s, c) => s + c.seconds, 0) / Math.max(1, alive)
  say('Circles over 8 s', `${circles.length} in one place, ${(turning * 100).toFixed(2)}% of the time`)
  for (const s of circles.slice(0, 8)) out.push(`    ${s.seconds.toFixed(0)} s at ${s.at.join(', ')} (${nearest(level, ...s.at)}), seed ${s.seed}, slot ${s.slot}, second ${s.time}, ${s.plan}`)

  const stares = records.flatMap(r => r.stares.map(s => ({ ...s, seed: r.seed }))).sort((a, b) => b.seconds - a.seconds), looked = records.reduce((s, r) => s + r.looked, 0) || 1
  say('Looks at a wall', `${(records.reduce((s, r) => s + r.faced, 0) / looked * 100).toFixed(1)}% of the time without an opponent in view, ${(stares.length / looked * 60).toFixed(2)} times a minute for a second or more`)
  for (const s of stares.slice(0, 3)) out.push(`    ${s.seconds.toFixed(1)} s at ${s.at.join(', ')} (${nearest(level, ...s.at)}), seed ${s.seed}, slot ${s.slot}, second ${s.time}, ${s.plan}`)

  // Deaths that nobody meant, gathered per place of about three metres.
  for (const [cause, name] of [['machine', 'Crushed by machine'], ['fall', 'Fell to death'], ['water', 'Drowned']] as const) {
    const spots = new Map<string, { n: number; at: [number, number, number] }>()
    let all = 0
    for (const r of records) for (const k of r.kills) if (k.cause === cause) {
      const key = k.to.map(v => Math.round(v / 3)).join(), spot = spots.get(key) ?? { n: 0, at: k.to }
      spot.n++; all++; spots.set(key, spot)
    }
    if (all) say(name, `${all} times, ` + [...spots.values()].sort((a, b) => b.n - a.n).slice(0, 5).map(s => `${s.n} at (${s.at.map(v => v.toFixed(0)).join(', ')}) ${nearest(level, ...s.at)}`).join(', '))
  }

  out.push('', 'ITEMS'.padEnd(26) + 'taken per round, median time it lay there, share of the best runner or team')
  const items = level.items.map((spot, i) => {
    const mine = records.flatMap(r => r.pickups.filter(p => p.item === i).map(p => ({ ...p, side: teams ? r.teams[p.slot] : p.slot, r })))
    const lead = mean(records.map(r => { const own: Record<string, number> = {}; const list = r.pickups.filter(p => p.item === i); for (const p of list) { const s = teams ? r.teams[p.slot] : p.slot; own[s] = (own[s] ?? 0) + 1 } return list.length ? Math.max(...Object.values(own)) / list.length : NaN }).filter(v => !Number.isNaN(v)))
    const name = `${spot.kind} ${spot.at.map(v => Math.round(v)).join(' ')}`
    say('  ' + name, `${(mine.length / records.length).toFixed(1).padStart(5)}  ${at(mine.map(p => p.lay), 0.5).toFixed(1).padStart(6)} s  ${part(lead)}  ${nearest(level, ...spot.at)}`)
    return { ...spot, taken: mine.length / records.length, lay: at(mine.map(p => p.lay), 0.5), lead }
  })

  out.push('', 'ROUTES')
  const ways: Record<string, [number, number]> = {}
  for (const r of records) for (const [k, [a, b]] of Object.entries(r.ways)) { const w = ways[k] ??= [0, 0]; w[0] += a; w[1] += b }
  say('Special links per minute', Object.entries(ways).filter(([, [a]]) => a).map(([k, [a, b]]) => `${k} ${(a / minutes).toFixed(1)} (${part(b / a)} failed)`).join(', '))
  const empty = unvisited(level, nav, records)
  say('Never visited', part(empty.share) + ' of the ground')
  for (const l of empty.lumps.slice(0, 8)) out.push(`    ${l.area.toFixed(0)} square m at ${l.x.toFixed(0)}, ${l.y.toFixed(1)}, ${l.z.toFixed(0)} (${l.near})`)
  out.push('')
  say('Cost of the bots', `${mean(records.map(r => r.cost)).toFixed(3)} ms per step, worst step ${Math.max(...records.map(r => r.worst)).toFixed(1)} ms`)

  const failed: string[] = []
  if (stuck > 0.02) failed.push('stuck')
  if (stays.length) failed.push('stays')
  if (turning > 0.003) failed.push('circles')
  const decided = records.filter(r => r.winner !== null), best = [...skillNames].reverse().find(name => records[0].skills.includes(name))!
  const mixed = new Set(records[0].skills).size > 1, strong = decided.filter(r => r.skills[teams ? r.teams.indexOf(r.winner!) : r.winner!] === best).length
  const judged: Judged = {
    minutes: at(records.map(r => r.seconds), 0.5) / 60, life: at(kills.map(k => k.life), 0.5), firstEnemy: at(records.flatMap(r => r.firstSight), 0.5), early: early / Math.max(1, lives),
    quiet: quiet / Math.max(1, alive), stuck, // The better ones keep a lead on any map.
    turned: mixed || halves < 8 ? null : turned / halves, better: !mixed || !decided.length ? null : strong / decided.length, side: side && side.chance,
  }
  out.push('', 'IN SHORT', ...verdict(judged, records.length, best))

  const numbers = {
    map: map.id, judged, rounds: records.length, bots: count, skills: records[0].skills, seconds: records.map(r => r.seconds), leadChanges: mean(records.map(r => r.leadChanges)),
    comeback: halves ? turned / halves : null, margins, wins, side, killsPerMinute: fair.length / minutes, timeToKill: fair.map(k => k.time), ranges: fair.map(k => k.range),
    tools, fired, struck, firstSight: records.flatMap(r => r.firstSight), firstDamage: records.flatMap(r => r.firstDamage),
    earlyDeaths: early / Math.max(1, lives), quiet: quiet / Math.max(1, alive), plans, stuck, stays, circles, items, ways, unvisited: empty, announced: said, cost: mean(records.map(r => r.cost)),
  }
  return { text: out.join('\n') + '\n', numbers, failed }
}

/** The places where something happened most, by name. */
function spots(level: MapSim['level'], list: [number, number, number][]): string {
  const by = new Map<string, number>()
  for (const [x, y, z] of list) { const key = `${Math.round(x / 2) * 2}, ${Math.round(y)}, ${Math.round(z / 2) * 2}`; by.set(key, (by.get(key) ?? 0) + 1) }
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 4).filter(([, n]) => n > list.length * 0.04)
  return top.length ? ', most at ' + top.map(([k, n]) => `(${k}) ${nearest(level, ...k.split(',').map(Number) as [number, number, number])} ${part(n / list.length)}`).join(' ') : ''
}

export function draw(out: string, map: MapSim, data: NavData, records: RoundRecord[]): void {
  const nav = new Nav(data), { level } = map
  const fair = records.flatMap(r => r.kills).filter(k => k.killer >= 0)
  const title = `${map.id}, ${records.length} rounds`
  heat(resolve(out, 'positions.png'), level, nav, title + ': where runners were', 's per round', records.flatMap(r => r.places), 0.25 / records.length)
  heat(resolve(out, 'kills.png'), level, nav, title + ': where killers stood', 'kills per round', fair.flatMap(k => k.from), 1 / records.length)
  heat(resolve(out, 'deaths.png'), level, nav, title + ': where runners fell', 'deaths per round', records.flatMap(r => r.kills).flatMap(k => k.to), 1 / records.length)
  const sights = records.flatMap(r => r.sights)
  const keep = Math.max(1, Math.ceil(sights.length / 6 / 5000)), thin: number[] = []
  for (let i = 0; i < sights.length; i += 6 * keep) thin.push(...sights.slice(i, i + 6))
  lines(resolve(out, 'sightlines.png'), level, nav, title + ': who saw whom', 'a line from viewer to enemy, once per second, on the floor of the viewer', thin, hex('#257de0'), 0.1)
  lines(resolve(out, 'shots.png'), level, nav, title + ': killer to victim', 'the dot is the victim, drawn on its own floor', fair.slice(0, 1200).flatMap(k => [...k.from, ...k.to]), hex('#257de0'), 0.35, true)
}
