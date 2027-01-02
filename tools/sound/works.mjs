export function sluice(add) {
  // Two catches release independently. Equal lengths of chain cross the
  // sprocket at progressively shorter intervals as the leaf accelerates.
  add('gate.fall', 'objective', 4, 1.15, -16.3, ({ air, strike, mode, grains, between }) => {
    for (const t of [.002, between(.048, .068)]) {
      strike(t, 1.02, 293, .103, [1, 1.48, 2.71, 4.93, 7.64])
      air(t, 1.41, 183, 1.1, .063)
      mode(t, .84, 99, .097, .002, .41, .033)
    }
    for (let link = 1; link < 34; link++) {
      const t = .08 + 1.07 * Math.sqrt(link / 34)
      const weight = between(.4, .71)
      strike(t, weight, link % 3 ? 468 : 245, .036, [1, 1.54, 2.83])
      strike(t + between(.004, .011), weight * .6, 587, .029, [1, 1.82, 2.41])
      air(t, .47, 310, 1.35, .033)
    }
    mode(.138, .42, 168, .98, .21, -.6, .69, .022)
    air(.082, .91, 87, 1.4, 2.4, .53)
    air(.21, 1.1, 266, .84, 2.2, .65)
    grains(.071, .27, 38, .24, 1360)
  })
  // The sill takes the front edge first. A broad panel bends, twists,
  // rebounds once and runs out of energy while water leaves the guides.
  add('gate.hit', 'objective', 4, 3.32, -13.1, ({ air, mode, strike, grains, between }) => {
    for (const t of [.001, between(.009, .015), between(.022, .035)]) {
      strike(t, 1.3, 224, .071, [1, 1.37, 2.49, 4.22, 7.06])
      air(t, 1.38, 598, 1.13, .021)
      grains(t, .117, 61, .38, 1200)
    }
    for (const f of [44, 58, 91, 136, 212]) {
      mode(.003, f < 100 ? 1.72 : .85, f, .149, .005, .87, .026, .004)
      mode(.424, .33, f, .092, .002, .29, .019, .006)
    }
    air(.009, 2.67, 109, 1.2, .129)
    air(.073, 1.26, 347, .88, .197, .047)
    air(.11, .71, 1143, 1.36, .235, .084)
    strike(.42, .72, 179, .067)
    air(.423, .85, 121, 1.15, .081)
    grains(.197, .77, 270, .22, 1760)
    // Low, scattered returns from the two towers and the open basin.
    for (const t of [.14, .288, .536, .711, .96, 1.27]) {
      air(t, .36 / (1 + 3 * t), 176, 1.53, .35, .042)
      mode(t, .18 / (1 + 3 * t), between(68, 84), .42, .058, -.06, .12, .007)
    }
    air(.49, .113, 662, .71, .61, .19)
  }, 1.95)
  add('gate.rise', 'objective', 4, 2.75, -22.5, ({ air, strike, mode, between }) => {
    strike(0, .54, 213, .096)
    for (const f of [78, 118, 236, 237.8]) mode(.036, .29, f, 1.8, .231, -.21, .29, .008)
    air(.164, .45, 296, 1.37, 1.43, .14)
    for (let i = 1; i < 25; i++) {
      const t = 2.61 * Math.acos(1 - 2 * i / 25) / Math.PI
      strike(t, between(.18, .37), 347, .049, [1, 1.41, 2.49])
      air(t + .017, .32, 487, 1.5, .04)
    }
    strike(2.6, .51, 197, .042)
    air(2.615, .61, 139, 1.2, .05)
  })
  // Both galleries hear the same compressed-air front. The dry side
  // opens its second reed, the flooded side chokes and sags.
  for (const won of [false, true]) {
    add(won ? 'horn.won' : 'horn.lost', 'objective', 4, 1.94, -15.5, ({ mode, air, strike, grains }) => {
      strike(.001, .72, 196, .14)
      air(.003, 1.04, 280, 1.1, .21)
      air(.016, .45, 1140, 2.71, .17, .044)
      for (const f of [108, 109.2, 216.4, 326, 542]) {
        mode(.015, f < 240 ? .68 : .27, f, .51, .052, -.13, .047, .004)
        const seat = won ? 1.245 : .763
        mode(.39, f < 240 ? .59 : .32, f * seat, .39, .061, 1 / seat - 1, .15, .005)
      }
      air(.44, .75, won ? 583 : 144, 1.7, .31, .088)
      if (won) {
        // A second breath of the high reed clears the first blast.
        air(.69, .69, 739, 2.2, .19, .035)
        for (const f of [326, 489, 652.5]) mode(.703, .62, f, .29, .039, -.14, .069, .003)
        strike(.742, .51, 979, .119)
      } else {
        mode(.57, .74, 77, .31, .049, .7, .22)
        air(.63, .49, 260, 1.22, .25, .085)
        grains(.49, .62, 121, .18, 1460)
      }
      strike(.93, .26, won ? 809 : 166, .13)
    }, 1.82)
  }
  add('surge', 'objective', 4, 1.04, -17, ({ air, strike, grains }) => {
    air(.002, .88, 186, 1.42, .122)
    for (const t of [.006, .161, .276, .346]) strike(t, .7, 485 + 390 * t, .049)
    grains(.02, .38, 73, .23, 1710)
    air(.286, .89, 675, 1.42, .183, .041)
  })
  add('race', 'machine', 1, 3.2, -26, ({ air, strike, duration }) => {
    for (let t = 0; t < duration; t += .4) {
      air(t, .78, 212, 1.6, .091)
      strike(t + .084, .33, 392, .041)
      air(t + .17, .5, 930, 2.11, .047, .013)
    }
  }, 1.46, true)
  add('overtime', 'objective', 1, 1.38, -17, ({ air, strike, mode }) => {
    for (const t of [0, .28, .56]) {
      air(t, .68, 327, 1.93, .094)
      strike(t, .65, 712, .057)
      mode(t, .76, 182, .144, .021, -.22, .026)
    }
  })
  // At a distance each stroke is a pipe resonating above the heavy piston.
  // Three bores, three different crank speeds. The valve changes its rhythm.
  for (const [index, pipe, period] of [[0, 734, 1.26], [1, 842, 1.04], [2, 961, .84]]) {
    for (const [state, accents] of Object.entries({ idle: [0], ember: [0, .24], tide: [0, .48, .68] })) {
      const level = { idle: [-14.2, -14.1, -14.2], ember: [-14.3, -14.5, -14], tide: [-14.2, -13.9, -14.1] }
      add('valve.' + index + '.' + state, 'objective', 4, 1.23, level[state][index], ({ strike, air, mode, grains }) => {
        air(0, .61, 248, 1, .13)
        grains(0, .21, 33, .24, 2420)
        const sign = state === 'idle' ? 0 : state === 'ember' ? 1 : -1
        for (const offset of accents) {
          const t = .018 + .52 * offset
          strike(t, .76, pipe, .034, [1, 1.99, 2.46], .013)
          mode(t, .41, pipe * .502, .048, .007, -.18 * sign, .039)
          air(t, .54, pipe, 9, .093)
          air(t + .014, .46, pipe * .502, 5, .091, .019)
        }
        strike(.47, .36, pipe * (1 + sign * .15), .029)
      })
    }
  }
  add('flood', 'objective', 4, 1.71, -15, ({ strike, air, mode }) => {
    for (const t of [0, .46, .71]) {
      mode(t, .74, 364, .18, .021, -.29, .039)
      mode(t, .41, 726, .16, .032, -.22, .034)
      strike(t, .52, 179, .143)
      air(t, .38, 572, 1.57, .12)
    }
  })
}

export function heliostat(add) {
  // The lens opens in one breath. The loaded frame relaxes to the same
  // beating partials as unclaimed light, with no sequence of bell strikes.
  add('down', 'objective', 4, .675, -20.1, ({ air, mode, grains }) => {
    air(.002, .57, 284, 1.7, .049, .007)
    air(.018, .78, 1620, 2.43, .083, .026)
    grains(.019, .123, 32, .16, 3170)
    for (const f of [426, 427.25, 1065, 1704]) {
      mode(.025, f < 500 ? .35 : .23, f, .044, .014, .055, .061, .0011)
    }
    air(.06, .53, 474, 5.17, .114, .049)
  })
  add('down.catch', 'machine', 4, .236, -23, ({ strike, air }) => {
    strike(.001, .61, 321, .031, [1, 1.49, 3.34])
    air(.002, .63, 726, 1.35, .036)
    air(.021, .37, 3060, 2, .029, .008)
  })
  // The wheel asks, the station answers, the light seats with a much lower thunk.
  for (const [name, strokes] of Object.entries({
    call: [422, 635, 847], next: [837, 1255], arrive: [853, 425, 213],
    contest: [807, 871, 807, 871], last: [1020, 1530, 2040], time: [381, 381], overtime: [381, 381, 762],
  })) {
    add(name, 'objective', 4, .94, -18, ({ strike, air, grains }) => {
      for (let i = 0; i < strokes.length; i++) {
        const t = i * (name === 'contest' ? .062 : .108)
        strike(t, .67, strokes[i], .083, [1, 2.06, 3.17], -.03)
        air(t, .41, 1670, 2, .039)
      }
      if (name === 'call') grains(.08, .27, 38, .32, 2590)
      if (name === 'arrive') air(.17, .87, 147, 1.64, .13)
    })
  }
  add('travel', 'objective', 4, 1.55, -17.2, ({ strike, mode, air, grains }) => {
    strike(0, .62, 814, .024)
    air(.006, .47, 2720, 2, .324, .156)
    for (let i = 0; i < 7; i++) {
      air(.018 + i * .112, .63 - i * .06, 234 + 34 * i, 6, .128, .048)
      air(.018 + i * .112, .35 - i * .026, 468 + 68 * i, 5, .118, .042)
    }
    grains(.071, .97, 156, .21, 6300)
    strike(.84, .34, 1278, .027)
  })
  // The dish seats once. A broad pulse of air and the rim breathing out
  // into the same split resonance as the shaft. No second stroke.
  add('first.light', 'objective', 4, .89, -19.1, ({ mode, air, grains, between }) => {
    air(.002, .52, 197, 1.34, .095, .014)
    air(.009, .31, 742, 2.19, .126, .034)
    mode(.002, .54, between(142, 148), .102, .013, .23, .046)
    mode(.007, .52, 213, .138, .017, .102, .073)
    for (const f of [426, 427.25]) mode(.011, .69, f, .229, .035, .031, .056, .0011)
    mode(.021, .16, 853, .119, .032, .052, .07)
    grains(.035, .29, 46, .082, 1940)
    air(.08, .18, 1240, 1.49, .151, .048)
  }, 1.18)
}
