// What the tools do to the world: blasts, things in flight, hits on every material, and the Ram.
const clacks = [3, 4, 5, 6, 7, 8, 9, 10]
const snaps = [0, 1, 2, 3, 4, 5]

/** What a hit sets free from a material. `size` 1 is a rivet, 1.6 a slug or the rod of the Plumbline. */
const materials = {
  concrete({ lay, between }, size, loose) {
    lay('slab', { take: [3, 0, 2], pitch: between(.95, 1.15) / size, db: -1, fade: .03 * size })
    lay('stone', { at: .002, db: -4, pitch: between(.72, .85) / size, high: 180, fade: .035 * size })
    lay('chips', { at: .003, db: -12, pitch: between(.5, .62) })
    lay('crumble', { take: [1, 2, 3, 5], at: .022, db: -14 + loose, pitch: between(.85, 1.05) / size, rise: .01, fade: .07 * size })
  },
  tile({ lay, between }, size, loose) {
    lay('stone', { take: [4, 5, 1], pitch: between(.95, 1.1) / size, db: 0, fade: .03 * size })
    lay('glass', { take: [1, 2, 3], at: .003, db: -8, pitch: between(.68, .8) / size, fade: .05 * size })
    lay('slab', { take: [3, 2], db: -5, pitch: 1.1 / size, fade: .03 })
    for (let i = 0; i < 3; i++) lay('chips', { at: between(.03, .16), db: -19 + loose - i * 2, pitch: between(.36, .5) })
  },
  iron({ lay, between }, size, loose) {
    lay('steel', { take: [3, 6, 4, 0], pitch: between(.84, .98) / size, db: 0, fade: .06 * size })
    lay('plate', { take: [3, 4, 5, 6, 7, 8], at: .001, db: -5, pitch: between(.58, .72) / size, fade: .085 * size })
    lay('sheet', { take: [3, 5, 7], at: .001, db: -8, pitch: between(.8, .95) / size, fade: .07 * size })
    lay('small', { take: [1, 2], at: between(.05, .09), db: -22 + loose, pitch: .8 })
  },
  grate({ lay, between }, size, loose) {
    lay('sheet', { take: [3, 4, 6, 2], pitch: between(.95, 1.15) / size, db: 0, high: 160, fade: .07 * size })
    lay('plate', { take: [8, 9, 10, 0], at: .002, db: -5, pitch: between(.86, 1.02) / size, fade: .06 * size })
    lay('chain', { take: [0, 1, 2], at: .012, db: -10 + loose, pitch: between(.8, .95), fade: .07 })
    lay('coupler', { at: between(.034, .05), db: -11, pitch: .9 })
  },
  stone({ lay, between }, size, loose) {
    lay('stone', { take: [0, 2, 6, 4], pitch: between(.78, .9) / size, db: 0, fade: .05 * size })
    lay('slab', { take: [2, 3, 0], at: .001, db: -2, pitch: between(.84, .96) / size, fade: .04 * size })
    lay('crumble', { take: [0, 2, 4], at: .018, db: -12 + loose, pitch: between(.72, .84) / size, rise: .008, fade: .085 * size })
  },
  sand({ lay, gas, between }, size, loose) {
    lay('sand', { pitch: between(.8, .95) / size, db: -1, fade: .05 * size })
    lay('boot.soil', { at: .001, db: -2, pitch: between(.82, .95) / size, fade: .04 })
    gas({ at: .003, db: -5, bright: 3600, dark: 420, cool: .05, fade: .045 * size, rise: .004 })
    lay('boot.gravel', { at: .03, db: -15 + loose, pitch: 1.2, rise: .012, fade: .07 })
  },
  wood({ lay, between }, size, loose) {
    lay('wood', { take: [0, 1, 2, 3], pitch: between(.84, 1) / size, db: 0, fade: .05 * size })
    lay('wood', { take: [4, 5], at: .001, db: -5, pitch: between(.72, .9) / size, fade: .04 })
    lay('ratchet', { take: [0, 1, 2], at: .004, db: -10, pitch: between(.42, .52) })
    lay('crumble', { take: [2], at: .03, db: -19 + loose, pitch: 1.3, fade: .05 })
  },
  glass({ lay, between }, size, loose) {
    lay('glass', { take: [1, 2, 3, 0], pitch: between(.86, 1) / size, db: 0, fade: .07 * size })
    lay('stone', { take: [5, 4], db: -3, pitch: 1.15 / size, fade: .018 })
    lay('glass', { take: [4, 5, 6], at: .02, db: -9 + loose, pitch: between(.95, 1.1), fade: .1 * size })
    for (let i = 0; i < 2; i++) lay('chips', { at: between(.05, .2), db: -17, pitch: between(.6, .8) })
  },
  rubber({ lay, between }, size, loose) {
    lay('knuckle', { take: [6, 7], from: .004, pitch: between(.72, .84) / size, db: 0, low: 1500, fade: .03 * size })
    lay('boot.lino', { at: .001, db: -5, pitch: between(.66, .78) / size, low: 2400, fade: .04 })
    lay('strap', { at: .004, db: -13 + loose, pitch: .8, low: 3000, fade: .03 })
  },
}

/** Steps, 3.6 kHz, and hit confirmations, 2.4 kHz, have to come through. This is also where loud sounds hurt. */
export function open({ tune }, db) {
  tune('bell', 3500, 1, db)
  tune('bell', 2400, 1.4, db * .6)
}

export function impacts(add) {
  for (const [material, free] of Object.entries(materials)) {
    const soft = material === 'sand' || material === 'rubber'
    add('impact.' + material, 'impact', 6, .46, -16.5, s => {
      const { lay, thump, between } = s
      lay('knuckle', { take: snaps, db: soft ? -8 : -3, pitch: between(.7, .85), high: 150, length: .03, fade: .004 })
      thump({ db: -7, from: between(205, 235), to: 88, slide: .009, fade: .018, rise: .0008 })
      free(s, 1, 0)
      open(s, material === 'iron' ? -11 : material === 'grate' ? -8 : -4)
    }, 1.4)
    // A slug, or the rod of the Plumbline: the wall gives way and pieces come down.
    add('breach.' + material, 'impact', 3, .95, -12.5, s => {
      const { lay, thump, gas, between } = s
      lay('knuckle', { take: snaps, db: 1, pitch: between(.5, .6), high: 90, length: .05, fade: .006 })
      lay('shotgun', { take: [3, 5, 7], db: -4, pitch: between(.6, .7), low: soft ? 1400 : 3800, swell: .2, fade: .05 })
      thump({ db: -6, from: 130, to: 52, slide: .02, fade: .045 })
      gas({ at: .006, db: -12, bright: 3000, dark: 300, cool: .05, fade: .07 })
      free(s, 1.45, 6)
      open(s, -6)
    }, 1.5)
  }

  // A shot that passes the head: the small shock of something faster than sound, then the torn air.
  add('miss.rivet', 'flight', 6, .24, -20, ({ lay, air, between }) => {
    lay('rifle', { take: [0, 1, 2, 3], from: .0045, pitch: between(1.7, 2), high: 1500, fade: .004, length: .02 })
    air({ at: .002, db: -10, hz: between(4600, 5400), sweep: .3, q: 3, length: .15, rise: .06, curve: 1.4 })
    air({ at: .002, db: -12, hz: 900, sweep: .5, q: 1, length: .1, rise: .08 })
  }, 2.8)
  add('miss.rail', 'flight', 4, .55, -15, ({ lay, air, thump, between }) => {
    lay('rifle', { take: [10, 11, 12], pitch: between(1.1, 1.25), high: 500, fade: .01 })
    thump({ db: -7, from: 190, to: 74, slide: .014, fade: .03 })
    air({ at: .003, db: -11, hz: between(3800, 4400), sweep: .14, q: 2.4, length: .42, rise: .04, curve: 1.6 })
    air({ at: .003, db: -10, hz: 520, sweep: .4, q: .9, length: .32, rise: .06 })
  }, 1.7)

  const blasts = {
    // A shell full of gas that tears open against a wall.
    slug: { level: -9.2, size: 1, crack: [4, 5, 10], metal: -7, loose: -11 },
    // A canister thrown by hand. The biggest of them, with the lowest push.
    charge: { level: -9.5, size: 1.16, crack: [6, 7, 10], metal: -12, loose: -9 },
    // One hot rivet: small, dry and bright.
    rivet: { level: -13.5, size: .66, crack: [6, 7, 11, 5, 9], metal: -10, loose: -15 },
  }
  for (const [kind, { level, size, crack, metal, loose }] of Object.entries(blasts)) {
    const long = kind === 'rivet' ? .9 : 1.7
    add('explode.' + kind, 'blast', 5, long, level, s => {
      const { lay, thump, gas, between } = s
      const p = between(.94, 1.06) / size
      lay('rifle', { take: crack, db: 4, pitch: .74 * p, high: 120, fade: .014 })
      lay('shotgun', { take: [3, 4, 5, 6, 7, 8], at: .001, db: 2, pitch: .6 * p, swell: .3, fade: .13 * size, hold: .03 })
      lay('burst', { from: .02, at: .004, db: -4, pitch: between(.72, .84) / size, fade: .16 * size, hold: .03, rise: .003 })
      lay('whoomp', { take: [0, 1, 2], at: .006, db: -5, pitch: .8 * p, fade: .16 * size, hold: .05, rise: .004 })
      thump({ at: .001, db: -3, from: 110 * p, to: 42 / size ** .6, slide: .04, fade: .085 * size, drive: 2 })
      gas({ at: .01, db: -7, bright: 4200, dark: 200 / size, cool: .09, fade: .16 * size })
      lay('sheet', { take: [0, 1, 2], at: .002, db: metal, pitch: .74 * p, fade: .08 })
      if (kind === 'slug') lay('anvil', { take: [0, 1, 2], at: .002, db: -15, pitch: .5, fade: .07 })
      const pieces = kind === 'rivet' ? 2 : 5
      for (let i = 0; i < pieces; i++) {
        const t = between(.06, .12) + i * between(.06, .11)
        lay(['crumble', 'stone', 'slab', 'small'][i % 4], { at: t, db: loose - i * 2.2, pitch: between(.7, 1), high: 200, rise: .003, fade: .07 })
      }
      if (kind !== 'rivet') lay('gravelrun', { take: 0, from: between(.2, 1.5), at: .18, db: loose - 6, length: .9, rise: .12, fade: .2, hold: .1, high: 250 })
      open(s, -6)
    }, 1.9)
    add(`explode.${kind}.far`, 'blast', kind === 'rivet' ? 3 : 4, long + .1, level - 1, ({ lay, thump, gas, between }) => {
      const p = between(.94, 1.06) / size
      lay('shotgun', { take: [3, 4, 5, 6, 7, 8], db: 0, pitch: .5 * p, swell: .4, low: 1500, fade: .17 * size, hold: .03 })
      lay('rifle', { take: [8, 9, 10, 4], at: between(.002, .008), db: 1, pitch: .46 * p, swell: .4, low: 1300 })
      lay('burst', { from: .02, at: .006, db: -1, pitch: between(.6, .72) / size, low: 1400, fade: .2 * size, rise: .004 })
      lay('whoomp', { take: [0, 1, 2], at: .008, db: -4, pitch: .7 * p, fade: .2 * size, hold: .05, rise: .008 })
      thump({ db: -4, from: 92 * p, to: 40 / size ** .6, slide: .05, fade: .11 * size, rise: .004, drive: 2 })
      gas({ at: .03, db: -7, bright: 900, dark: 130 / size, cool: .14, fade: .22 * size })
    }, 1.5)
  }

  // Things in flight. What turns beats, what burns hisses, what is heavy pushes air.
  const turn = (ride, hz, depth) => ride(t => 1 - depth + depth * (.5 + .5 * Math.sin(2 * Math.PI * hz * t)) ** 2)
  add('fly.charge', 'flight', 1, 1.5, -20, ({ weave, lay, ride, tune }) => {
    weave('exhaust', { take: 2, pitch: .9, grain: .06, high: 120, low: 2200 })
    weave('steam', { db: -9, grain: .2, pitch: .8, low: 4200 })
    turn(ride, 6, .7)
    for (let i = 0; i < 9; i++) lay('ratchet', { take: clacks, at: i / 6, db: -3 - i % 3, pitch: .66 })
    open({ tune }, -7)
  }, 1.2, true)
  add('fly.rivet', 'flight', 1, 1.5, -19, ({ weave, ride, tune }) => {
    weave('steam', { grain: .25, pitch: 1.05, high: 2600 })
    weave('weld', { db: -6, grain: .03, pitch: .9, high: 900 })
    weave('whoomp', { db: -6, grain: .05, pitch: 1.5, low: 900 })
    turn(ride, 14, .35)
    open({ tune }, -7)
  }, 1.2, true)
  add('fly.slug', 'flight', 1, 1.5, -18, ({ weave, ride }) => {
    weave('exhaust', { take: 2, grain: .07, pitch: .55, low: 1200 })
    weave('wade', { take: 2, db: -9, grain: .12, pitch: .6, high: 90, low: 900 })
    weave('steam', { db: -7, grain: .2, pitch: .42, low: 3800 })
    turn(ride, 22, .4)
  }, 1.3, true)
  add('fly.puck', 'flight', 1, 1.5, -19, ({ weave, ride, tune }) => {
    weave('exhaust', { take: 2, grain: .06, pitch: 1.9, high: 300 })
    weave('scrape.steel', { take: 1, db: -8, grain: .07, pitch: 1.1, high: 400, low: 5000 })
    tune('bell', 1250, 1.2, 4)
    turn(ride, 18, .8)
  }, 1.2, true)
  add('fly.fragment', 'flight', 1, 1.5, -20, ({ weave, ride, tune }) => {
    weave('steam', { grain: .08, pitch: 1.4, high: 1800 })
    weave('exhaust', { take: 2, db: -5, grain: .04, pitch: 2.6, high: 900 })
    turn(ride, 32, .7)
    open({ tune }, -5)
  }, 1.2, true)

  // Each rebound has the weight of the thing itself. events.ts adds the floor it meets.
  add('bounce.charge', 'impact', 5, .42, -17, ({ lay, thump, between }) => {
    lay('barrel', { take: [0, 1, 2, 3], pitch: between(1.3, 1.45), fade: .05 })
    lay('coupler', { db: -5, pitch: between(.66, .74), length: .08 })
    thump({ db: -6, from: 190, to: 96, slide: .01, fade: .022 })
    lay('ratchet', { take: clacks, at: between(.03, .05), db: -11, pitch: .8 })
  })
  add('bounce.puck', 'impact', 5, .46, -16, ({ lay, thump, between }) => {
    lay('plate', { take: [3, 4, 5, 6, 7], pitch: between(.95, 1.08), fade: .07 })
    lay('steel', { take: [3, 0], db: -2, pitch: between(.9, 1.05), fade: .05 })
    thump({ db: -6, from: 210, to: 105, slide: .01, fade: .02 })
  })
  add('throw', 'detail', 5, .38, -19, ({ lay, air, between }) => {
    lay('ratchet', { take: clacks, pitch: between(.9, 1) })
    lay('strap', { at: .004, db: -6, length: .12, fade: .03 })
    lay('swish', { take: [0, 1, 2], from: .012, at: .012, db: -1, pitch: between(.72, .8), high: 110, fade: .07, hold: .07 })
    air({ at: .03, db: -6, hz: 420, sweep: 1.9, q: .9, length: .2, rise: .5 })
  })

  // The Ram is a press on an arm: gas drives it out, it meets something, and a pawl takes it back.
  const meets = {
    air({ lay, air, between }) {
      lay('swish', { take: [1, 2], from: .03, at: .004, db: -4, pitch: between(.6, .68), fade: .08, hold: .04 })
      air({ at: .008, db: -4, hz: 700, sweep: .35, q: .8, length: .26, rise: .14 })
    },
    surface({ lay, thump, between }) {
      lay('knuckle', { take: snaps, at: .014, db: 3, pitch: .5, high: 80, length: .05, fade: .006 })
      lay('slab', { take: [0, 2, 1], at: .014, db: 2, pitch: between(.62, .7), fade: .07 })
      lay('slam', { take: [0, 2], from: .038, at: .014, db: 0, pitch: between(.7, .78), fade: .07 })
      thump({ at: .014, db: -2, from: 125, to: 48, slide: .022, fade: .06 })
      lay('crumble', { take: [2, 3, 4], at: .05, db: -15, pitch: .84, rise: .01, fade: .08 })
    },
    runner({ lay, thump, between }) {
      lay('knuckle', { take: [6, 7], from: .004, at: .012, db: 4, pitch: between(.56, .62), fade: .035 })
      lay('sheet', { take: [3, 4, 5], at: .012, db: -3, pitch: between(.66, .74), fade: .05 })
      lay('plate', { take: [8, 9, 10], at: .013, db: -9, pitch: .6, fade: .035 })
      thump({ at: .012, db: -1, from: 135, to: 54, slide: .018, fade: .05 })
      lay('strap', { at: .03, db: -9, pitch: .8, length: .2, fade: .05 })
      lay('coupler', { at: between(.07, .085), db: -12, pitch: .8 })
    },
    projectile({ lay, thump, between }) {
      lay('steel', { take: [3, 0, 5], at: .01, db: 4, pitch: between(.8, .9), fade: .06 })
      lay('anvil', { take: [0, 1, 2], at: .01, db: -3, pitch: between(.86, .94), fade: .1 })
      thump({ at: .01, db: -4, from: 170, to: 70, slide: .014, fade: .035 })
    },
    target({ lay, thump, between }) {
      lay('slam', { take: [0, 1, 2], from: .018, at: .012, db: 2, pitch: between(.72, .8), fade: .08 })
      lay('barrel', { take: [4, 5, 6], from: .006, at: .012, db: -2, pitch: .74, fade: .08 })
      thump({ at: .014, db: -3, from: 120, to: 52, slide: .02, fade: .05 })
      for (let i = 0; i < 4; i++) lay('coupler', { at: .07 + i * between(.044, .05), db: -5 - i * 2, pitch: .62 + i * .04, length: .08 })
    },
  }
  for (const [kind, meet] of Object.entries(meets)) {
    add('ram.' + kind, 'tool', 5, .8, kind === 'air' ? -15 : -12, s => {
      const { lay, gas, thump, between } = s
      lay('exhaust', { take: [1, 2, 3, 6, 7, 8], from: .007, db: -1, pitch: between(.95, 1.08), fade: .07, hold: .03 })
      lay('coupler', { db: -7, pitch: .7, length: .06 })
      thump({ db: -5, from: 150, to: 62, slide: .016, fade: .034 })
      gas({ at: .004, db: -6, bright: 5200, dark: 360, cool: .04, fade: .07 })
      meet(s)
      lay('steam', { from: between(.05, .5), at: .12, db: -20, pitch: .9, length: .35, rise: .04, fade: .08 })
      lay('ratchet', { take: clacks, at: between(.27, .29), db: -15, pitch: .6 })
      lay('coupler', { at: between(.34, .36), db: -16, pitch: .62, length: .09 })
      open(s, -4)
    }, 1.5)
  }
  add('ram.ready', 'body', 4, .34, -19.5, ({ lay, thump, tune, between }) => {
    lay('steam', { from: between(.05, .5), db: -9, length: .06, rise: .02, fade: .03, low: 6000 })
    lay('coupler', { at: .045, pitch: between(.58, .64), length: .1 })
    thump({ at: .045, db: -4, from: 140, to: 76, slide: .012, fade: .026 })
    lay('ratchet', { take: clacks, at: between(.1, .11), db: -8, pitch: .78 })
    // Steel on steel, where the guns are thin: you hear that the Ram is back without looking.
    lay('barrel', { take: [0, 1, 2], at: .045, db: 3, pitch: between(.78, .84), fade: .05 })
    tune('bell', 600, .8, 7)
  })
}
