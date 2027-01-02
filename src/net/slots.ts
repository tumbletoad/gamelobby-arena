import type { Match } from 'gamelobby-sdk'
import type { MapSim } from '../map/contract.ts'

export const teamIds = ['ember', 'tide']

export interface Slot {
  slot: number
  id: string
  name: string
  bot: boolean
  team: number
  color: string
}

const colors = ['amber', 'rose', 'violet', 'mint', 'sky', 'ivory', 'lime', 'copper']
/** The machine crew. Every callsign starts with another letter, so the first one is enough in a fight, and none is the name of a place on a map. */
const callsigns = ['Kettle', 'Quench', 'Bellows', 'Wicket', 'Gasket', 'Tallow', 'Dredge', 'Flint', 'Spigot', 'Mantle', 'Yoke', 'Ingot']

/** Callsigns that share no first letter with a player. Another match brings another part of the crew. */
function crew(match: Match): string[] {
  const taken = new Set(match.players.map(p => p.name.trim().slice(0, 1).toUpperCase()))
  let start = 0
  for (const letter of match.id) start = (start * 31 + letter.charCodeAt(0)) % callsigns.length
  return callsigns.map((_, i) => callsigns[(start + i) % callsigns.length]).filter(name => !taken.has(name[0]))
}

export function isPractice(slots: Slot[]) {
  return slots.length < 2 || (slots[0].team >= 0 && slots.every(s => s.team === slots[0].team))
}

/** The most runners that a match can have. */
const most = 8

/** Bots fill the match up to the number in the settings, players included, but never above what the map holds. Zero means none. Teams come out even, so each has somebody in it. On a map to practise on, targets take every place that is left. */
export function slotsFor(match: Match, { teams, seats = most, practice }: Pick<MapSim, 'teams' | 'seats' | 'practice'>): Slot[] {
  const fill = Number(match.gameSettings.bots ?? 6)
  const counts = Array<number>(teams).fill(0)
  const reserved = new Set([...teamIds, ...match.players.map(p => p.id)])
  const choices = match.players.map(p => teams ? teamIds.indexOf(p.team ?? '') : -1)
  for (const team of choices) if (team >= 0) counts[team]++
  let size = match.players.length
  if (fill > 0) {
    size = Math.max(size, fill)
    if (teams) size = teams * Math.max(Math.ceil(size / teams), ...counts)
  }
  size = practice ? most : Math.min(seats, size)
  const names = crew(match)
  return Array.from({ length: size }, (_, slot) => {
    const player = match.players[slot]
    let id = player?.id ?? 'bot-' + slot
    for (let n = 1; !player && reserved.has(id); n++) id = 'bot-' + slot + '-' + n
    reserved.add(id)
    let team = choices[slot] ?? -1
    if (teams && team < 0) {
      team = counts.indexOf(Math.min(...counts))
      counts[team]++
    }
    return {
      slot, team, bot: !player, id,
      name: player?.name ?? (practice ? 'Target' : names[slot - match.players.length]),
      color: String(player?.settings.color ?? colors[slot]),
    }
  })
}
