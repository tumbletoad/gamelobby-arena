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

  // What comes down heavily: the floor answers with its depth, not with the chips that a rivet tears out of it.
  const floors = {
    concrete({ lay, between }) {
      lay('slab', { take: [0, 2, 1], pitch: between(.74, .84), fade: .045 })
      lay('stone', { take: [2, 3, 6], at: .001, db: -5, pitch: between(.56, .64), high: 140, fade: .03 })
      lay('crumble', { take: [1, 2, 3], at: .018, db: -17, pitch: .9, rise: .008, fade: .05 })
    },
    tile({ lay, between }) {
      lay('slab', { take: [3, 2], db: -1, pitch: between(.92, 1.02), fade: .035 })
      lay('stone', { take: [4, 5, 1], db: -3, pitch: between(.78, .88), fade: .035 })
      lay('glass', { take: [1, 2, 3], at: .002, db: -11, pitch: between(.55, .64), fade: .05 })
    },
    iron({ lay, between }) {
      lay('plate', { take: [3, 4, 5, 6, 7], pitch: between(.46, .54), fade: .12 })
      lay('sheet', { take: [3, 5, 7], db: -3, pitch: between(.62, .7), fade: .1 })
      lay('barrel', { take: [4, 5, 6], at: .001, db: -7, pitch: between(.6, .66), fade: .09 })
    },
    grate({ lay, between }) {
      lay('sheet', { take: [3, 4, 6, 2], pitch: between(.78, .88), high: 140, fade: .07 })
      lay('plate', { take: [8, 9, 10], at: .001, db: -4, pitch: between(.66, .76), fade: .06 })
      for (let i = 0; i < 3; i++) lay('small', { take: [1, 2, 6], at: between(.03, .05) + i * .035, db: -14 - 3 * i, pitch: between(.7, .85), fade: .02 })
    },
    stone({ lay, between }) {
      lay('slab', { take: [2, 0, 1], pitch: between(.6, .68), fade: .05 })
      lay('stone', { take: [3, 6, 2], at: .001, db: -3, pitch: between(.48, .56), high: 110, fade: .04 })
    },
    sand({ lay, between }) {
      lay('tube', { db: -3, pitch: between(.66, .74), low: 700, fade: .03 })
      lay('sand', { at: .002, db: -5, pitch: between(.72, .84), rise: .003, fade: .06 })
    },
    wood({ lay, between }) {
      lay('wood', { pitch: between(.6, .7), fade: .06 })
      lay('slam', { take: [0, 2], from: .038, db: -8, pitch: .95, low: 1600, fade: .05 })
    },
    glass({ lay, between }) {
      lay('glass', { take: [1, 2, 3], pitch: between(.5, .58), fade: .07 })
      lay('slab', { take: [3, 2], db: -3, pitch: between(1, 1.12), fade: .03 })
    },
    rubber({ lay, between }) {
      lay('tube', { pitch: between(.78, .88), low: 1300, fade: .035 })
      lay('leather', { at: .002, db: -11, pitch: .8, high: 130, fade: .04 })
    },
  }
  for (const [material, answer] of Object.entries(floors)) add('knock.' + material, 'impact', 4, .36, -17.5, s => {
    answer(s)
    s.thump({ db: -5, from: 165, to: 78, slide: .012, fade: .026 })
  })

  // Each rebound has the weight of the thing itself. events.ts adds the floor it meets, and how hard.
  add('bounce.charge', 'impact', 5, .42, -18.5, ({ lay, between }) => {
    lay('barrel', { take: [0, 1, 2, 3], pitch: between(1.3, 1.45), fade: .05 })
    lay('tube', { db: -2, pitch: between(1.05, 1.2), fade: .07 })
    lay('coupler', { db: -5, pitch: between(.66, .74), length: .08 })
    lay('ratchet', { take: clacks, at: between(.03, .05), db: -11, pitch: .8 })
  })
  // The last of them barely leave the ground: less edge, and the pin inside rattles.
  add('bounce.charge.soft', 'impact', 5, .24, -18.5, ({ lay, between }) => {
    lay('tube', { pitch: between(1.3, 1.5), low: 2400, fade: .035 })
    lay('barrel', { take: [0, 1, 2, 3], db: -6, pitch: between(1.45, 1.6), low: 2400, fade: .03 })
    lay('small', { take: [1, 2, 6], at: between(.008, .016), db: -13, pitch: between(.85, 1), fade: .015 })
  })
  add('bounce.puck', 'impact', 5, .46, -18, ({ lay, thump, between }) => {
    lay('plate', { take: [3, 4, 5, 6, 7], pitch: between(.95, 1.08), fade: .07 })
    lay('steel', { take: [3, 0], db: -2, pitch: between(.9, 1.05), fade: .05 })
    thump({ db: -6, from: 210, to: 105, slide: .01, fade: .02 })
  })
  // Pellets of the Breaker, one, some, or most of a shot. They meet a wall in one moment, so many are one sound with more body and not many clicks.
  for (const [n, { more, spread, level, long }] of [
    { more: 0, spread: 0, level: -22, long: .2 }, { more: 2, spread: .018, level: -20, long: .26 }, { more: 4, spread: .034, level: -18.5, long: .32 },
  ].entries()) {
    add('bounce.fragment.' + (n + 1), 'impact', 5, long, level, ({ lay, thump, air, between }) => {
      lay('shell', { pitch: between(.62, .74), fade: .03 })
      lay('steel', { take: [4, 6, 0], db: -5 + n, pitch: between(1.5, 1.7) - .2 * n, fade: .022 })
      for (let i = 0; i < more; i++) lay('shell', { at: between(.002, spread), db: -3 - i, pitch: between(.55, .8), fade: .025 })
      if (n) lay('shells', { db: -9 + 2 * n, pitch: between(.62, .72), fade: .03 * n })
      if (n) thump({ db: -12 + 4 * n, from: 240, to: 110, slide: .008, fade: .01 + .006 * n })
      // It flies on, hot and no longer round.
      air({ at: .004, db: -13, hz: between(3400, 4300), sweep: .45, q: 7, length: .14 + .04 * n, rise: .1, curve: 1.3 })
    })
    add('impact.fragment.' + (n + 1), 'impact', 5, long - .05, level, ({ lay, thump, between }) => {
      lay('knuckle', { take: snaps, pitch: between(1.1, 1.3) - .15 * n, high: 200, length: .03, fade: .006 })
      lay('shell', { db: -5, pitch: between(.5, .58), low: 5200, fade: .012 })
      for (let i = 0; i < more; i++) lay('chips', { at: between(.002, spread), db: -5 - i, pitch: between(.7, .95), fade: .02 })
      if (n) lay('crumble', { take: [1, 2, 3, 5], at: .006, db: -14 + 3 * n, pitch: between(1, 1.2), rise: .006, fade: .03 * n })
      if (n) thump({ db: -11 + 4 * n, from: 220, to: 100, slide: .008, fade: .01 + .006 * n })
    })
  }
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
  // The blow of a charge, in three weights. From one to the next it goes deeper, more of the machine is in it, and it takes longer to die down.
  // The engine fills the steps between them with a little level and speed.
  const weights = [
    { p: 1.2, fade: .55, db: 0, long: .5 },
    { p: 1, fade: 1, db: 2.5, long: .8 },
    { p: .8, fade: 1.7, db: 5, long: 1.3 },
  ]
  const blows = {
    air: [-19.5, ({ lay, air, between }, { p, fade }) => {
      lay('swish', { take: [1, 2], from: .03, at: .004, db: -3, pitch: between(.62, .7) * p, fade: .08 * fade, hold: .03 * fade })
      air({ at: .008, db: -4, hz: 760 * p, sweep: .35, q: .8, length: .24 * fade, rise: .14 })
    }],
    surface: [-16.5, ({ lay, between }, { p, fade }, n) => {
      lay('knuckle', { take: snaps, at: .012, db: 3, pitch: .58 * p, high: 80, length: .05, fade: .006 })
      lay('slab', { take: [0, 2, 1], at: .012, db: 2, pitch: between(.66, .74) * p, fade: .05 * fade })
      if (n) lay('slam', { take: [0, 2], from: .038, at: .012, db: n - 1, pitch: between(.72, .8) * p, fade: .07 * fade })
      if (n) lay('crumble', { take: [2, 3, 4], at: .05, db: -19 + 4 * n, pitch: .9 * p, rise: .01, fade: .08 * fade })
      if (n > 1) lay('stone', { take: [2, 3, 6], at: between(.16, .24), db: -14, pitch: .8, fade: .09 })
    }],
    runner: [-16, ({ lay, between }, { p, fade }, n) => {
      lay('knuckle', { take: [6, 7], from: .004, at: .011, db: 4, pitch: between(.58, .64) * p, fade: .035 * fade })
      lay('sheet', { take: [3, 4, 5], at: .011, db: -3, pitch: between(.68, .76) * p, fade: .05 * fade })
      if (n) lay('plate', { take: [8, 9, 10], at: .012, db: -12 + 2 * n, pitch: .62 * p, fade: .04 * fade })
      if (n > 1) lay('slam', { take: [0, 2, 1], from: .03, at: .011, db: -1, pitch: between(.56, .62), fade: .1 })
      lay('strap', { at: .03, db: -9, pitch: .8, length: .2, fade: .05 })
      if (n) lay('coupler', { at: between(.07, .085), db: -12, pitch: .8 * p })
    }],
    projectile: [-16, ({ lay, between }, { p, fade }) => {
      lay('steel', { take: [3, 0, 5], at: .01, db: 4, pitch: between(.84, .94) * p, fade: .06 * fade })
      lay('anvil', { take: [0, 1, 2], at: .01, db: -3, pitch: between(.9, .98) * p, fade: .1 * fade })
    }],
  }
  for (const [kind, [level, meet]] of Object.entries(blows)) for (const [n, w] of weights.entries()) {
    add('ram.' + kind + '.' + (n + 1), 'tool', 4, w.long, level + w.db, s => {
      const { lay, gas, thump, weave, between } = s, { p, fade } = w, met = kind === 'air' ? -5 : -1
      lay('exhaust', { take: [1, 2, 3, 6, 7, 8], from: .007, db: -3 + n, pitch: between(.97, 1.09) * p, fade: .06 * fade, hold: .016 * fade })
      lay('coupler', { db: -7, pitch: .74 * p, length: .06 })
      thump({ at: kind === 'air' ? 0 : .011, db: met - 3 + 1.5 * n, from: 150 * p, to: 60 * p, slide: .018 * fade, fade: .04 * fade })
      gas({ at: .004, db: -8 + n, bright: 5400 * p, dark: 360 * p, cool: .03 * fade, fade: .055 * fade })
      if (n) lay('whoomp', { take: [0, 1, 2], at: .004, db: -9 + 3 * n, pitch: between(.78, .86) * p, fade: .07 * fade, rise: .003 })
      // The push of a full one rolls on through the air.
      if (n > 1) lay('burst', { at: .01, db: -4, pitch: between(.7, .78), low: 900, fade: .17, hold: .05, rise: .004 })
      meet(s, w, n)
      // The further the arm flew, the longer the pawl takes to fetch it.
      if (n) weave('steam', { at: .13, length: .2 * fade, grain: .06, pitch: .85, rise: .03, fade: .08 * fade, db: -20, low: 5000 })
      for (let i = 0, t = .1 + .14 * fade; i < n + 1; i++, t += .07) lay('ratchet', { take: clacks, at: t, db: -15, pitch: .64 - .03 * i })
      if (n) lay('coupler', { at: .14 + .28 * fade, db: -16, pitch: .66 * p, length: .09 })
      open(s, -4)
    }, 1.5)
  }
  // What the field sends back never touches anything. The air itself gives way and springs back: the push goes up in pitch where that of a wall goes down.
  for (const [n, w] of weights.entries()) {
    add('ram.caught.' + (n + 1), 'tool', 4, .34 + .2 * n, -17 + w.db, ({ lay, thump, air, gas, weave, tune, between }) => {
      const { p, fade } = w
      thump({ db: 1, from: 62 * p, to: 210 * p, slide: .035 * fade, fade: .04 * fade, rise: .004, drive: 2 })
      weave('mains', { take: 0, length: .16 * fade, grain: .03, pitch: between(1.9, 2.1) * p, rise: .002, fade: .05 * fade, db: 1, high: 160, low: 3800 })
      lay('whoomp', { take: [0, 1, 2], db: -2, pitch: between(1.3, 1.45) * p, fade: .05 * fade, rise: .003 })
      weave('weld', { length: .1 * fade, grain: .012, pitch: 1.1 * p, rise: .002, fade: .03 * fade, db: -5, high: 700 })
      air({ at: .01, db: 0, hz: 330 * p, sweep: 4.5, q: 2.2, length: .2 * fade, rise: .25 })
      gas({ at: .002, db: -9, bright: 7000, dark: 1200, cool: .05 * fade, fade: .05 * fade })
      if (n > 1) lay('burst', { at: .006, db: -6, pitch: 1, low: 700, fade: .12, rise: .006 })
      tune('bell', 2400, 1.4, -3)
    }, 1.5)
  }
  // The gas that gathers when the arm is drawn back for a finish: it climbs, the pawl runs over its teeth faster and faster, and the last one holds where the blow begins.
  function gather({ lay, air, between }, from, to, db = 0) {
    const speed = between(.95, 1.05), length = to - from
    lay('steam', { at: from, from: between(.05, .5), length, pitch: .8 * speed, rise: length * .85, hold: length, db: db - 4, low: 5200 })
    air({ at: from, db: db + 3, hz: 85, sweep: 2.2, q: 1.6, length, rise: .88 })
    air({ at: from, db: db - 1, hz: 230, sweep: 3.2, q: 1.3, length, rise: .9 })
    air({ at: from, db: db - 8, hz: 1100, sweep: 2.6, q: 2, length, rise: .92 })
    for (let t = from + .004, gap = .052; t < to - .04; t += gap, gap = Math.max(.018, gap * .84)) {
      const p = (t - from) / length
      lay('ratchet', { take: clacks, at: t, db: db - 13 + 9 * p, pitch: (.66 + .3 * p) * speed })
    }
    lay('coupler', { at: to - .034, db: db - 2, pitch: .72 * speed, length: .03 })
  }
  // Held, E charges. The engine turns this loop faster and louder with the charge, over more than an octave, so the ear knows how far it is: teeth of
  // a pawl under a rising load, gas that is pressed together, and the hum of the coil behind it.
  add('ram.charge', 'item', 3, 1.8, -19.5, ({ lay, weave, air, ride, between }) => {
    weave('steam', { db: -7, grain: .09, pitch: .8, high: 260, low: 5200 })
    weave('mains', { take: 0, db: -2, grain: .12, pitch: 1.5, high: 120, low: 1500 })
    weave('mains', { take: 1, db: -8, grain: .1, pitch: 3, high: 300, bell: [640, 3, 9], low: 2600 })
    for (let i = 0; i < 12; i++) air({ at: i * .15, db: -7, hz: 165, sweep: 1, q: 4, length: .3, rise: .5 })
    ride(t => .82 + .18 * Math.cos(2 * Math.PI * 20 * t))
    for (let i = 0; i < 36; i++) lay('ratchet', { take: clacks, at: i * .05, db: -5 - i % 2 * 3, pitch: between(.8, .88) })
  }, 1.4, true)
  // Full: a bolt falls into its catch, steel rings once, and what was too much blows off.
  add('ram.full', 'item', 4, .36, -16.5, ({ lay, thump, gas, tone, between }) => {
    lay('coupler', { db: 3, pitch: between(.66, .72), length: .09 })
    lay('barrel', { take: [0, 1, 2], at: .002, db: 2, pitch: between(1.02, 1.06), fade: .07 })
    lay('steel', { take: [3, 6], at: .002, db: -6, pitch: between(1.1, 1.2), fade: .06 })
    tone({ at: .002, db: -6, hz: 1180 * between(.995, 1.005), fade: .07, parts: [1, 1.5, 2.76], rise: .001 })
    thump({ at: .001, db: -2, from: 175, to: 88, slide: .01, fade: .024 })
    gas({ at: .03, db: -12, bright: 8000, dark: 2200, cool: .05, fade: .06 })
  }, 2.2)
  // Then everything stands against the catch: gas that finds a way out, a hum at its highest, plates that shake.
  add('ram.hold', 'item', 3, 1.2, -19, ({ lay, weave, ride, between }) => {
    weave('steam', { db: -3, grain: .035, pitch: 1.25, high: 700 })
    weave('mains', { take: 0, db: -2, grain: .08, pitch: 2.3, high: 180, low: 2400 })
    weave('mains', { take: 1, db: -6, grain: .06, pitch: 4.4, high: 420, bell: [960, 3, 9], low: 3800 })
    weave('scrape.metal', { take: 0, db: -11, grain: .05, pitch: .8, high: 240, low: 3000 })
    ride(t => .7 + .3 * Math.cos(2 * Math.PI * 15 * t))
    for (let i = 0; i < 18; i++) lay('small', { take: [1, 2, 6], at: i / 15 + between(0, .008), db: -11 - i % 3 * 2, pitch: between(.8, .95), fade: .014 })
  }, 1.4, true)
  // Behind a wall the host tells of a charge in pieces, one for each quarter of it. Each ends by itself, so nobody has to say that it broke off.
  for (let quarter = 0; quarter < 4; quarter++) {
    const p = .72 * 1.34 ** quarter
    add('ram.gather.' + (quarter + 1), 'item', 3, .25, -20 + .75 * quarter, ({ lay, weave, air, between }) => {
      const on = { length: .25, rise: .03, hold: .17, fade: .05 }
      weave('mains', { ...on, take: 0, grain: .06, db: -1, pitch: 1.5 * p, high: 120 * p, low: 2000 * p })
      weave('mains', { ...on, take: 1, grain: .05, db: -7, pitch: 3 * p, high: 300 * p, bell: [640 * p, 3, 9], low: 3200 * p })
      weave('steam', { ...on, grain: .05, db: -6, pitch: .8 * p, high: 260 * p, low: 6000 })
      air({ db: -7, hz: 165 * p, sweep: 1.15, q: 4, length: .25, rise: .5 })
      for (let t = .01; t < .22; t += .05 / p) lay('ratchet', { take: clacks, at: t, db: -4, pitch: between(.8, .88) * p })
    }, 1.4)
  }
  // The arm moves at every press, whatever becomes of it: cloth, a strap, a joint that turns, and the valve that opens.
  add('ram.arm', 'body', 5, .22, -21, ({ lay, air, between }) => {
    lay('strap', { take: [1, 2, 4, 5], db: -1, pitch: between(.96, 1.08), length: .16, fade: .05 })
    lay('ratchet', { take: clacks, at: .006, db: -3, pitch: .74 })
    lay('coupler', { at: .012, db: -5, pitch: between(.84, .92), length: .05, fade: .02 })
    lay('cloth', { take: [1, 3, 5], db: -6, pitch: between(.95, 1.05), length: .18, fade: .06 })
    air({ at: .01, db: -6, hz: 420, sweep: 1.7, q: 2, length: .14, rise: .4 })
  })
  // A hard hand on armour. Two bodies meet.
  add('finish.grab', 'body', 4, .36, -14, ({ lay, thump, between }) => {
    lay('knuckle', { take: [6, 7], from: .004, db: 3, pitch: between(.64, .7), fade: .03 })
    lay('sheet', { take: [3, 4, 5], at: .001, db: -2, pitch: between(.76, .84), fade: .04 })
    lay('strap', { take: [1, 2, 4], at: .004, db: -5, pitch: between(.8, .9), length: .18, fade: .05 })
    thump({ db: -4, from: 140, to: 62, slide: .016, fade: .035 })
    // The body that is pulled in follows a tenth of a second later.
    lay('sheet', { take: [6, 7, 2], at: between(.085, .1), db: -5, pitch: between(.66, .74), fade: .05 })
    thump({ at: .09, db: -8, from: 120, to: 58, slide: .016, fade: .03 })
    lay('leather', { at: .05, db: -8, pitch: .8, high: 130, fade: .08, hold: .05 })
    lay('cloth', { take: [1, 3, 5], at: .03, db: -9, pitch: .84 })
  })
  // The arm is drawn back a second time. Only what runs as a loop can be stopped, and a finish can be broken off. So this is one, with silence
  // behind it for whoever stops it a picture too late.
  add('finish.load', 'body', 4, .5, -18, s => gather(s, .002, .4), 1.5, true)
  // The whole press into the pack on the back. Lower than any other blow, and then the power of the suit goes out.
  add('finish.blow', 'tool', 4, 1.15, -11, s => {
    const { lay, gas, thump, air, weave, between } = s
    lay('exhaust', { take: [1, 2, 3, 6, 7, 8], from: .007, db: -7, pitch: between(.8, .9), fade: .08, hold: .03 })
    lay('knuckle', { take: snaps, at: .01, db: 7, pitch: .5, high: 80, length: .05, fade: .008 })
    lay('knuckle', { take: [6, 7], from: .004, at: .01, db: 7, pitch: between(.46, .52), fade: .045 })
    lay('slam', { take: [0, 2, 1], from: .03, at: .01, db: 2, pitch: between(.54, .6), fade: .1 })
    lay('sheet', { take: [3, 4, 5], at: .011, db: -4, pitch: between(.52, .58), fade: .07 })
    lay('plate', { take: [8, 9, 10], at: .012, db: -9, pitch: .5, fade: .05 })
    thump({ at: .01, db: 3, from: 118, to: 38, slide: .028, fade: .085 })
    gas({ at: .01, db: -6, bright: 4200, dark: 240, cool: .05, fade: .12 })
    // The pack gives up its pressure and its current, and everything that ran inside runs down.
    weave('steam', { at: .1, length: .5, grain: .1, pitch: .7, rise: .03, fade: .16, db: -15, low: 3600 })
    air({ at: .07, db: -8, hz: 520, sweep: .16, q: 5, length: .85, rise: .05 })
    air({ at: .07, db: -12, hz: 1040, sweep: .16, q: 6, length: .7, rise: .05 })
    for (let i = 0, t = .16; i < 5; i++, t += .05 * 1.32 ** i) lay('ratchet', { take: clacks, at: t, db: -16 - i, pitch: .8 - .07 * i })
    lay('strap', { at: .14, db: -13, pitch: .8, length: .2, fade: .06 })
    lay('coupler', { at: between(.8, .84), db: -15, pitch: .5, length: .1 })
    open(s, -3)
  }, 1.5)
  add('ram.ready', 'body', 4, .34, -19.5, ({ lay, thump, tune, between }) => {
    lay('steam', { from: between(.05, .5), db: -9, length: .06, rise: .02, fade: .03, low: 6000 })
    lay('coupler', { at: .045, pitch: between(.58, .64), length: .1 })
    thump({ at: .045, db: -4, from: 140, to: 76, slide: .012, fade: .026 })
    lay('ratchet', { take: clacks, at: between(.1, .11), db: -8, pitch: .78 })
    // Steel on steel, where the guns are thin: you hear that the Ram is back without looking.
    lay('barrel', { take: [0, 1, 2], at: .045, db: 3, pitch: between(.78, .84), fade: .05 })
    tune('bell', 600, .8, 7)
  })
  // A plain punch, without the press.
  add('punch.air', 'body', 4, .34, -23, ({ lay, air, between }) => {
    lay('swish', { take: [0, 1, 2], from: .01, pitch: between(.74, .86), high: 120, fade: .06, hold: .06 })
    lay('strap', { at: .01, db: -9, length: .16, fade: .04 })
    air({ at: .01, db: -8, hz: 500, sweep: 1.6, q: .9, length: .17, rise: .5 })
  })
  add('punch.runner', 'body', 5, .38, -19, ({ lay, thump, between }) => {
    lay('knuckle', { take: [6, 7], from: .004, db: 3, pitch: between(.72, .84), fade: .03 })
    lay('knuckle', { take: snaps, db: -4, pitch: .6, high: 200, fade: .005 })
    lay('sheet', { take: [3, 4, 6], at: .001, db: -8, pitch: between(.9, 1), fade: .03 })
    thump({ db: -4, from: 155, to: 68, slide: .014, fade: .032 })
    lay('strap', { at: .02, db: -11, length: .2, fade: .05 })
  })
  add('punch.surface', 'body', 4, .38, -19.5, ({ lay, thump, between }) => {
    lay('knuckle', { take: snaps, db: 1, pitch: between(.66, .78), high: 130, fade: .008 })
    lay('slab', { take: [0, 2, 3], db: -1, pitch: between(.86, .98), fade: .03 })
    lay('coupler', { at: .002, db: -7, pitch: .8, length: .06 })
    thump({ db: -5, from: 165, to: 78, slide: .012, fade: .028 })
  })
}
