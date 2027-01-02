// What the game tells its player: items, the clock and the score. Struck steel and a little gas,
// one octave lower than a bell would be, and over soon.
const clacks = [3, 4, 5, 6, 7, 8, 9, 10]
const beam = [1, 2.01, 2.76, 4.1]

export function signals(add) {
  // Each item has a weight and a note. A return is the same item set down somewhere else.
  const items = { breaker: [.62, 152], arc: [1, 340], piledriver: [.48, 98], plumbline: [1.1, 440],
    health: [.9, 262], 'health-large': [.74, 196], plate: [.8, 294], charges: [.84, 175] }
  for (const [kind, [weight, hz]] of Object.entries(items)) {
    add('pickup.' + kind, 'item', 4, .56, -18, ({ lay, thump, tone, gas, between }) => {
      lay('coupler', { pitch: weight * between(.96, 1.04), length: .09 })
      lay('leather', { at: .006, db: -8, pitch: between(.9, 1), fade: .05 })
      thump({ db: -3, from: 120 * weight + 50, to: 62, slide: .014, fade: .03 })
      const t = between(.082, .092)
      lay('steel', { take: [1, 5, 0], at: t, db: -4, pitch: weight * 1.1, fade: .04 })
      tone({ at: t, db: -5, hz: hz * 2, fade: .11, parts: beam, rise: .003 })
      if (kind.startsWith('health')) gas({ at: t, db: -6, bright: 5200, dark: 900, cool: .08, fade: .07, rise: .02 })
      if (kind === 'health-large' || kind === 'plate') tone({ at: t + .09, db: -7, hz: hz * 3, fade: .12, parts: beam, rise: .003 })
      if (kind === 'charges') lay('coupler', { at: t + .08, db: -5, pitch: weight * 1.1, length: .09 })
      lay('ratchet', { take: clacks, at: t + .055, db: -9, pitch: weight + .1 })
    })
    add('return.' + kind, 'item', 4, .7, -19, ({ lay, thump, tone, between }) => {
      lay('steam', { from: between(.05, .4), db: -6, length: .2, rise: .09, fade: .04, hold: .1, low: 6000 })
      const t = between(.17, .18)
      lay('slam', { take: [0, 2], from: .034, at: t, db: 1, pitch: weight * .5 + .5, fade: .05 })
      thump({ at: t, db: -2, from: 105 * weight + 40, to: 54, slide: .016, fade: .04 })
      tone({ at: t, db: -3, hz: hz * 2, fade: .16, parts: beam, rise: .004 })
      tone({ at: t + .1, db: -5, hz: hz * 3, fade: .16, parts: beam, rise: .004 })
    })
  }

  // A starting gate takes up slack once a second, then the dogs let go.
  add('countdown', 'score', 3, .5, -19, ({ lay, thump, tone, between }) => {
    lay('coupler', { pitch: between(.68, .72), length: .1 })
    thump({ db: -1, from: 130, to: 70, slide: .014, fade: .042 })
    tone({ db: -4, hz: 294, fade: .11, parts: beam, rise: .003 })
    lay('ratchet', { take: clacks, at: .05, db: -8, pitch: .7 })
  })
  add('start', 'score', 3, 1.1, -16, ({ lay, thump, tone, gas, between }) => {
    lay('slam', { take: [0, 2], from: .038, pitch: between(.72, .76), db: 2, fade: .08 })
    lay('exhaust', { take: [1, 3, 5], from: .006, db: 0, pitch: .8, fade: .12, hold: .04 })
    thump({ db: 1, from: 120, to: 50, slide: .026, fade: .07 })
    gas({ at: .01, db: -5, bright: 5200, dark: 400, cool: .1, fade: .14 })
    tone({ db: -5, hz: 294, fade: .24, parts: beam, rise: .004 })
    tone({ db: -5, hz: 441, fade: .28, parts: beam, rise: .004 })
  }, 1.3)
  // Notes of one steel frame, in Hz with the moment of each.
  const strokes = {
    minute: [1, 3, -18.5, [[294, 0], [294, .15], [294, .3]]],
    gained: [.8, 3, -18, [[294, 0], [441, .1]]],
    lost: [.8, 3, -17.5, [[220, 0], [147, .15]]],
    won: [2.7, 1, -17, [[147, 0], [220, .16], [294, .32], [441, .56]]],
    lostRound: [2.7, 1, -18, [[220, 0], [175, .24], [147, .5]]],
    draw: [2.7, 1, -18, [[196, 0], [196, .28]]],
  }
  for (const [name, [seconds, count, level, notes]] of Object.entries(strokes)) {
    const end = seconds > 2
    add(name, 'score', count, seconds, level, ({ lay, thump, tone, gas, between }) => {
      notes.forEach(([hz, t], i) => {
        const last = i === notes.length - 1, db = last ? 0 : -3
        lay('steel', { take: [1, 5, 0], at: t, db: db - 5, pitch: between(.78, .84), fade: .04 })
        thump({ at: t, db: db - 3, from: 120, to: 62, slide: .014, fade: last ? .06 : .035 })
        tone({ at: t, db, hz, fade: end && last ? .5 : end ? .26 : .13, parts: beam, rise: .004, dull: .7 })
        if (end && last) {
          tone({ at: t, db: db - 5, hz: hz * (name === 'won' ? 1.5 : .5), fade: .55, parts: beam, rise: .012, dull: .7 })
          gas({ at: t, db: db - 8, bright: 3000, dark: 200, cool: .2, fade: .22, rise: .01 })
        }
      })
    })
  }
}
