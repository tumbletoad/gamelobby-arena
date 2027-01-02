// A runner in heavy armour. Every contact is a boot, the plate around it and a floor that answers.
// The floor is its own sound; straps and plates (`gear`) are played beside it by events.ts.
import { open } from './impacts.mjs'

const list = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const wooden = list(0, 13), heavy = [14, 15, 16, 17], studs = list(3, 10)
/** Here a step is found in a fight: impacts.mjs and tools.mjs leave this range open. In Hz, with its width, and the lift in dB. */
const bite = [3600, .9], sharp = { concrete: 9.5, tile: 10.5, iron: 8, wood: 10.5, glass: 6.5, rubber: 6, grate: 0, sand: 0, water: 1 }
/** The blow of the heel, in dB. Hard floors give little of it back by themselves. */
const blow = { concrete: -1, tile: 1, iron: -5, glass: 1, wood: -2 }

/** One foot on one floor. `p` is the speed of the tape: lower is heavier. `db` and `t` place the foot. */
const floors = {
  concrete({ lay, between }, t, db, p, rise) {
    lay('boot.paving', { at: t, db, pitch: between(.84, .98) * p, fade: .07, hold: .03, rise })
    lay('heel', { at: t, db: db - 3, pitch: between(.86, 1) * p, fade: .03, rise })
    lay('boot.gravel', { at: t + .004, db: db - 14, pitch: between(1.1, 1.3) * p, high: 1800, length: .14, fade: .04 })
  },
  tile({ lay, between }, t, db, p) {
    lay('boot.lino', { at: t, db: db - 1, pitch: between(1.02, 1.16) * p, high: 120, bell: [620, 1.2, 5], fade: .04, hold: .02 })
    lay('heel', { at: t, db: db - 2.5, pitch: between(1.3, 1.46) * p, high: 250, fade: .014 })
    lay('stone', { take: [1, 5], at: t, db: db - 15, pitch: between(1.1, 1.25) * p, high: 2400, fade: .012 })
  },
  iron({ lay, between }, t, db, p) {
    lay('boot.metal', { take: list(0, 8), at: t, db, pitch: between(.8, .92) * p, fade: .085, hold: .02 })
    lay('heel', { at: t, db: db - 3, pitch: between(.94, 1.06) * p, fade: .02 })
    lay('plate', { take: list(3, 10), at: t, db: db - 7, pitch: between(.44, .52) * p, fade: .06 })
  },
  grate({ lay, between }, t, db, p) {
    lay('boot.metal', { take: [8, 2, 5], at: t, db: db - 1, pitch: between(1.05, 1.2) * p, fade: .05 })
    lay('sheet', { take: list(3, 7), at: t, db: db - 1, pitch: between(1.3, 1.5) * p, high: 450, fade: .06 })
    lay('chain', { take: [0, 1, 2, 3], at: t + between(.002, .008), db: db - 6, pitch: between(.84, 1), fade: .04 })
    lay('small', { take: [1, 2], at: t + between(.02, .05), db: db - 15, pitch: between(.7, .9) })
  },
  stone({ lay, between }, t, db, p) {
    lay('boot.paving', { at: t, db: db - 2, pitch: between(.66, .74) * p, fade: .05, hold: .03 })
    lay('heel', { at: t, db, pitch: between(.58, .66) * p, fade: .03 })
    lay('stonewalk', { take: [0, 1, 2, 3, 4], from: .02, at: t + .001, db: db - 4, pitch: between(.84, 1) * p, high: 700, length: .2, fade: .07 })
  },
  sand({ lay, between }, t, db, p) {
    lay('boot.soil', { at: t, db: db - 2, pitch: between(.8, .94) * p, low: 560, fade: .045, hold: .015 })
    lay('sand', { take: [0, 1, 3], at: t, db: db + 3, pitch: between(.84, 1) * p, high: 1300, low: 7000, fade: .1, hold: .05 })
  },
  wood({ lay, between }, t, db, p) {
    lay('boot.wood', { take: wooden, at: t, db, pitch: between(.84, .98) * p, fade: .06, hold: .03 })
    lay('boot.wood', { take: heavy, from: .012, at: t, db: db - 5, pitch: between(.9, 1.1) * p, fade: .05 })
    lay('heel', { at: t, db: db - 8, pitch: between(.8, .94) * p, fade: .02 })
    lay('wood', { take: [0, 1], at: t, db: db - 3, pitch: between(.7, .84) * p, fade: .045 })
  },
  glass({ lay, between }, t, db, p) {
    lay('boot.lino', { at: t, db: db - 3, pitch: between(1.24, 1.4) * p, high: 200, fade: .035 })
    lay('heel', { at: t, db: db - 3, pitch: between(1.6, 1.8) * p, high: 600, fade: .016 })
    lay('glass', { take: [1, 2, 3], at: t, db: db - 9, pitch: between(.56, .66) * p, fade: .045 })
    lay('glass', { take: [4, 5], at: t + between(.01, .03), db: db - 17, pitch: between(1, 1.2), fade: .05 })
  },
  rubber({ lay, between }, t, db, p) {
    lay('boot.lino', { at: t, db, pitch: between(.7, .82) * p, low: 1700, fade: .045, hold: .01 })
    lay('boot.soil', { at: t, db: db - 4, pitch: between(.86, 1) * p, fade: .035 })
    lay('leather', { at: t + .004, db: db - 12, pitch: between(1, 1.2), high: 1500, length: .1, fade: .03 })
  },
  water({ lay, between }, t, db, p) {
    lay('splash', { take: [3, 4, 5, 6, 7], at: t, db, pitch: between(.84, 1) * p, fade: .1, hold: .03 })
    lay('boot.soil', { at: t, db: db - 9, pitch: between(.8, .94) * p, fade: .04 })
    lay('bubbles', { take: [2, 4, 5, 6], at: t + between(.015, .03), db: db - 5, pitch: between(.9, 1.1), fade: .05 })
  },
}

/** Concrete gives nothing back, and then a step is only its click. So a slab answers under it, grit lies where the click was, and the lift stays narrow. */
const dead = {
  under({ lay, tune, between }, slab, lift, grit, rise) {
    lay('slab', { take: [3], db: slab, pitch: between(.62, .84), high: 130, low: 900, fade: .05, hold: .02, rise })
    tune('bell', 290, .7, lift)
    lay('boot.gravel', { db: grit, pitch: between(.95, 1.15), high: 1500, length: .12, rise: .006, fade: .035 })
  },
  over: [5200, .71, -14], bite: [3500, 1.8],
  /** Seconds in which a foot that is put down takes the floor. A blow is there at once, and then even a soft step smacks. */
  rise: .01,
}

/** What a runner on its side leaves on a floor: [layer, take, level, speed, lowest, highest]. */
const skids = {
  concrete: [['gravelrun', 0, 0, 1.25, 200, 9000], ['scrape.steel', 2, -6, .62, 500, 7000]],
  tile: [['scrape.steel', 2, 0, .5, 300, 6000], ['leather', 0, -5, 1.1, 300, 8000]],
  iron: [['scrape.metal', 0, 0, .8, 160, 6000], ['scrape.steel', 3, -5, .6, 500, 8000]],
  grate: [['scrape.metal', 1, 0, 1.1, 200, 8000], ['chain', 2, -5, .9, 300, 8000]],
  stone: [['gravelrun', 0, 0, .9, 140, 7000], ['stonewalk', 0, 0, .9, 600, 11000]],
  sand: [['sand', 2, 0, .8, 200, 9000], ['gravelrun', 0, -6, 1.5, 500, 9000]],
  wood: [['leather', 1, 0, .7, 110, 6000], ['scrape.metal', 1, -5, .6, 140, 2600]],
  glass: [['scrape.steel', 0, 0, .7, 500, 9000], ['leather', 2, -3, 1.3, 400, 8000]],
  rubber: [['leather', 3, 0, .72, 130, 4200], ['cloth', 2, -3, .8, 120, 4000]],
  water: [['wade', 2, 0, .9, 130, 9000], ['splash', 2, -2, .9, 200, 9000]],
}

export function runner(add) {
  for (const [material, floor] of Object.entries(floors)) {
    const wet = material === 'water', dull = material === 'concrete'
    add('step.' + material, 'feet', 10, .4, dull ? -16.7 : -15.3, s => {
      const { lay, thump, between } = s
      const toe = between(.052, .088)
      thump({ db: blow[material] ?? 0, from: between(128, 146), to: between(68, 78), slide: .012, fade: between(.02, .026) })
      floor(s, 0, 0, 1)
      // The sole rolls over the plate at its tip: the same floor, later, lighter and a little brighter.
      floor(s, toe, between(-13, -9), between(1.12, 1.26))
      if (dull) dead.under(s, -1, 6.5, -4)
      s.tune('bell', ...(dull ? dead.bite : bite), (sharp[material] ?? 5) + (dull ? 6.8 : 1.5))
      // Steel studs under the sole. Small, but they carry the height and the direction of a step.
      lay('ratchet', { take: studs, db: dull ? -10 : -6, pitch: between(.84, 1), high: 2400, bell: [3600, 1, 8], fade: .01 })
      lay('ratchet', { take: studs, at: toe, db: dull ? -17 : -11, pitch: between(.94, 1.1), high: 2600, bell: [3600, 1, 6], fade: .008 })
      if (dull) s.tune('over', ...dead.over)
    }, 1.35)
    if (!wet) add(`step.${material}.soft`, 'feet', 5, .36, -17, s => {
      const { lay, between } = s
      // Weight is put down instead of dropped: no blow, more of the sole.
      const rise = dull ? dead.rise : 0
      floor(s, 0, -2, between(1.02, 1.1), rise)
      floor(s, between(.085, .115), -5, between(1.1, 1.2), rise)
      if (dull) dead.under(s, -1, 7, -6, rise)
      s.tune('bell', ...(dull ? dead.bite : bite), (sharp[material] ?? 5) + (material === 'grate' ? -2 : dull ? 8.2 : 4))
      lay('leather', { at: .01, db: -11, high: 300, length: .2, rise: .02, fade: .06 })
      lay('ratchet', { take: studs, db: dull ? -11 : -4, pitch: between(.84, 1), high: 2400, bell: [3600, 1, 8], fade: .01 })
      lay('ratchet', { take: studs, at: between(.085, .115), db: dull ? -17 : -9, pitch: between(.94, 1.1), high: 2600, bell: [3600, 1, 6], fade: .008 })
      if (dull) s.tune('over', ...dead.over)
    })
    add('land.' + material, 'feet', 5, .66, -13.5, s => {
      const { lay, thump, between } = s
      const other = between(.014, .03)
      thump({ db: -3, from: between(112, 124), to: 50, slide: .02, fade: .046 })
      floor(s, 0, 1, .82)
      floor(s, other, -2, .9)
      // The joints of the armour take the weight and push it back up.
      lay('exhaust', { take: [0, 4, 5], from: .006, at: .012, db: -11, pitch: 1.2, high: 120, rise: .008, fade: .05 })
      lay('sheet', { take: [3, 4, 5, 6], at: other, db: -13, pitch: between(.84, .96), fade: .04 })
      lay('coupler', { at: between(.1, .125), db: -16, pitch: .74 })
      lay('strap', { at: between(.13, .16), db: -17, pitch: .9, fade: .07, hold: .05 })
      if (!wet) lay('boot.gravel', { at: .05, db: -19, pitch: 1.1, high: 800, rise: .02, fade: .06 })
    }, 1.5)
    add('kick.' + material, 'feet', 4, .46, -15, s => {
      const { lay, thump, between } = s
      thump({ db: -5, from: 150, to: 66, slide: .014, fade: .03 })
      floor(s, 0, 1, .92)
      const [layer, take, , pitch, high, low] = skids[material][0]
      s.weave(layer, { take, at: .012, db: -9, pitch: pitch * 1.15, high, low, length: .2, grain: .05, rise: .01, fade: .05 })
      lay('swish', { take: [1, 2], from: .02, at: .02, db: -14, pitch: .8, fade: .06, hold: .05 })
    }, 1.4)
    function skid({ weave }, rest) {
      for (const [layer, take, db, pitch, high, low] of skids[material]) weave(layer, { take, db: db + (rest.db ?? 0), pitch, high, low, grain: .11, ...rest.time })
      weave('gravelrun', { take: 0, db: -3 + (rest.db ?? 0), pitch: .5, grain: .16, high: 60, low: 240, ...rest.time })
    }
    // The hip meets the floor. `grind` carries the slide on for as long as it lasts.
    add('slide.' + material, 'feet', 4, .62, -17.5, s => {
      const { lay, thump, between } = s
      thump({ db: -3, from: 120, to: 60, slide: .016, fade: .032 })
      floor(s, 0, -2, .86)
      lay('leather', { at: .01, db: -7, pitch: .84, fade: .08 })
      lay('coupler', { at: between(.03, .045), db: -12, pitch: .8 })
      skid(s, { db: -5, time: { at: .012, length: .55, rise: .03, hold: .08, fade: .12 } })
    }, 1.3)
    add('grind.' + material, 'feet', 1, 1.72, -22.5, s => { skid(s, { time: {} }); open(s, -4) }, 1.3, 'loose')
  }

  // Plates, buckles and cloth. Ten of them, so that two strides never sound the same.
  add('gear', 'detail', 10, .3, -23, ({ n, lay, between }) => {
    lay('strap', { pitch: between(.86, 1.05), fade: .07, hold: .03 })
    lay(n % 2 ? 'cloth' : 'leather', { at: between(0, .02), db: -4, pitch: between(.84, 1), high: 140, rise: .01, fade: .08, hold: .03 })
    if (n % 3 === 0) lay('chain', { at: between(.01, .05), db: -11, pitch: between(.9, 1.1), length: .12, fade: .03 })
    else lay('sheet', { take: list(3, 7), at: between(.005, .03), db: -11, pitch: between(1.1, 1.4), high: 250, fade: .03 })
    lay('small', { take: [1, 2], at: between(.05, .1), db: -18, pitch: between(.7, .9) })
  })
  add('gear.heavy', 'detail', 6, .5, -18.5, ({ lay, thump, between }) => {
    lay('sheet', { take: list(3, 7), pitch: between(.8, .95), fade: .05 })
    lay('coupler', { at: between(.008, .02), db: -6, pitch: between(.66, .8) })
    lay('leather', { at: .005, db: -4, pitch: .84, high: 130, fade: .09, hold: .04 })
    thump({ db: -5, from: 125, to: 66, slide: .014, fade: .03 })
    lay('strap', { at: between(.07, .1), db: -7, pitch: between(.84, 1) })
    lay('chain', { at: between(.06, .12), db: -12, pitch: .9, length: .2, fade: .06 })
  }, 1.3)
  add('jump', 'feet', 6, .36, -19.5, ({ lay, thump, air, tune, between }) => {
    lay('leather', { pitch: between(.9, 1.05), high: 140, fade: .06, hold: .03 })
    lay('boot.gravel', { take: [4, 5, 8, 9], from: .05, db: -4, pitch: between(1, 1.15), high: 500, length: .12, fade: .03 })
    thump({ db: -3, from: 76, to: 118, slide: .03, fade: .026, rise: .006 })
    lay('exhaust', { take: [0, 4], from: .01, at: .004, db: -9, pitch: 1.35, high: 200, rise: .006, fade: .03 })
    lay('strap', { at: between(.04, .07), db: -8, pitch: between(.94, 1.08) })
    air({ at: .02, db: -12, hz: 380, sweep: 1.8, q: .8, length: .22, rise: .45 })
    open({ tune }, -5)
  })
  // A ledge: gloves, chest plate, then the boots that follow.
  add('climb', 'feet', 4, .62, -18, ({ lay, thump, between }) => {
    lay('knuckle', { take: [6, 7], from: .004, pitch: between(.9, 1.05), fade: .025 })
    lay('leather', { at: .012, db: -3, pitch: .9, high: 140, fade: .1, hold: .06 })
    const over = between(.13, .17)
    lay('sheet', { take: list(3, 7), at: over, db: -5, pitch: between(.86, 1), fade: .05 })
    thump({ at: over, db: -6, from: 130, to: 70, slide: .012, fade: .026 })
    lay('boot.gravel', { at: over + .03, db: -7, pitch: 1.1, high: 400, fade: .07 })
    lay('strap', { at: over + between(.06, .09), db: -7 })
  })

  add('splash', 'feet', 8, .8, -14.5, ({ lay, thump, gas, between }) => {
    thump({ db: -2, from: between(118, 134), to: 52, slide: .022, fade: .05 })
    lay('splash', { take: [1, 3, 4, 5, 6], from: .004, pitch: between(.66, .78), fade: .13, hold: .05 })
    lay('splash', { take: [0, 2, 7], at: .012, db: -4, pitch: between(.78, .9), fade: .17, hold: .08 })
    gas({ at: .002, db: -6, bright: 4200, dark: 420, cool: .06, fade: .07 })
    lay('bubbles', { at: between(.09, .14), db: -11, pitch: between(.7, .85), fade: .12 })
    lay('bubbles', { at: between(.22, .3), db: -16, pitch: between(.86, 1), fade: .1 })
  }, 1.4)
  add('wade', 'feet', 8, .72, -18.5, ({ lay, thump, between }) => {
    lay('splash', { take: [3, 4, 5, 6], db: -3, pitch: between(.72, .84), fade: .07 })
    lay('wade', { take: [0, 1, 2, 5, 8, 9], at: .012, pitch: between(.8, .94), fade: .16, hold: .12 })
    thump({ db: -5, from: 112, to: 62, slide: .016, fade: .032 })
    lay('bubbles', { at: between(.1, .2), db: -13, pitch: between(.84, 1), fade: .09 })
  })
  add('swim', 'feet', 7, .9, -18.5, ({ lay, air, between }) => {
    lay('wade', { take: [3, 4, 6, 7, 10], pitch: between(.66, .78), rise: .04, fade: .22, hold: .25 })
    air({ db: -3, hz: 150, sweep: 1.8, q: .9, length: .6, rise: .35 })
    lay('bubbles', { at: between(.15, .25), db: -8, pitch: between(.7, .84), fade: .14 })
    lay('bubbles', { at: between(.35, .45), db: -11, pitch: between(.84, .98), fade: .12 })
  })
  add('emerge', 'feet', 4, 1.1, -17, ({ lay, between }) => {
    lay('splash', { take: [1, 3, 4], pitch: between(.84, .96), rise: .01, fade: .1 })
    lay('pour', { from: between(0, .3), at: .01, db: -5, pitch: between(.9, 1.04), rise: .03, fade: .26, hold: .15 })
    lay('leather', { at: .04, db: -12, pitch: .84, fade: .09 })
  })
  add('rush', 'bed', 1, 3.2, -24, ({ weave, ride }) => {
    weave('exhaust', { take: 2, grain: .13, pitch: .5, high: 60, low: 700 })
    weave('steam', { db: -8, grain: .3, pitch: .3, low: 2600 })
    weave('cloth', { take: 2, db: -9, grain: .07, pitch: .7, low: 2200 })
    ride(t => .82 + .18 * Math.sin(2 * Math.PI * t / 3.2 * 3) * Math.sin(2 * Math.PI * t / 3.2 * 2))
  }, 1.2, true)

  for (const [id, seconds, level] of [['death', 1.3, -15], ['spawn', 1.05, -20]]) {
    add(id, 'body', 4, seconds, level, ({ lay, thump, gas, air, between }) => {
      if (id === 'spawn') {
        lay('steam', { from: between(.05, .3), pitch: .8, db: -4, length: .7, rise: .16, fade: .12, hold: .22, low: 7000 })
        air({ db: -4, hz: 190, sweep: 2.4, q: 1, length: .5, rise: .7 })
        lay('slam', { take: [0, 2], from: .03, at: .46, db: 1, pitch: .8, fade: .06 })
        lay('coupler', { at: .5, db: -6, pitch: .66 })
        return
      }
      // The press gives up its gas, then the armour comes down in two heaps.
      lay('exhaust', { take: [1, 3, 5, 6], from: .006, pitch: between(.66, .74), fade: .12, hold: .05 })
      lay('knuckle', { take: [6, 7], from: .004, db: 2, pitch: .56, fade: .04 })
      thump({ db: -2, from: 120, to: 46, slide: .03, fade: .07 })
      gas({ at: .01, db: -8, bright: 3000, dark: 260, cool: .1, fade: .16 })
      const down = between(.3, .36)
      for (const [t, db] of [[down, -4], [down + between(.09, .14), -9]]) {
        lay('sheet', { take: list(3, 7), at: t, db, pitch: between(.62, .76), fade: .09 })
        lay('boot.soil', { at: t, db, pitch: .66 })
        lay('chain', { at: t + .01, db: db - 7, pitch: .84, fade: .08 })
        thump({ at: t, db: db - 2, from: 110, to: 52, slide: .02, fade: .05 })
      }
    }, 1.4)
  }
}
