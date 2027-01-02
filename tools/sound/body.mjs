// Shield and body, heard from three places: by the one who hits (`confirm`), by the one who is hit
// (`.own`), and by everybody near. The shield is a clear shell under pressure: it knocks, it creaks, it bursts.
// The armour beneath it is plate on flesh.
import { TICK, vitals } from '../../src/sim/tuning.ts'

/** Seconds in which an empty shield fills. Its sound latches just before that. */
const refill = vitals.shield / vitals.refill / TICK
const clacks = [3, 4, 5, 6, 7, 8, 9, 10]
const snaps = [0, 1, 2, 3, 4, 5]

/** A knock on the shell. Under more strain it is higher, tighter and drier. */
function knock({ lay, thump, tone, between }, strain, db = 0) {
  const p = [.84, .96, 1.1, 1.28][strain]
  lay('knuckle', { take: [6, 7], from: .004, db, pitch: p * between(1.16, 1.24), high: 180, fade: .016 - strain * .002 })
  lay('barrel', { take: [0, 1, 2, 3], db: db - 4, pitch: p * between(1.5, 1.6), high: 300, fade: .022 - strain * .003 })
  tone({ db: db - 4, hz: 520 * p * between(.985, 1.015), fade: .03 - strain * .003, parts: [1, 1.59, 2.14, 2.65], rise: .0008 })
  thump({ db: db - 6, from: 260 * p, to: 130 * p, slide: .008, fade: .014 })
}
/** The tap on top of a confirmation. Around 2.4 kHz the mixer and the guns leave room for it. */
function tap({ lay, between, tune }, db) {
  lay('ratchet', { take: clacks, db, pitch: between(.72, .84), high: 1400, bell: [2450, 1, 9], fade: .012 })
  tune('bell', 2450, 1, 5)
  tune('bell', 3900, 1.6, -9) // where steps are heard
}

export function body(add) {
  add('confirm', 'confirm', 6, .17, -18.5, s => {
    knock(s, 1)
    tap(s, 0)
  })
  for (let strain = 0; strain < 4; strain++) {
    add('confirm.shield.' + (strain + 1), 'confirm', 3, .17, -18.5, s => {
      knock(s, strain)
      tap(s, 0)
      if (strain === 3) s.lay('glass', { take: [4, 5], at: .006, db: -14, pitch: s.between(.9, 1), fade: .03 })
    })
  }
  add('confirm.body', 'confirm', 5, .2, -17, s => {
    const { lay, thump, between } = s
    lay('knuckle', { take: [6, 7], from: .004, db: 1, pitch: between(.72, .82), fade: .02 })
    lay('boot.soil', { db: -4, pitch: between(.84, .96), fade: .022 })
    thump({ db: -2, from: 150, to: 74, slide: .012, fade: .026 })
    tap(s, -2)
  }, 1.3)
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
  add('confirm.break', 'confirm', 3, .6, -12.5, ({ lay, thump, tone, gas, between }) => {
    lay('pistol', { db: 2, pitch: between(.5, .55), high: 120, fade: .014 })
    lay('whoomp', { take: [0, 1, 2], at: .002, db: -1, pitch: between(1.2, 1.3), fade: .05, rise: .002 })
    thump({ db: 0, from: 210, to: 56, slide: .03, fade: .062, drive: 2 })
    tone({ db: -5, hz: 660, fade: .05, parts: [1, 1.59, 2.14, 2.65], rise: .001, bend: .5 })
    lay('glass', { take: [0, 2, 3], at: .01, db: -7, pitch: between(.6, .68), high: 500, fade: .07 })
    lay('crumble', { take: [2, 3, 1], at: .05, db: -12, pitch: 1.2, high: 900, fade: .09 })
    gas({ at: .01, db: -9, bright: 7000, dark: 800, cool: .08, fade: .08 })
  }, 1.4)

  // In the world. An onlooker hears where, and whether it was shell or body.
  add('shield.hit', 'injury', 6, .26, -18.5, s => {
    knock(s, 1)
    s.lay('boot.lino', { at: .001, db: -7, pitch: s.between(.9, 1.04), low: 3000, fade: .03 })
  })
  add('shield.hit.own', 'injury', 5, .32, -15.5, s => {
    knock(s, 0, 1)
    s.lay('sheet', { take: [3, 4, 5, 6], db: -8, pitch: s.between(.76, .86), low: 2600, fade: .05 })
    s.thump({ db: -3, from: 170, to: 74, slide: .014, fade: .034 })
  })
  add('armour', 'injury', 6, .34, -16.5, ({ lay, thump, between }) => {
    lay('sheet', { take: [3, 4, 5, 6, 7], pitch: between(.96, 1.1), high: 180, fade: .045 })
    lay('steel', { take: [0, 3, 5], db: -3, pitch: between(.84, .96), fade: .03 })
    lay('knuckle', { take: [6, 7], from: .004, db: 0, pitch: between(.76, .86), fade: .024 })
    thump({ db: -5, from: 160, to: 72, slide: .012, fade: .026 })
  }, 1.3)
  add('armour.own', 'injury', 5, .38, -14, ({ lay, thump, between }) => {
    lay('knuckle', { take: [6, 7], from: .004, db: 3, pitch: between(.56, .64), fade: .036 })
    lay('sheet', { take: [3, 4, 5, 6], db: -4, pitch: between(.66, .76), low: 3600, fade: .05 })
    thump({ db: -2, from: 140, to: 54, slide: .018, fade: .046 })
    lay('strap', { at: .03, db: -13, pitch: .8 })
  }, 1.3)
  // The Arc pulls on a shell and burns on a body.
  add('arc.shield', 'injury', 1, 1.6, -19, ({ weave, air, ride }) => {
    weave('mains', { take: 0, db: 0, grain: .05, pitch: 1.5, high: 300, low: 3600 })
    weave('steam', { db: -5, grain: .1, pitch: .9, low: 6000 })
    for (let i = 0; i < 16; i++) air({ at: i * .1, db: -3, hz: 420, sweep: 3.2, q: 1.8, length: .12, rise: .8 })
    ride(t => .6 + .4 * Math.sin(2 * Math.PI * 10 * t))
  }, 1.3, true)
  add('arc.burn', 'injury', 1, 1.6, -18, ({ weave, ride }) => {
    weave('weld', { db: 0, grain: .02, pitch: .7, low: 7000 })
    weave('boot.gravel', { take: 9, db: -4, grain: .03, pitch: .9, low: 2400 })
    weave('mains', { take: 0, db: -4, grain: .1, low: 800 })
    ride(t => .5 + .62 * Math.abs(Math.sin(2 * Math.PI * 50 * t)) ** .7)
  }, 1.4, true)

  add('shield.creak', 'injury', 1, 2.4, -22, ({ n, lay, weave, between }) => {
    weave('leather', { take: 5, db: -8, grain: .2, pitch: .6, low: 1800 })
    for (let i = 0; i < 7; i++) {
      lay('scrape.metal', { take: i % 2, from: between(.3, 3), at: i * .34 + between(0, .12), db: -2 - i % 3 * 3, pitch: between(.72, 1.1), length: between(.07, .16), high: 260, rise: .03, fade: .05 })
      lay('glass', { take: [4, 5], at: i * .34 + between(.05, .2), db: -13, pitch: between(.8, 1.1), fade: .03 })
    }
  }, 1.2, true)
  // A gauge that gasps twice per breath, the second cut off early.
  add('shield.low', 'alarm', 1, .96, -18, ({ lay, tone, gas }) => {
    for (const [t, fade] of [[.014, .06], [.18, .036]]) {
      tone({ at: t, db: 1, hz: 1290, fade, parts: [1], rise: .006 })
      tone({ at: t, db: -4, hz: 648, fade, parts: [1], rise: .008 })
      gas({ at: t, db: -4, bright: 3400, dark: 700, cool: .03, fade, rise: .008 })
      lay('coupler', { take: 4, at: t, db: -9, pitch: .9, length: .05, fade: .012 })
    }
  }, 1.2, true)
  add('shield.leak', 'injury', 1, 2.2, -25, ({ weave, ride }) => {
    weave('steam', { grain: .3, pitch: 1.15, high: 900, low: 9000 })
    weave('steam', { db: -7, grain: .2, pitch: .5, low: 2200 })
    ride(t => .7 + .3 * Math.sin(2 * Math.PI * t / 1.1))
  }, 1.1, true)

  // The break has to be heard through a fight: a pop with a falling body, a hole, then plates that land.
  for (const own of [false, true]) {
    add(own ? 'shield.break.own' : 'shield.break', 'alarm', own ? 3 : 5, 1.2, own ? -10.5 : -12, ({ lay, thump, tone, gas, between }) => {
      const p = own ? .8 : 1
      lay('pistol', { db: 3, pitch: .56 * p, high: 90, fade: .016 })
      lay('whoomp', { take: [0, 1, 2], at: .002, db: 0, pitch: between(1, 1.1) * p, fade: .07, hold: .02, rise: .002 })
      thump({ db: own ? 2 : 0, from: 230 * p, to: 48, slide: .034, fade: own ? .09 : .066, drive: 2.2 })
      tone({ db: -5, hz: 620 * p, fade: .06, parts: [1, 1.59, 2.14, 2.65], rise: .001, bend: .6 })
      lay('glass', { take: [0, 2, 3, 1], at: .008, db: -5, pitch: between(.52, .6) * p, high: 400, fade: .07 })
      lay('sheet', { take: [3, 4, 6], at: .004, db: -8, pitch: between(.84, .94) * p, fade: .05 })
      gas({ at: .012, db: -6, bright: 8000, dark: 700, cool: .09, fade: .1 })
      for (let i = 0; i < 6; i++) {
        const t = .19 + i * between(.045, .075)
        lay('glass', { take: [1, 2, 3, 4, 5], at: t, db: -11 - i * 1.6, pitch: between(.62, .9) * p, high: 500, fade: .035 })
        lay('small', { take: [1, 2, 6], at: t + .008, db: -15 - i * 1.6, pitch: between(.6, .8), fade: .03 })
      }
      lay('steam', { from: between(.05, .2), at: .14, db: -15, pitch: 1.1, length: .8, rise: .05, fade: .2, hold: .2, high: 800 })
    }, 1.5)
  }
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
