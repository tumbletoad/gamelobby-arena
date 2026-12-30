// The chains are under different tensions. Each lost runner removes one
// weight, followed by a moving length of chain and the shudder of the deck.
export function counterweight(add) {
  for (const [side, f] of [['ember', 307], ['tide', 453]]) {
    add('cw.weight.' + side, 'objective', 4, .94, -16, ({ strike, air, mode, grains }) => {
      strike(0, .84, f * 2, .089, [1, 1.49, 2.92])
      strike(.051, .64, f, .076)
      air(.055, .71, 279, 1.41, .069)
      grains(.091, .29, 34, .25, 1730)
      mode(.278, .98, 102, .096, .003, .28, .029)
      air(.281, .78, 162, 1, .069)
      strike(.296, .46, f / 2, .078)
    })
  }
  add('cw.shaft', 'bed', 1, 7.64, -26, ({ air, mode, duration, between, strike }) => {
    air(0, .41, 154, 1.7, 37)
    air(0, .22, 526, 2.2, 37)
    for (const f of [76, 77.3, 227]) mode(0, .085, f, 49, .04, 0, .1, .008)
    for (let t = .25; t < duration; t += between(.82, 2.25)) {
      strike(t, .21, between(268, 343), .196)
      air(t + .28, .24, 961, 1.41, .27, .126)
    }
  }, 1.4, true)
  add('cw.chain', 'machine', 1, 2.64, -22, ({ air, strike, duration, between }) => {
    air(0, .42, 124, 1.52, 18)
    for (let t = 0; t < duration; t += .22) {
      strike(t, .55, between(230, 265), .037)
      air(t + .027, .61, 626, 1.63, .064, .023)
      strike(t + .102, .32, between(615, 700), .032)
      air(t + .124, .37, 150, 2, .061)
    }
  }, 1.52, true)
  add('cw.sump', 'machine', 1, 4.7, -24, ({ air, grains, duration, between }) => {
    air(0, .66, 227, 1.3, 32)
    for (let t = 0; t < duration; t += between(.23, .62)) {
      grains(t, .51, 112, .29, 0, true)
      air(t, .29, 1124, 1.1, .24, .12)
    }
  }, 1.39, true)
  add('cw.creak', 'objective', 4, 2.26, -17, ({ air, mode, strike, between }) => {
    for (const t of [.003, .33, .77, 1.18]) {
      const f = 312 + 138 * t
      for (const r of [1, 1.03, 1.51]) mode(t, .44, f * r, .18, .052, -.13, .21, .018)
      air(t, .74, f * .67, 2.19, .145, .063)
      for (let i = 0; i < 7; i++) strike(t + i * .027, .18, between(916, 1112), .016)
    }
  })
  for (const name of ['brake', 'release', 'drop']) {
    const brake = name === 'brake', drop = name === 'drop'
    add('cw.' + name, 'objective', 4, drop ? 1.97 : 1.11, drop ? -15 : -17, ({ air, mode, grains, strike }) => {
      strike(0, .75, brake ? 639 : 357, .063)
      air(.004, .84, brake ? 1710 : 394, 1.31, .092)
      const stop = brake ? .25 : .063
      mode(.024, .67, brake ? 841 : 374, .11, .047, brake ? -.27 : .31, .159, .011)
      strike(stop, .95, drop ? 148 : 240, .104)
      air(stop, 1.21, 129, 1.4, .117)
      grains(stop, .37, 38, .39, 1830)
      if (drop) {
        air(.16, .94, 287, .9, .43, .14)
        for (const t of [.21, .413, .58, .71, .811, .89, .95]) strike(t, .43, 456, .074)
        mode(.097, .94, 62, .46, .06, .71, .357)
      }
    })
  }
  for (const [name, f] of [['won', 540], ['lost', 185], ['draw', 318]]) {
    add('cw.round.' + name, 'objective', 4, 1.42, -18, ({ air, strike, mode }) => {
      air(.002, .84, 212, 1.3, .144)
      strike(.002, .72, 318, .157)
      strike(.142, .68, f, .185, [1, 1.42, 3.78])
      mode(.187, .51, f * .5, .28, .049, .041)
    })
  }
}
