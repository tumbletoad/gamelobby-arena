// Shield and body, heard by the one who hits (`confirm`) and by everybody near. The shield is a clear shell
// under pressure: it knocks and it bursts. The armour beneath it is plate on flesh.
import { TICK, vitals } from '../../src/sim/tuning.ts'

/** Seconds in which an empty shield fills. Its sound latches just before that. */
const refill = vitals.shield / vitals.refill / TICK
const clacks = [3, 4, 5, 6, 7, 8, 9, 10]
const snaps = [0, 1, 2, 3, 4, 5]

/** A knock on the shell. */
function knock({ lay, thump, tone, between }) {
  lay('knuckle', { take: [6, 7], from: .004, pitch: between(1.11, 1.19), high: 180, fade: .014 })
  lay('barrel', { take: [0, 1, 2, 3], db: -4, pitch: between(1.44, 1.54), high: 300, fade: .019 })
  tone({ db: -4, hz: 500 * between(.985, 1.015), fade: .027, parts: [1, 1.59, 2.14, 2.65], rise: .0008 })
  thump({ db: -6, from: 250, to: 125, slide: .008, fade: .014 })
}

/** The tap on top of a confirmation. Around 2.4 kHz the mixer and the guns leave room for it. */
function tap({ lay, between, tune }) {
  lay('ratchet', { take: clacks, pitch: between(.72, .84), high: 1400, bell: [2450, 1, 9], fade: .012 })
  tune('bell', 2450, 1, 5)
  tune('bell', 3900, 1.6, -9) // where steps are heard
}

export function body(add) {
  add('confirm', 'confirm', 6, .17, -18.5, s => {
    knock(s)
    tap(s)
  })
  add('head', 'confirm', 5, .24, -17, ({ lay, tone, thump, tune, between }) => {
    lay('steel', { take: [3, 6], pitch: between(1.24, 1.34), fade: .024 })
    lay('knuckle', { take: snaps, db: -2, pitch: .8, high: 300, fade: .004 })
    thump({ db: -5, from: 190, to: 92, slide: .01, fade: .02 })
    tone({ db: 0, hz: 1330 * between(.99, 1.01), fade: .05, parts: [1, 1.83, 2.9], rise: .0006 })
    tune('bell', 2450, 1, 5)
  })
  // The hammer of a kill falls below every other confirmation.
  add('eliminate', 'body', 5, .46, -17, ({ lay, thump, between }) => {
    lay('slam', { take: [0, 2], from: .038, db: 1, pitch: between(.84, .92), fade: .05 })
    lay('anvil', { take: [0, 2], db: -9, pitch: between(.62, .68), fade: .06 })
    lay('knuckle', { take: snaps, db: -3, pitch: .5, high: 120, fade: .005 })
    thump({ db: 0, from: 130, to: 52, slide: .018, fade: .05 })
    lay('coupler', { at: between(.07, .08), db: -9, pitch: .66 })
  }, 1.4)
  const feats = {
    return: [['coupler', 1.1], ['ratchet', .9]], bounce: [['plate', 1.1], ['small', 1]], air: [['swish', 1.1], ['small', 1.2]],
    tether: [['chain', 1], ['ratchet', .7]], edge: [['small', .8], ['steel', 1.3]], drop: [['slab', .8], ['coupler', .7]],
    end: [['slam', .7], ['coupler', .5]],
  }
  for (const [name, parts] of Object.entries(feats)) {
    add('feat.' + name, 'body', 4, .3, -24, ({ lay, between }) => {
      parts.forEach(([layer, pitch], i) => lay(layer, { take: layer === 'ratchet' ? clacks : undefined,
        from: layer === 'slam' || layer === 'swish' ? .03 : 0, at: .05 + i * .055, db: -i * 3, pitch: pitch * between(.97, 1.03), fade: .05, length: .16 }))
    })
  }
  // In the world. An onlooker hears where, and whether it was shell or body.
  add('shield.hit', 'injury', 6, .26, -18.5, s => {
    knock(s)
    s.lay('boot.lino', { at: .001, db: -7, pitch: s.between(.9, 1.04), low: 3000, fade: .03 })
  })
  add('armour', 'injury', 6, .34, -16.5, ({ lay, thump, between }) => {
    lay('sheet', { take: [3, 4, 5, 6, 7], pitch: between(.96, 1.1), high: 180, fade: .045 })
    lay('steel', { take: [0, 3, 5], db: -3, pitch: between(.84, .96), fade: .03 })
    lay('knuckle', { take: [6, 7], from: .004, db: 0, pitch: between(.76, .86), fade: .024 })
    thump({ db: -5, from: 160, to: 72, slide: .012, fade: .026 })
  }, 1.3)
  // A gauge that gasps twice per breath, the second cut off early.
  add('shield.low', 'alarm', 1, .96, -18, ({ lay, tone, gas }) => {
    for (const [t, fade] of [[.014, .06], [.18, .036]]) {
      tone({ at: t, db: 1, hz: 1290, fade, parts: [1], rise: .006 })
      tone({ at: t, db: -4, hz: 648, fade, parts: [1], rise: .008 })
      gas({ at: t, db: -4, bright: 3400, dark: 700, cool: .03, fade, rise: .008 })
      lay('coupler', { take: 4, at: t, db: -9, pitch: .9, length: .05, fade: .012 })
    }
  }, 1.2, true)
  // The break has to be heard through a fight: a pop with a falling body, a hole, then plates that land.
  add('shield.break', 'alarm', 5, 1.2, -12, ({ lay, thump, tone, gas, between }) => {
    lay('pistol', { db: 3, pitch: .56, high: 90, fade: .016 })
    lay('whoomp', { take: [0, 1, 2], at: .002, db: 0, pitch: between(1, 1.1), fade: .07, hold: .02, rise: .002 })
    thump({ db: 0, from: 230, to: 48, slide: .034, fade: .066, drive: 2.2 })
    tone({ db: -5, hz: 620, fade: .06, parts: [1, 1.59, 2.14, 2.65], rise: .001, bend: .6 })
    lay('glass', { take: [0, 2, 3, 1], at: .008, db: -5, pitch: between(.52, .6), high: 400, fade: .07 })
    lay('sheet', { take: [3, 4, 6], at: .004, db: -8, pitch: between(.84, .94), fade: .05 })
    gas({ at: .012, db: -6, bright: 8000, dark: 700, cool: .09, fade: .1 })
    for (let i = 0; i < 6; i++) {
      const t = .19 + i * between(.045, .075)
      lay('glass', { take: [1, 2, 3, 4, 5], at: t, db: -11 - i * 1.6, pitch: between(.62, .9), high: 500, fade: .035 })
      lay('small', { take: [1, 2, 6], at: t + .008, db: -15 - i * 1.6, pitch: between(.6, .8), fade: .03 })
    }
    lay('steam', { from: between(.05, .2), at: .14, db: -15, pitch: 1.1, length: .8, rise: .05, fade: .2, hold: .2, high: 800 })
  }, 1.5)
  add('shield.return', 'alarm', 3, refill + .15, -21, ({ lay, air, weave, tone, thump }) => {
    const full = refill - .09
    weave('steam', { length: full, grain: .25, pitch: .7, rise: full * .66, db: -3, low: 3000 })
    air({ db: -1, hz: 180, sweep: 4.2, q: 1.6, length: full + .03, rise: .9 })
    tone({ at: full, db: -3, hz: 520, fade: .05, parts: [1, 1.59, 2.14], rise: .002 })
    lay('coupler', { at: full, db: 0, pitch: .9, length: .09 })
    thump({ at: full, db: -2, from: 170, to: 90, slide: .012, fade: .026 })
    lay('ratchet', { take: clacks, at: full + .035, db: -7, pitch: .9 })
  })
}
