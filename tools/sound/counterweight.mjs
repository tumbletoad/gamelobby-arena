// The chains are under different tensions. Each lost runner removes one
// weight, followed by a moving length of chain and the shudder of the deck.
export function counterweight(add) {
  for (const [side, f] of [['ember', 307], ['tide', 453]]) {
    // The pawl seats on the same casting that holds this team's weights.
    // Ember has one wide tooth. Tide has two narrow dogs.
    add('cw.brake.' + side, 'objective', 4, .58, -17.5, ({ strike, air, mode, grains }) => {
      for (const t of side === 'ember' ? [0] : [0, .068]) {
        strike(t, 1.04, f, .076, [1, 1.39, 2.19, 3.61])
        air(t, .93, 615, 1.82, .041)
        mode(t, .91, f * .43, .082, .002, .41, .011)
      }
      air(.078, .58, f * 1.22, 1.83, .069, .019)
      grains(.091, .124, 26, .29, 1190)
      strike(.238, .62, f * 1.97, .056, [1, 1.57, 2.81])
      air(.239, .62, 241, 1.15, .052)
    })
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
  // Follow the measured speed. The rope takes the load between teeth.
  add('cw.rope', 'machine', 1, 2.4, -20.5, ({ air, mode, strike, between }) => {
    air(0, .46, 231, 1.6, 33)
    for (let i = 0; i < 16; i++) {
      const t = i * .15
      strike(t, between(.48, .77), i % 4 ? 416 : 237, .029, [1, 1.49, 2.47])
      air(t + .015, .42, 947, 1.47, .041)
      if (i % 2 === 0) {
        const f = between(147, 161)
        mode(t + .038, .45, f, .113, .024, -.21, .078, .012)
        mode(t + .043, .22, f * 2.07, .092, .021, -.19, .086, .009)
        air(t + .033, .63, 512, 2.4, .065, .027)
      }
    }
  }, 1.44, true)
  add('cw.stop', 'objective', 4, .57, -18.3, ({ air, strike, mode, grains }) => {
    strike(0, .89, 217, .085)
    mode(.002, 1.04, 89, .087, .003, .42, .026)
    air(.006, 1.1, 177, 1.14, .061)
    strike(.062, .61, 481, .04)
    grains(.093, .17, 26, .23, 1320)
  })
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
      grains(t, .51, 112, .24, 1360)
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
  add('cw.drop', 'objective', 4, 2.5, -14.5, ({ air, mode, grains, strike }) => {
    strike(.001, .78, 357, .063)
    air(.004, .84, 394, 1.31, .092)
    mode(.024, .67, 374, .11, .047, .31, .159, .011)
    strike(.063, .95, 148, .104)
    air(.063, 1.21, 129, 1.4, .117)
    grains(.063, .37, 38, .39, 1830)
    air(.16, .94, 287, .9, .43, .14)
    for (let i = 1; i <= 21; i++) {
      const t = .076 + .33 * Math.sqrt(i)
      strike(t, .47 - .015 * i, i % 3 ? 456 : 326, .074)
      air(t, .44 - .012 * i, 166, 1.62, .091)
    }
    mode(.097, .94, 62, .46, .06, .71, .357)
  })
  // Water reaches the bridge. The short response can follow twice a
  // second, so it leaves more than half the interval empty.
  add('cw.last', 'objective', 4, .71, -17, ({ air, mode, strike }) => {
    for (const t of [.001, .136, .208]) {
      strike(t, .75, 803, .051, [1, 1.54, 2.07])
      air(t, .69, 1630, 1.82, .041)
      mode(t, .58, 263, .049, .002, .13)
    }
    air(.218, .92, 322, 1.57, .086, .023)
  })
  for (const [state, f] of [['ours', 718], ['theirs', 287], ['open', 446]]) {
    add('cw.bridge.' + state, 'objective', 4, .228, -21.2, ({ strike, mode, air }) => {
      air(.001, .81, 613, 1.73, .028)
      strike(.003, .73, f, .037, [1, 1.63, 2.14])
      if (state === 'open') return
      const ours = state === 'ours'
      mode(.011, .68, f, .052, .01, ours ? -.24 : .47, .043, .006)
      strike(ours ? .046 : .082, .52, ours ? 975 : 179, .032)
    })
  }
  for (const [name, f] of [['won', 540], ['lost', 185], ['draw', 318]]) {
    add('cw.round.' + name, 'objective', 4, 1.42, name === 'draw' ? -18.8 : -18, ({ air, strike, mode }) => {
      if (name === 'draw') {
        // Match the three evenly spaced contacts of the match draw.
        for (const [i, hz] of [222, 445, 222].entries()) {
          const t = .002 + i * .215
          strike(t, .74, hz, .115, [1, 2.012, 2.74, 4.52])
          mode(t, .52, hz * .5, .15, .023, -.032, .025, .003)
          air(t, .53, 146, 1.23, .102)
          air(t, .62, 2130, 1.52, .026)
        }
        return
      }
      air(.002, .84, 212, 1.3, .144)
      strike(.002, .72, 318, .157)
      strike(.142, .68, f, .185, [1, 1.42, 3.78])
      mode(.187, .51, f * .5, .28, .049, .041)
    })
  }
}
