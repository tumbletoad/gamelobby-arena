// The machines of the maps that run all the time. Each tells its state by its rhythm.
export function pumps(add) {
  // Three bores and three crank speeds. Each stroke: the weight comes down, the pipe rings, the cylinder breathes out. Then nothing.
  for (const [index, pipe, period] of [[0, 734, 1.26], [1, 842, 1.04], [2, 961, .84]]) {
    for (const [state, accents] of Object.entries({ idle: [0], ember: [0, .24], tide: [0, .48, .68] })) {
      add('pump.' + index + '.' + state, 'machine', 1, period * 4, -22.5, ({ lay, tone, gas, between, seconds }) => {
        for (let t = 0; t < seconds - .01; t += period) {
          for (const offset of accents) {
            const at = t + period * offset, db = offset ? -3 : 0
            lay('slam', { at, db: db - 2, pitch: between(.66, .72), high: 130, low: 2400, fade: .07 })
            lay('stroke', { at: at + .004, db: db - 5, pitch: .6, high: 150, fade: .05 })
            tone({ at: at + .006, db: db - 3, hz: pipe, fade: .13, parts: [1, 2.48, 3.19] })
          }
          const last = t + period * accents.at(-1)
          lay('exhaust', { at: last + .09, db: -12, pitch: .7, high: 300, low: 3600, rise: .02, fade: .09 })
          gas({ at: last + .1, db: -15, bright: 2600, dark: 420, cool: .07, fade: .07, rise: .02 })
        }
      }, 1.5, true)
    }
  }
  for (const rise of [true, false]) {
    // A chamber that fills gurgles ever higher, one that empties sucks and sags.
    add(rise ? 'rise' : 'drain', 'machine', 1, 5.2, -24, ({ weave, lay, between, seconds }) => {
      weave(rise ? 'brook' : 'drain', { grain: .34, pitch: rise ? 1.25 : .72, high: rise ? 420 : 180, low: rise ? 4200 : 1500, db: rise ? -8 : -4 })
      for (let t = 0; t < seconds; t += between(.28, .8)) lay('bubbles', { at: t, db: between(-8, 0), pitch: rise ? between(1, 1.5) : between(.45, .7), high: 160 })
    }, 1.3, true)
  }
}

export function furnace(add) {
  // The light beats like something alive: a soft glass note, a strong one and a weak one in turn, and quiet between them.
  add('light', 'machine', 1, 6.4, -22, ({ tone, air }) => {
    for (let i = 0; i < 8; i++) {
      const at = i * .8, db = i % 2 ? -4 : 0
      tone({ at, db, hz: 426, fade: .2, rise: .05, parts: [1, 2, 3] })
      tone({ at, db: db - 3, hz: 427.25, fade: .24, rise: .07, parts: [1, 2.01] })
      air({ at, db: db - 15, hz: 2810, q: 2, length: .5, rise: .2 })
    }
  }, 1.3, true)
  // The ducts of the furnace breathe. The lift is always there, so the breath never quite ends, but only who stands near one hears it.
  add('thermal', 'bed', 1, 7.4, -24, ({ wind, tune, ride, seconds }) => {
    // Three notes of a wide duct, and a grating that whispers over them.
    wind({ moans: [[236, 9, 0], [391, 11, -4], [655, 12, -9]], sings: [[1900, 3, -15]], rush: -12 })
    tune('high', 180)
    ride(t => .06 + .94 * Math.sin(Math.PI * 2 * t / seconds) ** 2)
  }, 1.1, true)
  add('mirror', 'machine', 1, 4.19, -23, ({ lay, weave, tone, seconds }) => {
    weave('hoist', { take: 0, grain: .2, pitch: .9, high: 320, low: 2600, db: -14 })
    for (let i = 0; i < 31; i++) lay('pawl', { at: i * seconds / 31, db: i % 2 ? -4 : 0, pitch: .8, high: 300, fade: .03 })
    for (let i = 0; i < 31; i += 4) tone({ at: i * seconds / 31, db: -8, hz: 319, fade: .06 })
  }, 1.4, true)
}

export function winch(add) {
  // The rope takes the load between two teeth.
  add('cw.rope', 'machine', 1, 2.4, -20.5, ({ lay, tone, weave, between }) => {
    weave('groan', { take: 0, grain: .3, pitch: .6, high: 150, low: 2200, db: -8 })
    for (let i = 0; i < 16; i++) {
      const at = i * .15
      lay('pawl', { at, db: i % 4 ? -1 : 2, pitch: between(.66, .74), high: 200, fade: .035 })
      tone({ at, db: i % 4 ? -5 : -2, hz: i % 4 ? 416 : 237, fade: .04, parts: [1, 1.49, 2.47] })
      if (i % 4 === 2) lay('leather', { at: at + .03, db: -5, pitch: .6, high: 150, hold: .1, fade: .12 })
    }
  }, 1.44, true)
  add('cw.chain', 'machine', 1, 2.64, -22, ({ lay, weave, between }) => {
    weave('hoist', { take: 1, grain: .13, pitch: .62, high: 180, low: 4200, db: -9 })
    weave('hoist', { take: 2, grain: .09, pitch: .7, high: 180, low: 4200, db: -12 })
    for (let i = 0; i < 12; i++) lay('chain', { at: i * .22 + between(0, .012), db: i % 2 ? -3 : 0, pitch: between(.66, .74), high: 160, fade: .07 })
  }, 1.5, true)
  add('cw.sump', 'machine', 1, 5.2, -24, ({ weave, lay, between, seconds }) => {
    weave('drain', { take: 2, grain: .34, pitch: .9, high: 220, low: 3600, db: -3 })
    for (let t = 0; t < seconds; t += between(.3, .8)) lay('bubbles', { at: t, db: between(-7, 0), pitch: between(.6, 1), high: 180 })
  }, 1.3, true)
}
