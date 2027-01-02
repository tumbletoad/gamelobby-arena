// The five tools. Each is a machine with a report of its own: the crack or blow that names it within
// its first 50 ms, the push of the air, the gas behind it and the parts that fall back into place.
// Nothing here holds a room. Engine and map add that. `.far` is the report from 30 m and beyond:
// no mechanics, a slower front and more weight.
import { open } from './impacts.mjs'

const clacks = [3, 4, 5, 6, 7, 8, 9, 10]

export function tools(add) {
  // A rivet gun run far beyond its rating: a short hard crack with a hammer behind it, 7.5 times a second.
  add('riveter.fire', 'tool', 10, .3, -15, ({ n, lay, thump, gas, between }) => {
    lay('pistol', { pitch: between(.76, .88), swell: .3, high: 110, fade: .045, hold: .012 })
    lay('rifle', { take: [4, 8, 5, 9, 1], at: between(0, .002), db: -1, pitch: between(1.06, 1.24), swell: .25, high: 240, fade: .03, hold: .008 })
    lay('chisel', { take: [0, 1, 2, 3, 4], from: .029, at: between(0, .002), db: -3, pitch: between(.84, 1.02), fade: .008 })
    thump({ at: .001, db: -4, from: between(168, 184), to: 76, slide: .014, fade: between(.026, .03) })
    lay('stroke', { from: .063, at: between(0, .004), db: -2, pitch: between(.8, .94), fade: .022 })
    gas({ at: .005, db: -14, bright: 5200, dark: 420, cool: .016, fade: between(.024, .034) })
    lay('ratchet', { take: clacks, at: between(.046, .053), db: -15, pitch: between(.72, .8) })
    lay('coupler', { take: n % 5, at: between(.078, .088), db: -18, pitch: 1.1, length: .05, fade: .015 })
  }, 1.25)
  add('riveter.far', 'tool', 6, .42, -17, ({ lay, thump, gas, between }) => {
    lay('pistol', { pitch: between(.66, .76), swell: .5, low: 2600, fade: .06, hold: .01 })
    lay('rifle', { take: [4, 8, 5, 9, 6], at: between(.001, .004), db: 0, pitch: between(.8, .92), swell: .45, low: 2200, fade: .05 })
    lay('stroke', { from: .062, at: between(.005, .01), db: -3, pitch: between(.56, .66), low: 2000 })
    thump({ db: -5, from: 140, to: 66, slide: .02, fade: .032, rise: .003 })
    gas({ at: .012, db: -13, bright: 1500, dark: 260, cool: .03, fade: .05 })
  }, 1.4)
  // The hot rivet leaves slower and heavier, with the torch that heated it still burning behind it.
  add('riveter.alt', 'tool', 6, .56, -14, ({ lay, thump, gas, between }) => {
    lay('pistol', { db: 0, pitch: between(.54, .64), swell: .25, high: 80, fade: .07, hold: .02 })
    lay('barrel', { take: [0, 1, 2, 3], db: -2, pitch: between(.92, 1.04), fade: .04 })
    lay('exhaust', { take: [1, 2, 6, 7], from: .007, at: .001, db: -3, pitch: between(1.3, 1.5), fade: .05 })
    lay('stroke', { from: .062, at: .001, db: -1, pitch: between(.66, .72), fade: .04 })
    lay('whoomp', { at: .004, db: -10, pitch: between(.95, 1.15), fade: .09, hold: .03, rise: .004 })
    thump({ at: .001, db: -7, from: 150, to: 58, slide: .02, fade: .036 })
    lay('steam', { from: between(.05, .4), at: .012, db: -13, pitch: 1.1, length: .34, fade: .085, rise: .008, low: 9000 })
    gas({ at: .01, db: -14, bright: 3600, dark: 300, cool: .05, fade: .08 })
    lay('ratchet', { take: clacks, at: between(.11, .12), db: -16, pitch: .66 })
    lay('coupler', { at: between(.17, .185), db: -17, pitch: .86, length: .07, fade: .02 })
  }, 1.4)

  // A scatter gun for breaking walls: one broad blast, a chisel in the front of it, then the pump.
  add('breaker.fire', 'tool', 6, .86, -12.5, s => {
    const { lay, thump, gas, between } = s
    lay('shotgun', { take: [3, 4, 5, 6, 7, 8], db: 1, pitch: between(.8, .95), swell: .22, high: 60, fade: .1, hold: .03 })
    lay('rifle', { take: [8, 10, 9, 11, 4, 12], at: between(0, .002), db: 1, pitch: between(.56, .66), swell: .25, fade: .07, hold: .02 })
    lay('slab', { take: [0, 2, 3], at: between(.001, .004), db: -2, pitch: between(.7, .84), fade: .05 })
    lay('exhaust', { take: [1, 5, 6, 8], from: .007, at: .004, db: -2, pitch: between(.95, 1.1), fade: .07, hold: .02 })
    lay('shotgun', { take: [0, 1, 2], at: between(0, .003), db: -3, pitch: between(.66, .8), swell: .25, low: 900, fade: .1, hold: .03 })
    lay('chisel', { take: [0, 1, 2, 3, 4], from: .029, at: between(0, .004), db: -4, pitch: between(.64, .86), fade: .01 })
    thump({ at: .001, db: -6, from: between(122, 146), to: between(46, 54), slide: .026, fade: between(.05, .06) })
    gas({ at: .008, db: -10, bright: 4200, dark: 320, cool: .05, fade: between(.075, .09) })
    lay('crumble', { take: [2, 3, 4], at: .045, db: -24, pitch: between(.9, 1.1), length: .22, fade: .07 })
    const pump = between(.2, .215)
    lay('scrape.metal', { take: 0, from: between(.1, 1), at: pump - .045, db: -27, length: .07, rise: .03, fade: .03 })
    lay('coupler', { at: pump, db: -17, pitch: between(.6, .66), length: .09 })
    lay('steel', { take: [0, 1, 5], at: pump + .003, db: -19, pitch: between(.86, .94), fade: .04 })
    lay('ratchet', { take: clacks, at: pump + between(.09, .105), db: -17, pitch: .6 })
    lay('coupler', { at: pump + between(.12, .13), db: -18, pitch: between(.68, .74), length: .09 })
    open(s, -4)
  }, 1.5)
  add('breaker.far', 'tool', 5, .8, -12.5, ({ lay, thump, gas, between }) => {
    lay('shotgun', { take: [3, 4, 5, 6, 7, 8], db: 1, pitch: between(.72, .82), swell: .35, low: 1900, fade: .12, hold: .03 })
    lay('rifle', { take: [8, 10, 9, 11, 4], at: between(.002, .006), db: 2, pitch: between(.5, .58), swell: .4, low: 1800 })
    lay('exhaust', { take: [1, 5, 6, 8], from: .007, at: .006, db: -1, pitch: between(.84, .96), low: 1600, fade: .09 })
    lay('shotgun', { take: [0, 1, 2], at: between(.008, .014), db: -3, pitch: between(.62, .7), swell: .4, low: 700 })
    thump({ db: -7, from: 105, to: 48, slide: .04, fade: .075, rise: .003 })
    gas({ at: .02, db: -10, bright: 1200, dark: 180, cool: .07, fade: .13 })
  }, 1.5)
  // The disc is thrown out of a wide barrel: no crack, a hollow blow on a drum and the ring of its rim.
  add('breaker.alt', 'tool', 5, .86, -13.5, ({ lay, thump, gas, between }) => {
    lay('barrel', { take: [4, 5, 7], from: .004, pitch: between(.84, .92), db: 0, fade: .09, hold: .03 })
    lay('shotgun', { take: [3, 4, 5, 6, 7], db: 2, pitch: between(.52, .58), swell: .2, low: 1800, fade: .08, hold: .02 })
    thump({ at: .001, db: -5, from: between(122, 130), to: 70, slide: .05, fade: .05 })
    lay('plate', { take: [3, 4, 5, 6, 7], db: -11, pitch: between(.78, .84), fade: .07 })
    gas({ at: .01, db: -11, bright: 1700, dark: 240, cool: .06, fade: .08 })
    const pump = between(.2, .215)
    lay('coupler', { at: pump, db: -16, pitch: between(.6, .66), length: .09 })
    lay('steel', { take: [0, 1, 5], at: pump + .003, db: -18, pitch: between(.86, .94), fade: .04 })
    lay('coupler', { at: pump + between(.11, .125), db: -17, pitch: between(.68, .74), length: .09 })
  }, 1.5)

  // A current that jumps across: the snap of the contactor, then crackle that the beam carries on.
  add('arc.fire', 'tool', 5, .3, -16, ({ n, lay, thump, weave, gas, between }) => {
    lay('rifle', { pitch: between(1.5, 1.7), high: 1100, swell: .2, db: -2, fade: .012 })
    lay('ratchet', { take: [11, 12], at: .001, db: -9, pitch: between(.45, .55) })
    thump({ at: .001, db: -7, from: 210, to: 100, slide: .012, fade: .026 })
    weave('weld', { at: .003, db: -10, length: .22, grain: .012, pitch: 1 + n * .03, high: 260, rise: .002, fade: .055, hold: .02 })
    weave('mains', { take: 0, at: .004, db: -9, length: .2, grain: .06, pitch: .98, low: 1400, rise: .006, fade: .045, hold: .01 })
    gas({ at: .002, db: -15, bright: 11000, dark: 2400, cool: .02, fade: .03 })
  }, 1.4)
  add('beam', 'tool', 1, 1.84, -20.5, ({ weave, ride, tune }) => {
    weave('weld', { db: 0, grain: .05, high: 180 })
    weave('weld', { db: -5, grain: .013, pitch: .62, low: 2600 })
    weave('mains', { take: 0, db: -2, grain: .2, low: 900 })
    weave('mains', { take: 1, db: -1, grain: .2, low: 420 })
    // The arc dies and strikes again at every half wave of the current.
    ride(t => .5 + .62 * Math.abs(Math.sin(2 * Math.PI * 50 * t)) ** .7)
    tune('bell', 3300, .8, -4)
  }, 1.5, true)
  // The tether: a contactor slams shut and a pawl runs over its teeth until the line is tight.
  add('arc.alt', 'tool', 5, .42, -14.5, ({ lay, thump, weave, between }) => {
    lay('steel', { take: [1, 5, 2], pitch: between(1.02, 1.12), fade: .035, hold: .008 })
    lay('coupler', { at: .001, db: -6, pitch: .8, length: .06 })
    thump({ at: .001, db: -4, from: 165, to: 74, slide: .014, fade: .034 })
    weave('mains', { take: 0, at: .002, db: -9, length: .3, grain: .05, rise: .004, fade: .08, low: 2400 })
    weave('weld', { at: .002, db: -13, length: .12, grain: .011, high: 600, fade: .025 })
    for (let i = 0, t = .045; i < 8; i++, t += .012 + i * .0032) lay('ratchet', { take: clacks, at: t, db: -11 - i * .9, pitch: .98 - i * .035 })
  }, 1.4)
  add('tether', 'tool', 1, 1.84, -21, ({ weave, ride }) => {
    weave('mains', { take: 0, db: 0, grain: .22, pitch: .94, low: 1200 })
    weave('mains', { take: 1, db: 0, grain: .2, pitch: .94, low: 420 })
    weave('mains', { take: 0, db: -10, grain: .03, pitch: 1.9, high: 1400, low: 6000 })
    weave('scrape.steel', { take: 0, db: -13, grain: .09, pitch: .5, high: 150, low: 2200 })
    ride(t => .8 + .2 * Math.sin(2 * Math.PI * 25 * t))
  }, 1.4, true)
  add('release', 'detail', 4, .34, -19, ({ lay, thump, weave, between }) => {
    lay('coupler', { pitch: between(.9, 1), length: .08 })
    lay('ratchet', { take: clacks, at: .002, db: -5, pitch: .7 })
    thump({ at: .001, db: -6, from: 130, to: 82, slide: .012, fade: .024 })
    weave('mains', { take: 0, db: -12, length: .12, grain: .04, fade: .025, low: 2400 })
    lay('chain', { take: [1, 2, 3], at: between(.05, .065), db: -14, pitch: between(.86, .96), length: .2, fade: .06 })
  })

  // A press that throws its own ram: a blow on an anvil, a deep column of steam, and the frame that settles.
  add('piledriver.fire', 'tool', 5, 1.1, -12, s => {
    const { n, lay, thump, gas, between } = s
    lay('shotgun', { take: [3, 4, 5, 6, 7], db: 2, pitch: between(.53, .64), swell: .22, high: 50, fade: .12, hold: .03 })
    lay('rifle', { take: [4, 8, 9], from: .001, db: 2, pitch: between(.56, .7), fade: .016 })
    lay('exhaust', { take: [1, 3, 5, 6, 8], from: .006, at: .003, db: -4, pitch: between(.78, .84), fade: .11, hold: .05 })
    lay('slam', { take: [0, 2], from: .038, db: -6, pitch: between(.78, .86), fade: .07, high: 160 })
    thump({ at: .002, db: -4, from: between(98, 108), to: 44, slide: .04, fade: between(.08, .09), rise: .002, drive: 2 })
    lay('anvil', { take: n % 3, at: .001, db: -13, pitch: between(.58, .64), fade: .05 })
    gas({ at: .01, db: -9, bright: 3000, dark: 240, cool: .09, fade: between(.12, .14) })
    lay('steam', { from: between(.05, .3), at: .1, db: -21, pitch: .7, length: .6, rise: .07, fade: .14, hold: .1 })
    const back = between(.37, .39)
    lay('barrel', { take: [4, 5, 6], at: back, db: -17, pitch: .7, fade: .06 })
    lay('coupler', { at: back + .002, db: -17, pitch: .52, length: .1 })
    lay('ratchet', { take: clacks, at: back + between(.1, .12), db: -20, pitch: .5 })
    open(s, -6)
  }, 1.6)
  add('piledriver.far', 'tool', 4, 1, -12, ({ lay, thump, gas, between }) => {
    lay('shotgun', { take: [3, 4, 5, 6], db: 1, pitch: between(.48, .58), swell: .35, low: 1400 })
    lay('rifle', { take: [8, 9, 4, 10], at: between(.001, .005), db: 2, pitch: between(.45, .52), swell: .4, low: 1400 })
    lay('exhaust', { take: [1, 3, 5, 6], from: .006, at: between(.004, .01), db: 1, pitch: between(.62, .68), low: 900 })
    thump({ db: -5, from: 92, to: 44, slide: .05, fade: .1, rise: .004, drive: 2 })
    gas({ at: .025, db: -9, bright: 800, dark: 130, cool: .1, fade: .17 })
  }, 1.6)
  // The relay that sets off the slug: two plates that meet.
  add('piledriver.alt', 'tool', 5, .4, -16, ({ lay, thump, between }) => {
    lay('slam', { take: [3, 4], from: .003, pitch: between(.8, .9), fade: .03 })
    lay('coupler', { db: -4, pitch: between(.56, .62), length: .1 })
    thump({ db: -3, from: 120, to: 66, slide: .012, fade: .03 })
    lay('ratchet', { take: clacks, at: between(.052, .06), db: -9, pitch: .56 })
    lay('coupler', { at: between(.098, .11), db: -11, pitch: .7, length: .08 })
  })

  // A rod driven by a whole magazine at once: a crack like a whip, and the line it leaves ringing.
  add('plumbline.fire', 'tool', 5, 1.1, -12.5, ({ n, lay, thump, gas, air, between }) => {
    lay('rifle', { take: [10, 11, 12, 6, 7], db: 2, pitch: between(.92, 1.04), swell: .2, high: 90, fade: .08, hold: .02 })
    lay('pistol', { take: [9, 7, 3, 10, 5], at: between(0, .001), db: 1, pitch: between(1.1, 1.24), swell: .2, high: 300, fade: .03 })
    lay('rifle', { take: [0, 1, 2, 3], from: .0055, at: .0008, db: 0, pitch: between(1.35, 1.5), high: 1700, fade: .013 })
    lay('plate', { take: [0, 2, 8], db: -5, pitch: between(1.1, 1.3), high: 1500, fade: .03 })
    lay('shotgun', { take: [0, 1, 2], at: .009, db: -7, pitch: between(.66, .72), swell: .3, low: 800, fade: .1, hold: .03 })
    thump({ at: .002, db: -7, from: between(150, 165), to: 54, slide: .02, fade: .05 })
    lay('anvil', { take: [1, 0, 2][n % 3], at: .002, db: -19, pitch: between(1.5, 1.6), fade: .12 })
    air({ at: .02, db: -19, hz: 3400, sweep: .22, q: 2.2, length: .42, rise: .04, curve: 1.5 })
    gas({ at: .01, db: -12, bright: 5200, dark: 260, cool: .05, fade: .09 })
    lay('ratchet', { take: [0, 1, 2], at: between(.33, .35), db: -22, pitch: .8 })
    lay('coupler', { at: between(.41, .43), db: -21, pitch: .92, length: .08 })
  }, 1.5)
  add('plumbline.far', 'tool', 4, 1, -12, ({ lay, thump, gas, between }) => {
    // The rod is faster than sound: its crack comes first, the report of the muzzle after it.
    lay('rifle', { take: [10, 11, 12, 6], pitch: between(1.05, 1.15), high: 300, low: 5200, swell: .2, fade: .014 })
    const late = between(.052, .064)
    lay('rifle', { at: late, db: -1, pitch: between(.66, .72), swell: .5, low: 1500 })
    lay('pistol', { take: [3, 7, 9, 5], at: late + between(.001, .005), db: -1, pitch: between(.56, .64), swell: .5, low: 1600 })
    lay('shotgun', { take: [0, 1, 2], at: late + .008, db: -4, pitch: .6, swell: .4, low: 500 })
    thump({ at: late, db: -8, from: 120, to: 52, slide: .03, fade: .065, rise: .003 })
    gas({ at: late + .01, db: -12, bright: 1100, dark: 170, cool: .07, fade: .13 })
  }, 1.4)
  // The glass turns into place. Only its owner hears it.
  add('plumbline.alt', 'tool', 4, .26, -22, ({ lay, air, between }) => {
    lay('ratchet', { take: [0, 1, 2], pitch: between(1.1, 1.2), length: .05, fade: .012 })
    air({ at: .006, db: -14, hz: 1500, sweep: 1.5, q: 1.4, length: .09 })
    lay('ratchet', { take: [6, 7, 9], at: between(.074, .082), db: -3, pitch: between(1.15, 1.25) })
    lay('small', { take: [1, 2], at: .083, db: -12, pitch: 1.2, fade: .012 })
  })

  // What a hand hears of its own tool: an empty hammer, a tool that comes up, a slow one that is ready again.
  const grips = {
    riveter: { weight: .92, hammer: clacks, stop: 'coupler' }, breaker: { weight: .66, hammer: clacks, stop: 'coupler' },
    arc: { weight: 1.08, hammer: [11, 12], stop: 'steel' }, piledriver: { weight: .5, hammer: clacks, stop: 'slam' },
    plumbline: { weight: 1.16, hammer: [0, 1, 2], stop: 'coupler' },
  }
  for (const [tool, { weight, hammer, stop }] of Object.entries(grips)) {
    const stops = stop === 'slam' ? [3, 4] : stop === 'steel' ? [1, 4, 5] : undefined
    add(tool + '.dry', 'detail', 4, .2, -21, ({ lay, thump, weave, between }) => {
      lay('ratchet', { take: hammer, pitch: weight * between(.96, 1.04), length: .06 })
      thump({ at: .001, db: -10, from: 160 * weight + 60, to: 90, slide: .008, fade: .012 })
      lay('coupler', { at: between(.026, .034), db: -5, pitch: weight, length: .06, fade: .014 })
      if (tool === 'arc') weave('weld', { at: .004, db: -9, length: .07, grain: .011, high: 1000, fade: .014 })
      if (tool === 'riveter' || tool === 'breaker') lay('steam', { from: .1, at: .008, db: -17, length: .08, rise: .006, fade: .018 })
    })
    add(tool + '.raise', 'detail', 4, .36, -20, ({ lay, thump, weave, between }) => {
      lay('leather', { db: -11, length: .16, pitch: between(.9, 1.05), rise: .02, fade: .05, hold: .06, high: 160 })
      lay('strap', { at: .02, db: -12, length: .18, pitch: between(.9, 1.05), fade: .06, hold: .05 })
      const t = between(.108, .124)
      lay(stop, { take: stops, at: t, pitch: weight * between(.94, 1.02), fade: .03, length: .1 })
      thump({ at: t, db: -5, from: 130 * weight + 30, to: 64, slide: .014, fade: .024 })
      lay('ratchet', { take: hammer, at: t + between(.042, .054), db: -5, pitch: weight * 1.05 })
      if (tool === 'arc') weave('mains', { take: 0, at: t + .01, db: -10, length: .2, grain: .05, rise: .05, fade: .05, hold: .06, low: 2000 })
    })
    if (!['piledriver', 'breaker', 'plumbline'].includes(tool)) continue
    // It seats 100 ms in: events.ts starts it that much before the tool is ready.
    add(tool + '.ready', 'body', 4, .25, -18.5, ({ lay, thump, tune, between }) => {
      lay('scrape.metal', { take: 0, from: between(.1, 1.2), db: -13, pitch: weight, length: .1, rise: .05, high: 300 })
      lay(stop, { take: stops, at: .1, pitch: weight * between(.97, 1.03), length: .1, fade: .024 })
      thump({ at: .1, db: -4, from: 150 * weight + 20, to: 62, slide: .012, fade: .022 })
      lay('barrel', { take: [0, 1, 2], at: .1, db: 1, pitch: between(.95, 1.05), fade: .04 })
      lay('ratchet', { take: hammer, at: .112, db: -6, pitch: weight * 1.1 })
      // The guns are thin around 680 Hz, so here it is heard in the middle of a fight.
      tune('bell', 680, 1, 6)
    })
  }
}
