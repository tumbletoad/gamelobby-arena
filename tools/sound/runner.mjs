// Resonant body, decay, abrasion band, grain density and stiffness.
const surfaces = {
  concrete: [374, .019, 3090, 29, .41],
  tile: [1495, .046, 4940, 12, .68],
  iron: [272, .095, 1710, 13, .85],
  grate: [683, .076, 3540, 17, .79],
  stone: [534, .038, 2260, 31, .55],
  sand: [147, .017, 3770, 95, .18],
  wood: [314, .059, 1560, 19, .62],
  glass: [2140, .079, 6320, 8, .74],
  rubber: [169, .023, 950, 6, .35],
  water: [430, .032, 1870, 74, .22],
}

function splash(s, t, size) {
  s.air(t, .93, 330 / size, 1.1, .075 * size)
  s.air(t + .006, .56, 2540, 1.8, .064 * size, .008)
  s.grains(t, .37 * size, 77 * size, .38, 0, true)
}

export function runner(add) {
  add('rush', 'bed', 1, 2.73, -23, ({ air, between, duration }) => {
    air(0, .55, 153, 1.05, 29)
    air(0, .27, 2690, 1.83, 29)
    for (let t = 0; t < duration; t += between(.09, .27)) air(t, .51, between(210, 510), 1.1, .14, .053)
  }, 1.31, true)
  for (const [material, [base, decay, grit, count, hardness]] of Object.entries(surfaces)) {
    for (const [action, length] of Object.entries({ step: .35, land: .59, slide: .68, kick: .44, impact: .39 })) {
      const isShot = action === 'impact'
      const slide = action === 'slide'
      const land = action === 'land'
      const step = action === 'step'
      add(action + '.' + material, isShot ? 'impact' : 'feet', step ? 8 : 4, length,
        land || action === 'kick' || step ? -16 : slide ? -21 : -18, s => {
          const { air, mode, strike, grains, between } = s
          const hz = base * between(.91, 1.085)
          const friction = slide ? .46 : land ? .17 : .086
          if (!isShot) {
            // Heel and toe. A small carbide stud cuts through a masked low end.
            const toe = step ? between(.029, .081) : between(.032, .062)
            air(.002, land ? 1.32 : .83, land ? 119 : 177, 1.37, land ? .06 : .031)
            mode(.002, .71, between(88, 123), .034, .001, 1.28, .009)
            const stud = between(3430, 3740)
            const contact = material === 'grate' || land ? 1.65 : material === 'sand' ? .74 : 1.25
            air(.001, contact, stud, 7, .015, step ? .0017 : .0007)
            air(toe, contact * (step ? .43 : .57), stud * .96, 5, .012)
            air(toe, .46, 580, 1.4, .021)
            strike(toe, step ? .19 : .34, stud, .011)
            if (step && material !== 'water') {
              // Heel plate loading the sole, then a short drag as weight
              // rolls off the outside edge. Vary pressure and slip separately.
              mode(.003, between(.57, .81), between(77, 102), .043, .004, .31, .018)
              air(.006, .61, between(112, 193), 1.54, .046, .003)
              const drag = between(.036, .107)
              air(toe - .018, between(.26, .53), grit * .36, 1.24, drag * .47, .017)
              grains(toe, drag, 26, .16, grit * .47)
            }
            if (land) {
              // Compress the suspension, then let the ankle shackle fall back.
              mode(.024, .79, 74, .068, .003, .42, .022)
              strike(toe + .047, .41, 472, .027)
              strike(toe + .072, .22, 1857, .018)
              air(toe + .083, .39, 731, 1.56, .059, .019)
            }
            if (action === 'kick') {
              air(.049, .76, 1580, 2.2, .044, .014)
              mode(.024, .48, 541, .037, .004, -.59)
            }
          } else {
            air(0, .77, 3240, 1.16, .006, .00018)
            mode(.001, .36, 1320 * hardness, .023, .001, 1.63, .007)
          }
          if (material === 'water') return splash(s, .001, land || slide ? 1.13 : .68)
          strike(.001, hardness * (isShot ? 1.69 : .91), hz, decay)
          if (material === 'grate') {
            strike(.018, .58, hz * .61, decay * .74)
            strike(.054, .34, hz * 1.53, decay * .61)
            grains(.018, .091, 16, .29, 3180)
          }
          if (material === 'rubber' || material === 'tile') {
            mode(.034, .16, hz * 1.49, .024, .006, -.32)
          }
          air(.003, slide ? .67 : .52, grit, 1.76, friction * .53, .006)
          grains(.005, friction, count * (slide ? 4 : 1), isShot ? .47 : .28, grit)
          if (slide) {
            for (let t = .015; t < .47; t += between(.028, .072)) {
              strike(t, hardness * (.53 - t), hz * between(.84, 1.16), decay)
              air(t, .6 - t, 810, 2, .034, .014)
            }
          }
        })
    }
  }
  for (const [id, size] of Object.entries({ splash: 1.6, wade: .8, swim: 1.23 })) {
    add(id, 'feet', id === 'splash' ? 8 : 6, id === 'splash' ? .48 : .77, -18, s => {
      if (id === 'splash') {
        // A broad slap, the displaced sheet tearing, then scattered spray.
        // Keep resonating air pockets for swimming below the surface.
        const { air, grains, between } = s
        air(0, 1.18, between(138, 202), 1.18, .052)
        air(.004, .8, between(390, 571), 1.24, .047, .004)
        air(.011, .49, between(1900, 2450), 1.47, .069, .017)
        for (let i = 0; i < 10; i++) {
          const delay = between(.019, .193)
          air(delay, .48 - delay * 1.9, between(540, 3520), 1.44, between(.009, .032), .003)
        }
        grains(.021, between(.14, .26), 75, .21, 2780)
        return
      }
      splash(s, 0, size)
      if (id === 'swim') {
        s.air(.08, 1.24, 193, 1.6, .137, .055)
        s.grains(.15, .41, 84, .33, 0, true)
      }
    })
  }
  add('jump', 'feet', 5, .321, -19, ({ air, strike, grains }) => {
    strike(0, .43, 295, .02)
    air(0, .72, 350, 1.24, .038)
    air(.017, .62, 1650, 1.6, .048, .018)
    grains(.003, .13, 27, .33, 3450)
  })
  add('armour', 'injury', 6, .34, -16, ({ strike, air, grains }) => {
    strike(0, .76, 427, .031)
    air(.002, 1.19, 170, .92, .043)
    strike(.017, .47, 237, .038)
    grains(.014, .19, 24, .34, 2780)
  }, 2)
  add('shield.hit', 'injury', 6, .284, -17, ({ strike, air, mode }) => {
    strike(0, .7, 1260, .028, [1, 1.12, 1.94, 3.13], .13)
    mode(.002, .51, 640, .055, .002, .54, .017)
    air(0, .73, 2470, 2, .023)
    air(.003, .49, 194, 1, .04)
  })
  // A leaking pressure vessel. Two gasps per breath, the second cuts off early.
  add('shield.low', 'alarm', 1, .89, -17, ({ strike, air, mode }) => {
    for (const t of [.014, .176, .904, 1.066]) {
      const sustain = t === .014 || t === .904 ? .063 : .041
      strike(t, .43, 651, sustain)
      mode(t, .63, 1285, sustain, .005, .092, .056)
      mode(t, .23, 1241, sustain, .009, .108, .061)
      air(t, .54, 1380, 7, sustain, .009)
      air(t, .44, 161, 1.3, .058)
    }
  }, 1.31, true)
  add('shield.break', 'alarm', 5, .84, -14, ({ mode, air, grains, strike, between }) => {
    strike(0, .88, 1341, .044)
    air(0, 1.16, 5220, 1.11, .049)
    mode(.002, .91, 122, .11, .002, 5.79, .054)
    air(.008, .93, 162, 1.4, .032)
    for (let i = 0; i < 13; i++) strike(between(.039, .19), .27, between(1800, 4010), .044)
    grains(.033, .52, 124, .34, 4170)
    air(.073, .62, 483, 1.93, .092)
  })
  add('shield.return', 'alarm', 4, 1.64, -19, ({ air, mode, strike, grains }) => {
    strike(.001, .24, 612, .026)
    air(0, .57, 670, 2, .34, .071)
    for (const f of [332, 658, 1321]) mode(.006, .29, f, .51, .12, -.46, .33, .004)
    for (let i = 0; i < 13; i++) air(.07 + .086 * i, .14, 440 + 72 * i, 5, .083, .033)
    grains(.018, .78, 71, .14, 3040)
    strike(1.34, .38, 1309, .063)
    strike(1.383, .29, 655, .064)
  })
  for (const [id, root] of Object.entries({ confirm: 2090, head: 3070 })) {
    add(id, 'confirm', 5, .158, -18, ({ strike, air, mode }) => {
      strike(0, .56, root, .019, [1, 1.42, 2.04], -.037)
      air(0, .89, 5220, 1.83, .013)
      mode(0, .32, root * .5, .029, .001, -.135)
      strike(.009, .21, 672, .016)
      if (id === 'head') strike(.025, .57, 4910, .021)
    })
  }
  // The hammer falls below the hit confirmation. A feat changes what
  // the hammer meets, with a single material accent after the contact.
  add('eliminate', 'body', 5, .245, -18.5, ({ strike, air, mode }) => {
    strike(.003, 1.12, 326, .033, [1, 1.98, 3.43])
    air(.002, .79, 403, 1.8, .03)
    mode(.004, .89, 106, .045, .002, .17)
    strike(.034, .48, 730, .019)
    air(.024, .62, 180, 1.3, .034, .009)
  })
  for (const [name, root, bend, friction] of [
    ['return', 878, -.36, 1610], ['bounce', 591, .17, 2960], ['air', 1432, -.08, 4330],
    ['tether', 386, .46, 1290], ['edge', 1237, .07, 1270], ['drop', 269, .64, 670], ['end', 461, -.02, 351],
  ]) {
    add('feat.' + name, 'body', 4, .154, -24, ({ strike, mode, air, grains }) => {
      strike(.041, .45, root, .016, [1, 1.53, 2.71], bend)
      mode(.041, .43, root * .74, .024, .003, bend, .019)
      air(.033, name === 'air' ? 1 : .53, friction, 2.5, .022, .008)
      grains(.044, .044, 12, .23, friction)
    })
  }
  for (const id of ['death', 'spawn', 'ram.ready']) {
    add(id, 'body', 4, id === 'ram.ready' ? .32 : .98, -19, ({ air, mode, strike, grains }) => {
      if (id === 'ram.ready') {
        air(0, .44, 730, 2.4, .052)
        strike(.045, .54, 488, .026)
        strike(.074, .37, 977, .023)
        return
      }
      const dead = id === 'death'
      air(0, .83, dead ? 138 : 510, 1, .141, dead ? .002 : .079)
      mode(.003, .63, dead ? 65 : 390, .19, .019, dead ? 2.7 : -.74, .129)
      strike(dead ? .007 : .25, .48, dead ? 335 : 755, .081)
      grains(.02, .54, 47, .24, dead ? 960 : 2210)
    })
  }
}

export function signals(add) {
  const items = { breaker: 305, arc: 1360, piledriver: 158, plumbline: 2200,
    health: 631, 'health-large': 788, plate: 1010, charges: 576 }
  for (const [kind, hz] of Object.entries(items)) {
    for (const returns of [false, true]) {
      add((returns ? 'return.' : 'pickup.') + kind, 'item', 4, .635, -18, ({ strike, air }) => {
        air(0, .49, returns ? 1700 : 420, 1.6, .054, returns ? .026 : .001)
        strike(.004, .62, hz, .066)
        strike(returns ? .162 : .048, .58, hz * (returns ? 1.51 : .751), .074)
        if (kind === 'charges' || kind === 'health-large') strike(.219, .46, hz * 2, .06)
      })
    }
  }
  // A starting gate takes up slack once a second, then the dogs release.
  for (const released of [false, true]) {
    add(released ? 'start' : 'countdown', 'score', 4, released ? .88 : .56, -18.5, ({ air, strike, mode, grains, between }) => {
      air(0, .76, 965, 1.55, .028)
      strike(.002, .44, 561, .041, [1, 1.71, 3.18, 4.1])
      mode(.002, .91, released ? 85 : 128, .071, .003, .26, .013)
      air(.006, 1.03, 182, 1.25, .063)
      const pawl = between(.046, .068)
      strike(pawl, .61, released ? 276 : 342, .048)
      grains(.015, .099, 24, .26, 1980)
      if (released) {
        air(.052, .81, 472, 1.1, .151, .029)
        strike(.117, .61, 1102, .083, [1, 1.31, 2.41])
        air(.106, .75, 141, 2, .094)
        grains(.113, .32, 63, .28, 853)
      }
    })
  }
  // Score information on the same tuned brass as the machinery.
  const strokes = {
    minute: [371, 371, 371],
    gained: [572, 1210], lost: [572, 287], won: [222, 556, 667, 891],
    lostRound: [222, 415, 334, 167], draw: [222, 445, 222],
  }
  for (const [name, pattern] of Object.entries(strokes)) {
    if (name === 'gained' || name === 'lost') {
      const up = name === 'gained'
      add(name, 'score', 4, .88, up ? -18.4 : -15.5, ({ air, strike, mode }) => {
        const t = up ? .105 : .167
        strike(0, up ? .85 : .66, pattern[0], .024, [1, 1.63, 3.14])
        air(0, up ? .87 : .48, up ? 7150 : 2470, 2, up ? .009 : .015, up ? .0002 : .0007)
        air(.004, .47, 580, 4, .032)
        strike(t, .93, pattern[1], .041, [1, 1.49, 2.71], up ? -.09 : .12)
        air(t, .74, up ? 3260 : 1250, 3, .021)
        mode(t, .51, up ? 870 : 164, .034, .001, up ? -.42 : .68, .012)
        // The pawl hits the frame before it clears the upper stop.
        if (up) mode(0, 1.15, 464, .026, .0003, .11, .008)
      })
      continue
    }
    const end = ['won', 'lostRound', 'draw'].includes(name)
    add(name, 'score', end ? 1 : 4, end ? 2.57 : .88, -18, ({ air, strike, mode }) => {
      pattern.forEach((f, i) => {
        const t = name === 'won' ? [0, .142, .298, .533][i] : i * (end ? .215 : .126)
        air(t, .62, 2130, 1.52, .026)
        strike(t, .74, f, end ? .31 : .094, [1, 2.012, 2.74, 4.52])
        if (end) {
          mode(t, .52, f * .5, .38, .047, -.032, .025, .003)
          air(t, .53, 146, 1.23, .153)
        }
      })
      if (name === 'won') {
        // A second reed opens above the gate before the first blow dies.
        // Keep the last casting singing through the pressure release.
        air(.067, .41, 723, 3.2, .15, .043)
        mode(.079, .51, 445, .29, .029, -.055, .061, .003)
        mode(.163, .43, 1112, .24, .038, -.027, .043, .002)
        for (const f of [667, 891, 1334]) mode(.55, .28, f, .35, .065, -.011, .062, .002)
      }
    })
  }
}
