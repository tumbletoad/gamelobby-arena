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
