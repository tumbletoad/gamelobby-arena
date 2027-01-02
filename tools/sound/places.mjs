// What a map sounds like when nobody fights: single things that a player could point at. Every map can place them with `audio.scene`.
// Nothing here is louder than a step, and nothing sits below 120 Hz, where the guns push.
export function places(add) {
  // Water that laps against a wall: one slap, and a few smaller ones that slosh back. Every one of them stands alone, so nothing hisses.
  add('lap', 'scene', 8, 2.6, -25, ({ lay, between }) => {
    for (let i = 0, at = 0, n = 2 + Math.floor(between(0, 3)); i < n; i++, at += between(.3, .7)) {
      lay('lap', { at, db: -3 * i, pitch: between(.7, .95), high: 220, low: 4500, fade: .2, hold: .25 })
      if (i < 2) lay('slap', { at: at + between(0, .04), db: -5 - 4 * i, pitch: between(.62, .8), high: 180, low: 3200, fade: .12 })
    }
    lay('bubbles', { at: between(.4, 1), db: -9, pitch: between(.7, .95), high: 250 })
  }, 1.1)
  // A bigger one. It gathers, breaks over the sill and runs back in drops and gurgles.
  add('swell', 'scene', 4, 6.2, -25, ({ lay, between }) => {
    const top = between(1.9, 2.4)
    for (let i = 0; i < 22; i++) {
      const at = between(.1, 5.2), far = at < top ? (top - at) / 2 : (at - top) / 2.6
      lay('lap', { at, db: -3 - 13 * far, pitch: between(.46, .7), high: 150, low: 2600, rise: .03, hold: .3, fade: .25 })
    }
    for (const [late, db] of [[0, 0], [.13, -2], [.31, -4], [.62, -7]]) lay('slap', { at: top + late, db, pitch: between(.42, .55), high: 120, low: 2600, fade: .2 })
    for (let at = top + .5; at < 5; at += between(.25, .7)) lay('bubbles', { at, db: -7 - 3 * (at - top), pitch: between(.55, .9), high: 200 })
  }, 1.1)
  // One bird that calls nearby, and another that answers from farther away.
  add('gull', 'scene', 7, 3.4, -26, ({ n, lay, between }) => {
    lay('gull', { take: n % 5, pitch: between(.94, 1.04), high: 750, low: 6000 })
    lay('gull', { take: 5 + n % 2, at: between(.3, 1.3), db: -12, pitch: between(.85, .95), high: 900, low: 3800 })
  }, 1)
  // One thing that falls into still water.
  add('drip', 'scene', 12, .62, -25, ({ lay, tone, between }) => {
    lay('drop', { pitch: between(.7, 1.05), high: 180 })
    tone({ at: .07, db: -19, hz: between(780, 1300), fade: .035, parts: [1, 1.5], bend: -.2 })
    if (between(0, 1) > .6) lay('drop', { at: between(.17, .25), db: -9, pitch: between(1.2, 1.5), high: 300 })
  }, 1.1)
  // A gutter that runs for a moment.
  add('runoff', 'scene', 5, 4.4, -26, ({ lay, between }) => {
    lay('brook', { from: between(0, 3), db: -6, pitch: between(.85, 1), high: 380, low: 4000, rise: 1.1, hold: 1.5, fade: .7 })
    lay('drain', { from: between(0, 2), at: .3, db: -3, pitch: between(1, 1.2), high: 300, rise: .7, hold: 1.2, fade: .5 })
    for (let at = .5; at < 3.6; at += between(.1, .5)) lay('bubbles', { at, db: -3 - 2 * Math.abs(at - 1.6), pitch: between(.8, 1.3), high: 300 })
  }, 1)
  // Steel under load gives in jerks, never in one long note: a groan that catches, slips and catches again.
  add('strain', 'scene', 6, 3.2, -27, ({ lay, between }) => {
    const at = between(.02, .2)
    const size = between(.66, .84)
    for (let i = 0, t = at; t < at + 1.5; i++, t += between(.07, .3)) lay('groan', { take: [0, 4], from: between(0, 2), at: t, db: -2 * Math.abs(i - 2), pitch: size * between(.9, 1.1), high: 130, low: 2600, rise: .012, hold: .04, fade: .06 })
    lay('groan', { take: [1, 3, 5], at: at + between(.1, .5), db: -5, pitch: size, high: 130, low: 2200, rise: .05, hold: .3, fade: .2 })
    lay('scrape.steel', { at: at + .15, db: -13, pitch: .65, high: 200, low: 1800, rise: .4, hold: .6, fade: .35 })
    if (between(0, 1) > .5) lay('plate', { at: at + between(.9, 1.5), db: -10, pitch: .65, high: 140, fade: .2 })
  }, 1.2)
  // A cable under load that turns in its groove.
  add('cable', 'scene', 8, 2, -27, ({ lay, between }) => {
    const size = between(.42, .54)
    for (let i = 0, t = 0; t < 1.1; i++, t += between(.05, .24)) lay('groan', { take: [0, 4], from: between(0, 2), at: t, db: -2.5 * i ** .7, pitch: size * between(.92, 1.08), high: 150, low: 1700, rise: .008, hold: .03, fade: .05 })
    if (between(0, 1) > .5) lay('leather', { at: between(.5, .9), db: -5, pitch: between(.5, .7), high: 150, fade: .3 })
  }, 1.3)
  // A chain that settles by a link or two.
  add('links', 'scene', 6, 1.1, -25, ({ lay, between }) => {
    for (let i = 0, at = 0; i < 2 + 3 * between(0, 1); i++, at += between(.09, .26)) lay('chain', { at, db: -3 * i, pitch: between(.74, .9), high: 200, fade: .16 })
  }, 1.2)
  // A gust that finds a wire and a gap. Slowed down it is the moan of a chimney.
  add('gust', 'scene', 5, 7, -26, ({ wind, tune, between }) => {
    const wire = between(560, 760), gap = between(300, 380)
    wind({ rise: between(.32, .5), sings: [[wire, 26, 0], [wire * between(1.46, 1.54), 30, -7]], moans: [[gap, 14, -5], [gap * 2.02, 18, -12]] })
    tune('high', 220)
  }, 1)
  add('tick', 'scene', 14, .34, -26, ({ lay, tone, between }) => {
    // Hot metal that shrinks on its bolts.
    const hz = between(1500, 3400)
    lay('pawl', { pitch: between(1.1, 1.5), high: 900, fade: .018 })
    lay('small', { db: -7, pitch: between(.8, 1.3), high: 700, fade: .02 })
    tone({ db: -9, hz, fade: .045, parts: [1, 2.32] })
  }, 1.3)
  add('pop', 'scene', 7, .9, -25, ({ lay, between }) => {
    // A sheet that the sun has bent jumps over.
    lay('sheet', { pitch: between(.55, .72), high: 130, low: 3000, fade: .14 })
    lay('barrel', { at: .003, db: -5, pitch: between(.6, .75), high: 130, fade: .1 })
  }, 1.3)
  add('grit', 'scene', 6, 2.6, -28, ({ lay, between }) => {
    lay('gravelrun', { from: between(0, 3), pitch: between(1.5, 1.9), high: 2200, rise: .7, hold: .9, fade: .5 })
    lay('sand', { at: between(.3, .8), db: -4, pitch: 1.3, high: 1800, rise: .1, fade: .2 })
  }, 1)
}
