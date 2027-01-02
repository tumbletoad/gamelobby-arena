import type { ArenaAudio, Loop } from './engine.ts'

const loop: Loop = { update() {}, stop() {} }

/** Stands in where the browser has no Web Audio or refuses to open it. */
export const silent: ArenaAudio = {
  ready: Promise.resolve(), loop: () => loop, scene: () => loop,
  listener() {}, play() {}, state() {}, settings() {}, mute() {}, score() {}, unlock() {}, dispose() {},
}
