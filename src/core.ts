// Browser entry of the core. The map script that follows hands over its package and the round starts.
import { connect } from 'gamelobby-sdk'
import { play } from './client/game.ts'
import { round } from './client/round.ts'
import type { MapPackage } from './map/view.ts'

globalThis.arena = (map: MapPackage) => {
  void connect().then(session => round(session, fail => play(session, map, fail)))
}
