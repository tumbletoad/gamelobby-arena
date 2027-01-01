// Places that the shape, the rules, the art and the sound have to agree on. Metres, degrees and seconds.
// X grows to the east, Z to the south, Y up. The great mirror stands in the north, the plateau ends in the east.
import type { Point } from '../../src/map/contract.ts'

/** Floors: the yard, the upper round, and the gallery with the Crown. */
export const yard = 0
export const upper = 4.5
export const top = 9
/** The bottom of the Dish. */
export const bowl = -2

/** The furnace tower. Its head throws the light down on the arena. */
export const tower = { x: 1, z: 1, head: 38 }

export const stationNames = ['dish', 'lip', 'crown', 'kiln', 'throat'] as const
export type StationName = typeof stationNames[number]
export interface Station {
  /** Middle of the lit circle on its floor. */
  at: Point
  /** The mirror wheel that calls the light. `face` is the direction it looks to. */
  wheel: { at: Point; face: number }
  /** Where to stand when the middle is taken. */
  stand?: Point
  /** Places above that look down into the light. */
  perches: Point[]
  /** Shutters: tall frames that stand edge-on while the station sleeps and turn their face to it for the light. */
  shutters: Point[]
}
export const stations: Record<StationName, Station> = {
  // Open and low. Everybody sees it, nobody owns it.
  dish: { at: [-2.5, bowl, -17], wheel: { at: [-9, 1.3, -25.8], face: 180 }, perches: [[-3, upper, -27.2], [1, top, -9.3]], shutters: [[-13.4, 0, -13.2], [8.3, 0, -20.2]] },
  // A slab over the drop. A shove ends the argument.
  lip: { at: [25.5, yard, 3], wheel: { at: [12, 1.3, -1.8], face: 270 }, perches: [[15.4, upper, -2], [11, upper, 1]], shutters: [[20.2, 0, -0.4], [19.9, 0, 7.2]] },
  // High and in everybody's eyes.
  crown: { at: [13, top, 22], wheel: { at: [9.6, 1.3, 16.9], face: 0 }, perches: [[4.6, top, 9.8]], shutters: [[9, top, 18.4], [17.1, top, 25.6]] },
  // A round tower without a roof: three doors below, a narrow balcony above.
  kiln: { at: [-21, yard, 2], stand: [-22.6, yard, 3.6], wheel: { at: [-14, 1.3, 6.05], face: 240 }, perches: [[-14.4, upper, 2], [-21, upper, 8.6], [-21, upper, -4.6]], shutters: [[-11.9, 0, -5.2], [-11.9, 0, 9.2]] },
  // Under the furnace: the hearth below and the ring above, joined by the hole that the light falls through.
  throat: { at: [1, yard, 1], wheel: { at: [-3.2, 1.3, -3.2], face: 225 }, perches: [[1, upper, 5], [1, upper, -3], [4.8, upper, 1]], shutters: [[7.9, 0, 7.9], [-5.9, 0, 7.9]] },
}

/** The course of the light, burned into the floor: places and the lines between them. */
export const track: { places: Record<string, Point>; lines: [string, string][] } = {
  places: {
    dish: stations.dish.at, lip: stations.lip.at, crown: stations.crown.at, kiln: stations.kiln.at, throat: stations.throat.at,
    'dish/south': [0.1, 0, -8.7], 'dish/south foot': [-1.1, bowl, -12.6],
    'dish/east': [4.6, 0, -12.2], 'dish/east foot': [1.2, bowl, -14.5],
    'dish/west': [-10.3, 0, -13.5], 'dish/west foot': [-6.6, bowl, -15.1],
    'tower/north': [1, 0, -7], 'tower/east': [9, 0, 1.6], 'tower/south': [1, 0, 9.4], 'tower/west': [-7, 0, 1.4],
    lane: [10.6, 0, -6.6],
    'draught foot': [10.5, 0, 12.6], 'draught top': [10.5, top, 12.6],
    'yard/west': [-9.5, 0, 12.2], 'kiln/south': [-21, 0, 11.6], 'kiln/north': [-21, 0, -7.6],
  },
  lines: [
    ['dish', 'dish/south foot'], ['dish/south foot', 'dish/south'], ['dish/south', 'tower/north'], ['tower/north', 'throat'],
    ['dish', 'dish/east foot'], ['dish/east foot', 'dish/east'], ['dish/east', 'lane'], ['lane', 'lip'],
    ['dish', 'dish/west foot'], ['dish/west foot', 'dish/west'], ['dish/west', 'kiln/north'], ['kiln/north', 'kiln'],
    ['throat', 'tower/east'], ['tower/east', 'lip'],
    ['throat', 'tower/south'], ['tower/south', 'draught foot'], ['draught foot', 'draught top'], ['draught top', 'crown'],
    ['throat', 'tower/west'], ['tower/west', 'kiln'],
    ['draught foot', 'lip'],
    ['kiln', 'kiln/south'], ['kiln/south', 'yard/west'], ['yard/west', 'draught foot'],
  ],
}

/**
 * Brass where the light itself never travels: a spoke to every opening of the Ring, the Span, and the ways over the Field, the ledge, the Sill and the
 * Bellows, so that from everywhere something on the floor says where the light is. Each is a row of needles, `pitch` metres apart. See gleam.ts.
 */
const [near, far] = [1.05, 2.1], walk = (degrees: number): Point => [-2 + 41.1 * Math.sin(degrees * Math.PI / 180), upper, 13 - 41.1 * Math.cos(degrees * Math.PI / 180)]
const corner: Record<string, Point> = {
  'ring/east': [8.5, upper, 1], 'ring/south': [1, upper, 8.5], 'ring/north': [1, upper, -6.5], 'ring/west': [-1.9, upper, 1], span: [-15, upper, 2],
  'ramp/foot': [1, 0, 13], 'ramp/head': [1, upper, 24], 'field/turn': [-0.9, upper, 26], 'field/back': [-0.9, upper, 28.8], 'field/corner': [26.6, upper, 27.4],
  'field/stair': [26.6, upper, 23.5], 'field/front': [26.8, upper, 20.2], 'field/brink': [5.2, upper, 20.2], 'climb/head': [26.9, upper, 17], 'climb/foot': [26.9, 0, 8.5],
  'ledge/south': [-29.7, upper, 17], 'ledge/kiln': [-27.4, upper, 2], 'ledge/north': [-29.7, upper, -14.5], 'court/head': [-28, upper, -17.6], 'court/foot': [-19.4, 0, -17.6],
  'pass/south': [7.7, upper, 28.8], 'pass/north': [7.7, upper, 20.2], sill: walk(-3), 'bridge/north': [16, upper, -21.8], 'bridge/roof': [16, upper, -8.5], landing: [13.5, upper, -2.4],
}
export const ways: { pitch: number; points: Point[] }[] = [
  { pitch: near, points: [[3.9, upper, 1], corner['ring/east']!] }, { pitch: near, points: [[1, upper, 3.9], corner['ring/south']!] }, { pitch: near, points: [[1, upper, -1.9], corner['ring/north']!] },
  { pitch: near, points: [corner['ring/west']!, [-6.4, upper, 1], [-7.4, upper, 2], corner.span!] },
  { pitch: far, points: [track.places['tower/south']!, corner['ramp/foot']!, corner['ramp/head']!, [-0.9, upper, 24], corner['field/turn']!, corner['field/back']!, corner['pass/south']!, [22.8, upper, 28.8], corner['field/corner']!, corner['field/stair']!, corner['field/front']!, corner['climb/head']!, corner['climb/foot']!] },
  { pitch: far, points: [corner['field/front']!, corner['pass/north']!, corner['field/brink']!] }, { pitch: far, points: [corner['pass/south']!, corner['pass/north']!] },
  { pitch: far, points: [corner['field/turn']!, [-8, upper, 28.6], [-17.4, upper, 28.6], [-24.6, upper, 24.6], corner['ledge/south']!, [-29.7, upper, 8.2], [-28.4, upper, 6.3], [-26.7, upper, 5.3], corner['ledge/kiln']!, [-26.7, upper, -1.3], [-28.4, upper, -2.3], [-29.7, upper, -4.2], corner['ledge/north']!, corner['court/head']!, ...[-36, -29, -21.5, -14, -6.7].map(walk), corner.sill!, ...[4, 11.5, 18.8, 23.5].map(walk), corner['bridge/north']!, corner['bridge/roof']!, [16, upper, -4.6], corner.landing!, [10.4, upper, -0.6], corner['ring/east']!] },
  { pitch: far, points: [corner['court/foot']!, track.places['dish/west']!] }, { pitch: far, points: [[17.6, 0, -17], [8.8, 0, -16.6], [6, 0, -15], track.places['dish/east']!] }, { pitch: far, points: [[14, 0, 20], track.places['draught foot']!] },
]
/** How one gets on where no brass lies: over a stair, or with a leap down, which leads one way only. */
export const links: { from: Point; to: Point; leap?: true }[] = [
  { from: corner['field/stair']!, to: stations.crown.at }, { from: corner['field/turn']!, to: stations.crown.at }, { from: corner['climb/foot']!, to: stations.lip.at }, { from: corner['court/head']!, to: corner['court/foot']! },
  ...[[3.9, upper, 1], [1, upper, 3.9], [1, upper, -1.9], corner['ring/west']!].map(from => ({ from: from as Point, to: stations.throat.at, leap: true as const })),
  { from: corner['ring/east']!, to: track.places['tower/east']!, leap: true }, { from: corner['ring/south']!, to: track.places['tower/south']!, leap: true }, { from: corner['ring/north']!, to: track.places['tower/north']!, leap: true },
  { from: corner.span!, to: stations.kiln.at, leap: true }, { from: corner['ledge/kiln']!, to: stations.kiln.at, leap: true }, { from: corner.sill!, to: stations.dish.at, leap: true },
  { from: corner['field/brink']!, to: corner['ramp/foot']!, leap: true }, { from: corner['bridge/roof']!, to: track.places.lane!, leap: true }, { from: corner.landing!, to: track.places['tower/east']!, leap: true },
]

/** The lit space around the middle of the light. */
export const light = {
  radius: 4,
  /** Reach below and above the floor it stands on. A Ram jump stays inside. */
  below: 2, above: 5.6,
  /** The Throat holds two floors. */
  throat: 8.4,
  speed: 6.5,
}

/**
 * Columns of hot air. A runner inside rises at `speed` until `high`, and flies on from there.
 * `hold` is how strongly the air stops sideways movement, per second. It ends 1.5 m below the top, where one steers out.
 */
export interface Vent { x: number; z: number; radius: number; low: number; high: number; speed: number; hold: number }
export const vents: Record<string, Vent> = {
  // Between the gallery and the Crown. Steer north or south.
  draught: { x: 10.5, z: 12.6, radius: 1.7, low: 0, high: 7.7, speed: 11, hold: 6 },
  // Through the roof of the Bellows.
  bellows: { x: 18.4, z: -8.5, radius: 1.4, low: 0, high: 3.4, speed: 10.4, hold: 6 },
  // From the far corner of the west yard to the Field or the ledge.
  sigh: { x: -25.2, z: 14.3, radius: 1.6, low: 0, high: 3.4, speed: 10.4, hold: 6 },
  // Out of the cliff, in the gap of the catwalk. It also returns those who fall beside it.
  breath: { x: 26.9, z: -9.85, radius: 2.2, low: -13, high: -0.2, speed: 6.6, hold: 0 },
}

/** Mirrors that always turn their face to the light. */
export const mirrors: Point[] = [
  [-20.5, upper, 22.5], [-12.5, upper, 25.4], [-5.6, upper, 21.4],
  [-19.6, 0, -9.8], [9.4, 0, -13.2], [15.2, 0, 11.4], [-8.4, 0, 13.4],
]
/** Half length and height of the panes. */
export const pane = { half: 2.5, high: 3.6, thick: 0.4 }
export const shutter = { half: 1.9, high: 3.2, thick: 0.4 }
