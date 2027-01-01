import type { Match } from 'gamelobby-sdk'

export function match(count: number, mapId = 'yard'): Match {
  return {
    id: 'net-round', hostId: 'p0', gameId: 'arena', mapId,
    gameSettings: { bots: 0, botSkill: 'regular' },
    mapSettings: mapId === 'sluice' ? { minutes: 5, flow: 'normal' } : { minutes: 4, target: 60 },
    players: Array.from({ length: count }, (_, i) => ({
      id: 'p' + i, name: 'Runner ' + i, team: mapId === 'sluice' ? (i % 2 ? 'tide' : 'ember') : null, settings: {},
    })),
  }
}
