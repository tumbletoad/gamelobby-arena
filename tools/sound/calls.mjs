// What a machine says to everybody: a gate, a horn, a valve, a brake. Each call keeps its rhythm and its notes, so that nobody has to learn it again.
// The blow comes from recordings. Synthetic notes and a push of air lie under it.
/** Hard puffs of the exhaust. */
const puffs = [0]
/** A train door lets its air go, and a train door that shuts. */
const sigh = [0], shut = [1, 2]

export function sluice(add) {
  // Two catches let go one after the other. Equal lengths of chain cross the wheel, ever closer together as the leaf gathers speed.
  add('gate.fall', 'objective', 4, 1.15, -17.8, ({ lay, thump, tone, between }) => {
    for (const at of [.002, between(.048, .068)]) {
      lay('slam', { at, db: 1, pitch: between(.72, .8), high: 90, fade: .08 })
      tone({ at, db: -6, hz: 293, fade: .1, parts: [1, 1.48, 2.71] })
    }
    thump({ db: 0, from: 130, to: 80, fade: .07 })
    lay('door', { take: sigh, db: -8, pitch: .8, high: 200, fade: .18, hold: .1 })
    for (let link = 1; link < 34; link++) {
      const at = .08 + 1.07 * Math.sqrt(link / 34)
      lay('chain', { at, db: -9 + 3 * link / 34, pitch: between(.58, .74), high: 180, fade: .05 })
      // Each tooth of the wheel rings. That note carries over the horn, which the chain alone does not.
      tone({ at, db: -5, hz: link % 3 ? 468 : 245, fade: .06, parts: [1, 1.54, 2.83] })
    }
    lay('hoist', { take: 3, at: .08, db: -3, pitch: between(.8, .9), high: 90, low: 2400, rise: .8 })
  })
  // The sill takes the front edge first. A broad panel rings, comes down once more, and water leaves the guides.
  add('gate.hit', 'objective', 4, 3.32, -15.6, ({ lay, thump, tone, between }) => {
    lay('thud', { take: 1, db: 2, pitch: between(.66, .72), high: 45, hold: .25, fade: .35 })
    for (const at of [.002, between(.02, .034)]) lay('slam', { at, db: 1, pitch: between(.55, .62), high: 80, fade: .12 })
    lay('ring', { db: -2, pitch: between(.5, .54), high: 70, low: 3200, hold: .2, fade: .75 })
    thump({ db: 2, from: 105, to: 44, slide: .04, fade: .15 })
    lay('thud', { take: 0, at: .42, db: -5, pitch: between(.72, .8), high: 50, fade: .2 })
    lay('plate', { at: .425, db: -9, pitch: .5, high: 120, fade: .12 })
    thump({ at: .42, db: -6, from: 90, to: 46, fade: .09 })
    lay('splash', { at: .11, db: -9, pitch: between(.55, .65), high: 250, rise: .05, hold: .3, fade: .3 })
    for (let at = .5; at < 2.6; at += between(.12, .4)) lay('lap', { at, db: -12 - 5 * at, pitch: between(.5, .7), high: 180, low: 2600, fade: .2 })
    tone({ at: .004, db: -9, hz: 136, fade: .5, parts: [1, 1.56] })
  }, 1.9)
  add('gate.rise', 'objective', 4, 2.75, -24, ({ lay, tone, between }) => {
    lay('door', { take: shut, pitch: between(.68, .74), high: 110, fade: .14 })
    lay('door', { take: sigh, at: .05, db: -5, pitch: .7, high: 200, rise: .05, fade: .4, hold: .4 })
    lay('groan', { at: .04, db: -7, pitch: between(.6, .7), high: 120, low: 1800, rise: .2, hold: .5, fade: .5 })
    lay('hoist', { take: 0, at: .1, db: -4, pitch: .8, high: 100, low: 2600, rise: .4, hold: 1.7, fade: .2 })
    for (let i = 1; i < 25; i++) lay('chain', { at: 2.61 * Math.acos(1 - 2 * i / 25) / Math.PI, db: -9, pitch: between(.66, .8), high: 180, fade: .06 })
    tone({ at: .04, db: -1, hz: 236, fade: .9, parts: [1, 1.007, 2], rise: .2 })
    lay('thud', { take: 1, at: 2.58, db: -3, pitch: .8, high: 60, fade: .06 })
  })
  // Both galleries hear the same ship's horn. The dry side answers a major third higher, the flooded side sags and chokes.
  for (const won of [false, true]) {
    add(won ? 'horn.won' : 'horn.lost', 'objective', 4, 1.94, won ? -17 : -16.8, ({ n, lay, tone, between }) => {
      const low = .837
      lay('vent', { take: puffs, db: -6, pitch: .7, high: 160, fade: .12 })
      lay('liner', { take: n % 3, db: won ? 2 : 1, pitch: low, high: 60, rise: .02, hold: .36, fade: .1 })
      lay('liner', { take: (n + 1) % 3, at: .39, db: 1, pitch: low * (won ? 1.245 : .763), high: 50, rise: .04, hold: won ? .5 : .2, fade: .22 })
      if (won) {
        lay('liner', { take: (n + 2) % 3, at: .7, db: -2, pitch: low * 1.87, high: 90, rise: .04, hold: .35, fade: .2 })
        tone({ at: .7, db: -8, hz: 489, fade: .25, parts: [1, 1.334, 2], rise: .04 })
        lay('steel', { at: .742, db: -12, pitch: .8, high: 300, fade: .1 })
      } else {
        lay('liner', { take: (n + 2) % 3, at: .6, db: 0, pitch: low * .6, high: 45, rise: .08, hold: .2, fade: .25 })
        lay('drain', { at: .5, db: -7, pitch: between(.8, .95), high: 120, low: 1600, rise: .1, hold: .6, fade: .2 })
      }
      lay('slam', { at: .93, db: -10, pitch: won ? 1 : .6, high: 100, fade: .1 })
    }, 1.8)
  }
  add('surge', 'objective', 4, 1.04, -18.5, ({ lay, tone, between }) => {
    lay('vent', { take: puffs, pitch: between(.7, .78), high: 120, fade: .12 })
    for (const at of [.006, .161, .276, .346]) {
      lay('small', { at, db: -5, pitch: between(.66, .74), high: 200, fade: .05 })
      tone({ at, db: -6, hz: 485 + 390 * at, fade: .05, parts: [1, 1.57, 2.71] })
    }
    lay('pour', { at: .22, db: -2, pitch: between(.8, .95), high: 200, rise: .1, hold: .2, fade: .2 })
    for (const at of [.3, .42, .58]) lay('lap', { at, db: -5, pitch: between(.6, .8), high: 160, low: 4000, fade: .15 })
  })
  add('race', 'machine', 1, 3.2, -28.3, ({ lay, tone, seconds, between }) => {
    for (let i = 0; i < 8; i++) {
      const at = i * seconds / 8
      lay('wade', { at, pitch: between(.7, .85), high: 160, fade: .1 })
      tone({ at: at + .084, db: -9, hz: 392, fade: .04, parts: [1, 1.57] })
      lay('bubbles', { at: at + .17, db: -5, pitch: between(.8, 1.1), high: 250, fade: .08 })
    }
  }, 1.46, true)
  add('overtime', 'objective', 1, 1.38, -19, ({ lay, thump, tone }) => {
    for (const [i, at] of [0, .28, .56].entries()) {
      lay('thud', { take: 1, at, pitch: .95 + .03 * i, high: 70, fade: .09 })
      lay('steel', { at, db: -6, pitch: .8, high: 250, fade: .07 })
      thump({ at, db: -4, from: 190, to: 140, fade: .08 })
      tone({ at, db: -5, hz: 712, fade: .09, parts: [1, 1.57, 2.71] })
    }
  })
  // At a distance each stroke is a pipe that rings above a heavy piston. Three bores have three notes. The team turns the rhythm.
  const level = { idle: [-16.3, -15.9, -16.1], ember: [-16.6, -16.6, -15.8], tide: [-16.3, -16.1, -16.1] }
  for (const [index, pipe] of [734, 842, 961].entries()) {
    for (const [state, accents] of Object.entries({ idle: [0], ember: [0, .24], tide: [0, .48, .68] })) {
      add(`valve.${index}.${state}`, 'objective', 4, 1.23, level[state][index], ({ lay, tone, thump, between }) => {
        const size = pipe / 842, sign = { idle: 0, ember: 1, tide: -1 }[state]
        for (const offset of accents) {
          const at = .018 + .52 * offset
          lay('door', { take: shut, at, db: offset ? -3 : 0, pitch: size * between(.84, .9), high: 130, fade: .07 })
          tone({ at, db: 0, hz: pipe, fade: .11, parts: [1, 1.99, 2.46] })
          tone({ at, db: -4, hz: pipe * .502, fade: .09, parts: [1] })
          thump({ at, db: -5, from: 150, to: 80, fade: .05 })
          lay('vent', { take: puffs, at: at + .02, db: -6, pitch: size * .9, high: 260, fade: .1 })
        }
        lay('coupler', { at: .47, db: -6, pitch: size * (.8 + sign * .12), high: 200, fade: .05 })
        tone({ at: .47, db: -7, hz: pipe * (1 + sign * .15), fade: .07, parts: [1, 2.46] })
        lay('door', { take: sigh, at: .5, db: -12, pitch: size, high: 400, rise: .04, hold: .1, fade: .18 })
      })
    }
  }
  add('flood', 'objective', 4, 1.71, -16.6, ({ lay, tone, between }) => {
    for (const at of [0, .46, .71]) {
      lay('ring', { at, db: -1, pitch: between(1.4, 1.44), high: 150, fade: .22 })
      lay('barrel', { at, db: -3, pitch: .6, high: 90, fade: .12 })
      tone({ at, db: -3, hz: 364, fade: .24, parts: [1, 1.995] })
    }
    for (let at = .1; at < 1.3; at += between(.08, .25)) lay('lap', { at, db: -12 + 4 * at, pitch: between(.5, .75), high: 160, low: 3000, fade: .18 })
  })
}

/** The chains hang under different loads. Each lost life takes one weight away, then a length of chain moves and the deck shudders. */
export function counterweight(add) {
  for (const [side, hz] of [['ember', 307], ['tide', 453]]) {
    const size = (hz / 380) ** .7
    // The pawl sits on the casting that holds the weights of this team. Ember has one wide tooth. Tide has two narrow ones.
    add('cw.brake.' + side, 'objective', 4, .58, side === 'ember' ? -20.3 : -18.8, ({ lay, tone, thump, between }) => {
      for (const at of side === 'ember' ? [0] : [0, .068]) {
        lay('stroke', { at, pitch: size * between(.7, .76), high: 110, fade: .06 })
        lay('pawl', { at, db: -4, pitch: size * .7, high: 250, fade: .03 })
        tone({ at, db: 1, hz, fade: .1, parts: [1, 1.39, 2.19] })
        thump({ at, db: -3, from: 150, to: 80, fade: .05 })
      }
      lay('vent', { take: puffs, at: .08, db: -5, pitch: size * .85, high: 200, fade: .08 })
      lay('door', { take: shut, at: .238, db: -4, pitch: size, high: 130, fade: .06 })
      tone({ at: .238, db: -8, hz: hz * 1.97, fade: .06, parts: [1, 1.57] })
    })
    add('cw.weight.' + side, 'objective', 4, .94, side === 'ember' ? -17.5 : -17.2, ({ lay, tone, thump, between }) => {
      lay('steel', { db: -2, pitch: size * .9, high: 200, fade: .09 })
      tone({ db: -1, hz: hz * 2, fade: .1, parts: [1, 1.49] })
      tone({ at: .051, db: 1, hz, fade: .1, parts: [1, 1.57, 2.71] })
      lay('coupler', { at: .051, db: -3, pitch: size * .8, high: 150, fade: .06 })
      for (const at of [.1, .17, .23]) lay('chain', { at, db: -7, pitch: size * between(.66, .78), high: 180, fade: .08 })
      lay('thud', { take: 0, at: .278, pitch: size * between(.84, .92), high: 50, fade: .18 })
      lay('barrel', { at: .28, db: -3, pitch: size * .55, high: 80, fade: .15 })
      thump({ at: .278, db: -1, from: 130, to: 70, slide: .03, fade: .09 })
      tone({ at: .296, db: -7, hz: hz / 2, fade: .15, parts: [1, 1.57] })
    })
  }
  add('cw.stop', 'objective', 4, .57, -20.6, ({ lay, tone, thump, between }) => {
    lay('thud', { take: 1, pitch: between(.84, .9), high: 60, fade: .12 })
    thump({ db: 0, from: 125, to: 70, fade: .08 })
    tone({ db: -8, hz: 217, fade: .1, parts: [1, 1.57, 2.71] })
    lay('pawl', { at: .062, db: -4, pitch: .7, high: 220, fade: .03 })
    lay('brakes', { take: 4, at: .01, db: -8, pitch: .8, high: 200, fade: .1 })
  })
  add('cw.creak', 'objective', 4, 2.26, -18.5, ({ lay, tone, between }) => {
    for (const [i, at] of [.003, .33, .77, 1.18].entries()) {
      lay('brakes', { take: [0, 1, 2, 3], at, pitch: between(.3, .34) * (1 + .1 * i), high: 160, low: 2600, rise: .05, hold: .14, fade: .12 })
      lay('groan', { at, db: -3, pitch: (.5 + .06 * i) * between(.95, 1.05), high: 120, low: 2000, rise: .05, hold: .18, fade: .14 })
      tone({ at, db: -2, hz: 312 + 138 * at, fade: .16, parts: [1, 1.51], rise: .05 })
    }
  })
  add('cw.drop', 'objective', 4, 2.5, -16.6, ({ lay, tone, thump, between }) => {
    lay('pawl', { pitch: .6, high: 200, fade: .05 })
    tone({ db: 1, hz: 357, fade: .12, parts: [1, 1.57, 2.71] })
    lay('door', { take: sigh, db: -4, pitch: .7, high: 200, fade: .14 })
    lay('thud', { take: 1, at: .063, db: 1, pitch: between(.7, .76), high: 45, hold: .1, fade: .25 })
    thump({ at: .063, db: 2, from: 120, to: 55, slide: .05, fade: .16 })
    for (let i = 1; i <= 21; i++) {
      const at = .076 + .33 * Math.sqrt(i)
      lay('chain', { at, db: -6 - .3 * i, pitch: between(.55, .68), high: 130, fade: .1 })
      tone({ at, db: -7 - .3 * i, hz: i % 3 ? 456 : 326, fade: .09, parts: [1, 1.57] })
    }
    lay('hoist', { take: 3, at: .1, db: -5, pitch: between(.7, .8), high: 70, low: 2400, rise: .1, hold: .5, fade: .6 })
    lay('ring', { at: .07, db: -9, pitch: .44, high: 70, low: 2400, fade: .5 })
    tone({ at: .063, db: -2, hz: 374, fade: .18, parts: [1, 1.57] })
  })
  // Water reaches the bridge. The short answer can come twice a second, so more than half of that time stays empty.
  add('cw.last', 'objective', 4, .71, -17.8, ({ lay, tone, between }) => {
    for (const at of [.001, .136, .208]) {
      lay('ring', { at, pitch: between(3.05, 3.15), high: 220, fade: .09 })
      lay('steel', { at, db: -5, pitch: 1, high: 300, fade: .05 })
      tone({ at, db: -3, hz: 803, fade: .09, parts: [1, 1.54, 2.07] })
      tone({ at, db: -6, hz: 263, fade: .07, parts: [1] })
    }
    lay('splash', { at: .22, db: -5, pitch: .7, high: 200, fade: .1 })
  })
  for (const [state, hz, level] of [['ours', 718, -23.3], ['theirs', 287, -23.6], ['open', 446, -24.5]]) {
    add('cw.bridge.' + state, 'objective', 4, .228, level, ({ lay, tone, between }) => {
      const size = (hz / 480) ** .5, ours = state === 'ours'
      lay('coupler', { db: -2, pitch: size * between(.84, .92), high: 180, fade: .04 })
      tone({ at: .003, hz, fade: .06, parts: [1, 1.63, 2.14] })
      if (state === 'open') return
      lay('small', { at: ours ? .046 : .082, db: -4, pitch: ours ? 1 : .6, high: 160, fade: .04 })
      tone({ at: ours ? .046 : .082, db: -3, hz: ours ? 975 : 179, fade: .05, parts: [1, 1.57] })
    })
  }
  for (const [name, hz, level] of [['won', 540, -19.8], ['lost', 185, -19.8]]) {
    add('cw.round.' + name, 'objective', 4, 1.42, level, ({ lay, tone, thump }) => {
      lay('thud', { take: 1, pitch: .9, high: 60, fade: .16 })
      thump({ db: -2, from: 130, to: 70, fade: .1 })
      lay('plate', { db: -6, pitch: .6, high: 160, fade: .12 })
      tone({ db: -2, hz: 318, fade: .15, parts: [1, 1.57, 2.71] })
      lay('ring', { at: .142, pitch: hz / 258, high: 100, fade: .3 })
      tone({ at: .142, db: -1, hz, fade: .3, parts: [1, 1.42, 3.78] })
      tone({ at: .187, db: -7, hz: hz / 2, fade: .32, parts: [1], rise: .05 })
    })
  }
  // Three even blows, as at the draw of a match.
  add('cw.round.draw', 'objective', 4, 1.42, -20.9, ({ lay, tone }) => {
    for (const [i, hz] of [222, 445, 222].entries()) {
      const at = .002 + i * .215
      lay('thud', { take: 1, at, db: -3, pitch: .9, high: 70, fade: .07 })
      lay('ring', { at, db: -2, pitch: hz / 258, high: 100, fade: .18 })
      tone({ at, db: -4, hz, fade: .2, parts: [1, 2.012, 2.74] })
    }
  })
}
