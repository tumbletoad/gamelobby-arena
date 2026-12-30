// The first pressure front identifies the tool even in a crowded room.
// Backstops, catches and handles share the casting pitch of their parent tool.
export function tools(add) {
  const castings = { riveter: 918, breaker: 305, arc: 1360, piledriver: 158, plumbline: 2200 }
  for (const [tool, f] of Object.entries(castings)) {
    add(tool + '.dry', 'detail', 4, .195, -22, ({ strike, air, between }) => {
      strike(0, .62, f * 1.6, .013)
      strike(between(.023, .039), .31, f, .021)
      air(.002, .32, 3210, 1, .011)
    })
    add(tool + '.raise', 'detail', 4, .32, -21, ({ air, strike, grains, between }) => {
      air(0, .4, 420, 1.4, .068, .028)
      grains(.03, .15, 24, .12, 3400)
      const stop = between(.105, .13)
      strike(stop, .61, f * .68, .034)
      strike(stop + .026, .46, f, .021)
      air(stop, .55, 190, 1, .021)
    })
    if (['piledriver', 'breaker', 'plumbline'].includes(tool)) {
      add(tool + '.ready', 'body', 4, .249, -22, ({ air, strike, grains }) => {
        const heavy = tool === 'piledriver'
        const lock = heavy ? 391 : tool === 'breaker' ? 607 : 1142
        air(0, .61, heavy ? 265 : 750, 1.53, .048, .014)
        grains(.011, .077, 17, .24, lock * 2)
        strike(.048, .26, lock * .76, .016)
        air(.098, .76, heavy ? 141 : 290, 1.4, .021)
        strike(.1, .63, lock, .024, [1, 1.39, 2.67])
        strike(.112, .23, f, .014)
      })
    }
  }
  for (const alt of [false, true]) {
    const suffix = alt ? '.alt' : '.fire'
    add('riveter' + suffix, 'tool', alt ? 6 : 8, alt ? .49 : .24, alt ? -15 : -15.8, ({ air, strike, mode, between }) => {
      const rate = alt ? .68 : 1
      air(0, 1.18, between(1550, 1990) * rate, .95, .009)
      mode(.001, 1.1, (alt ? 142 : between(136, 149)) * rate, .027, .001, 1.55, .008)
      strike(.003, .66, 918 * rate, .018)
      const catchAt = between(.013, .024)
      strike(catchAt, .32, between(1260, 1620) * rate, .008, [1, 1.61, 2.19])
      air(catchAt, .32, 3090, 1.33, .009, .0014)
      air(.013, .69, 336, 1.1, .029, .004)
      strike(between(.053, .077), alt ? .18 : between(.093, .25), 459, .012)
      air(.038, .24, 940, 1.72, .033, .011)
      if (alt) {
        air(.008, .67, 5120, 2.4, .088, .014)
        mode(.025, .24, 1780, .083, .01, -.54, .06)
      } else {
        const vent = between(.033, .069)
        air(vent, between(.18, .46), between(312, 554), 1.6, between(.014, .031), .006)
        if (between(0, 1) > .54) strike(vent + .021, .13, 332, .011, [1, 1.52])
      }
    }, 2.1)

    add('breaker' + suffix, 'tool', 5, .78, -14, ({ air, mode, grains, strike, between }) => {
      air(0, 1.6, 245, .75, .047)
      mode(.001, 1.4, 78, .074, .002, 2.1, .018)
      strike(.003, .7, 305, .038)
      if (alt) {
        strike(.014, .97, 654, .129, [1, 2.08, 3.19], .09)
        air(.04, .52, 1270, 3, .04)
      } else {
        for (let i = 0; i < 9; i++) air(i * .0036, between(.55, 1.3), between(1200, 7900), 1.8, .009)
        grains(.047, .25, 68, .32, 4500)
        air(.021, .84, 128, 1.8, .097)
        strike(.326, .28, 183, .062)
      }
      air(.038, .56, 730, 1, .085)
      strike(.181, .51, 347, .032)
      strike(.226, .33, 723, .021)
    }, 2.4)

    add('arc' + suffix, 'tool', 4, alt ? .33 : .247, alt ? -17 : -19, ({ air, mode, grains, strike }) => {
      air(0, .92, 4530, 1.4, .039)
      mode(.001, .38, 1360, .031, .001, alt ? .87 : -.06, .016)
      air(.002, .79, 690, 3.4, .048, .006)
      if (alt) mode(.002, .31, 550, .063, .004, 1.4, .012)
      grains(.001, .132, 45, .6, 5840)
      if (alt) {
        for (let i = 0; i < 7; i++) strike(.034 + i * .013, .53, 620 - i * 36, .009)
      }
    })

    add('piledriver' + suffix, 'tool', 5, alt ? .36 : .98, -14, ({ air, strike, mode, grains }) => {
      strike(0, .94, 158, .058)
      if (alt) {
        strike(.028, .78, 1140, .032)
        grains(.03, .11, 12, .48, 3400)
        return
      }
      mode(0, 1.8, 54, .125, .003, 2.6, .027)
      air(.003, 1.1, 365, .85, .082)
      air(.022, .87, 1180, 1.1, .095, .014)
      air(.07, .49, 112, 1.3, .145, .045)
      strike(.133, .49, 316, .063)
      strike(.302, .19, 170, .038)
      air(.39, .29, 264, 1.8, .108, .061)
      grains(.49, .19, 23, .11, 1380)
    }, 2.05)

    add('plumbline' + suffix, 'tool', 4, alt ? .26 : 1.46, alt ? -20 : -14.3, ({ air, strike, mode }) => {
      strike(0, .76, 2200, alt ? .023 : .026, [1, 1.172, 2.98, 4.65], .003)
      if (alt) {
        air(.004, .37, 1660, 2.2, .041)
        strike(.079, .31, 1290, .019)
        return
      }
      air(0, 1.75, 7100, 1.25, .011)
      mode(0, .68, 3620, .028, .001, .76, .007)
      air(.007, .84, 2540, 6, .104, .013)
      air(.038, 1.04, 171, .83, .079)
      air(.095, .36, 920, 2, .135, .014)
      strike(.24, .16, 1100, .028, [1, 2.67], -.037)
      air(.55, .15, 520, 3.2, .19, .092)
      strike(.83, .079, 756, .024, [1, 1.83, 3.07])
    })
  }

  add('throw', 'detail', 4, .316, -20, ({ strike, air }) => {
    strike(0, .53, 1280, .017)
    air(.008, .97, 630, 1.1, .044, .017)
    air(.048, .59, 2230, 1.8, .054, .025)
  })
  for (const [kind, hz] of Object.entries({ charge: 576, puck: 770, fragment: 2770, rivet: 940, slug: 269 })) {
    add('bounce.' + kind, 'impact', 4, .368, -17, ({ strike, air, between }) => {
      strike(0, .92, hz, .055, [1, 2.41, 3.95, 4.39])
      air(.001, .55, 410, 1, .024)
      strike(between(.011, .019), .39, hz * .77, .036)
    })
    add('fly.' + kind, 'flight', 1, 1.48, -19, ({ mode, air, grains, duration }) => {
      air(0, .77, hz * 1.76, 2.7, 19)
      air(0, .72, hz * .42, .94, 19)
      for (let t = 0; t < duration; t += kind === 'charge' ? .19 : .046) {
        mode(t, .51, hz, .045, .011, .27, .036)
        grains(t, .055, 9, .18, 2450)
      }
    }, 1.45, true)
    if (kind === 'fragment' || kind === 'puck') continue
    add('explode.' + kind, 'blast', 5, 1.39, -14, ({ air, mode, strike, grains, between }) => {
      const size = kind === 'slug' ? 1 : kind === 'charge' ? 1.39 : 2
      air(0, 2.03, 1910 * size, .94, .017)
      if (kind === 'slug') {
        strike(.003, 1.21, 522, .023, [1, 1.6, 2.67], .09)
        air(.004, 1.74, 2872, 1.42, .011)
        air(.027, .77, 1170, 2.6, .034)
      }
      strike(.002, .84, hz, .036)
      mode(.002, 1.35, 49 * size, .132, .003, 3.45, .015)
      air(.012, 1.31, 104 * size, .91, .17)
      air(.043, .84, 570, 1.1, .135)
      for (let i = 0; i < 5; i++) air(between(.03, .23), .67, between(130, 580), 1.4, .053)
      grains(.041, .72, kind === 'charge' ? 152 : 59, .54, 3350)
      air(.19, .45, 114, 1.1, .241, .14)
    }, 2.3)
  }
  for (const tether of [false, true]) {
    add(tether ? 'tether' : 'beam', 'tool', 1, 1.83, tether ? -21 : -22.5, ({ air, mode, grains, duration, between }) => {
      const root = tether ? 242 : 451
      for (let t = 0; t < duration; t += between(.011, .018)) {
        mode(t, tether ? .47 : .28, root, .039, .003, tether ? .095 : .015)
        air(t, .42, root * 3, 4.4, .013)
        if (!tether) grains(t, .012, 5, .47, 4780)
      }
      mode(0, .22, root * 1.493, 12, .017, 0, .02, .014)
      air(0, .36, 2300, 1.8, 13)
    }, 1.7, true)
  }
  add('release', 'detail', 4, .34, -20, ({ mode, air, strike }) => {
    mode(0, .6, 208, .052, .001, 2, .034)
    air(.002, .42, 2590, 1, .032)
    strike(.037, .39, 412, .035)
  })
  for (const kind of ['air', 'surface', 'runner', 'projectile', 'target']) {
    add('ram.' + kind, 'tool', 5, .62, -15, ({ air, mode, strike, grains }) => {
      // The exhaust precedes the contact so returns read as a single gesture.
      air(0, .86, 560, .94, .064, .009)
      mode(.001, .66, 98, .061, .001, 2.3, .02)
      air(.015, .53, 2480, 2, .071, .026)
      switch (kind) {
        case 'air': air(.036, .74, 390, 3.6, .067); break
        case 'surface':
          strike(.021, 1.02, 118, .073)
          air(.02, 1.18, 2620, 1.34, .012)
          grains(.023, .27, 38, .46, 3280)
          break
        case 'runner':
          air(.024, 1.55, 183, 1, .042)
          strike(.025, .48, 1472, .019)
          strike(.035, .68, 347, .037)
          air(.052, .57, 428, 2.24, .047)
          break
        case 'projectile':
          mode(.019, .84, 1770, .093, .001, -.8, .043)
          strike(.022, 1, 830, .088)
          break
        case 'target':
          for (let i = 0; i < 4; i++) strike(.024 + i * .048, 1 - i * .14, 288 + i * 37, .063)
      }
      strike(.18, .24, 510, .024)
    }, 1.9)
  }
}
