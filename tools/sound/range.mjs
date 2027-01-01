// A line shaft in wooden bearings. One can hear from anywhere in the yard whether it turns.
export function range(add) {
  // The fist sets the wheel going: iron on iron, then the dog of the clutch drops into its tooth.
  add('range.on', 'objective', 3, .9, -17, ({ strike, air, mode, grains }) => {
    strike(0, .9, 196, .11, [1, 1.52, 2.61])
    air(0, .8, 420, 1.3, .05)
    mode(.004, .8, 74, .12, .003, .35, .02)
    grains(.12, .2, 18, .2, 900)
    strike(.31, .8, 131, .13, [1, 1.47, 2.3])
    air(.312, .7, 210, 1.1, .07)
  })
  // The brake shoe takes the shaft and it sits down with its weight.
  add('range.off', 'objective', 3, .95, -17, ({ strike, air, mode }) => {
    strike(0, .8, 174, .09, [1, 1.52, 2.61])
    air(.05, .75, 690, 1.9, .16, .03)
    air(.09, .5, 330, 1.4, .2, .05)
    strike(.42, .9, 98, .16, [1, 1.61, 2.4])
    mode(.423, .9, 52, .15, .004, .2, .03)
  })
  // One turn a second, twelve blades to the wheel. The joint of the belt passes twice in each turn.
  add('range.shaft', 'machine', 1, 4, -24, ({ air, mode, strike, between }) => {
    air(0, .34, 118, 1.1, 60)
    air(0, .16, 410, 1.5, 60)
    for (let i = 0; i < 8; i++) {
      const t = i * .5
      strike(t, between(.34, .42), i % 2 ? 148 : 131, .05, [1, 1.7, 2.6])
      air(t + .01, .3, 520, 1.3, .05)
      mode(t + .14, .2, between(88, 93), .15, .05, -.06, .1, .006)
    }
  }, 1.2, true)
}
