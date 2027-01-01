import type { Slot } from '../net/slots.ts'

export const teamColors = ['#ff5a36', '#2f9bff'] as const
export const signal = '#ffd02e'

/** Armour colours without teams. Even brightness, far apart in hue, none close to the yellow of the machines. */
export const armour: Record<string, string> = {
  amber: '#ff9a3c', rose: '#ff5f8f', violet: '#a678ff', mint: '#3fe0b0',
  sky: '#4fb4ff', ivory: '#f2ead8', lime: '#a8e04a', copper: '#e0603a',
}

/** One colour per slot. Without teams two runners never wear the same one. */
export function wear(slots: readonly Pick<Slot, 'team' | 'color'>[]): string[] {
  const free = Object.values(armour)
  const taken = new Set<string>()
  return slots.map(({ team, color }) => {
    if (team >= 0) return teamColors[team]
    const wish = armour[color]
    const choice = wish && !taken.has(wish) ? wish : free.find(c => !taken.has(c)) ?? free[0]
    taken.add(choice)
    return choice
  })
}
