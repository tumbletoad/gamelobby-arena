// Places in every map for the checks of the rooms: the ear, a shot in the same space 8 m and 24 m away, and one behind a wall.
const eye = 1.62
const at = (x, y, z, yaw = 0) => ({ x, y: y + eye, z, yaw })
const shot = (x, y, z) => ({ x, y: y + 1.12, z })
export const places = {
  sluice: {
    hall: { ear: at(9, 0, 3, 90), near: shot(3, 0, 8), far: shot(-11, 0, -8) },
    culvert: { ear: at(-16, -4.1, -4, 270), near: shot(-9, -4.1, -4) },
    chamber: { ear: at(-27, -4.1, 5, 0), near: shot(-27, -4.1, -3) },
    gallery: { ear: at(-27, 4.5, 15.6, 90), near: shot(-35, 4.5, 15.6) },
    quay: { ear: at(-28, 0, -20, 90), near: shot(-36, 0, -20) },
  },
  heliostat: {
    yard: { ear: at(-9.5, 0, 12.2, 0), near: shot(-16, 0, 15), far: shot(-20, 0, -8) },
    throat: { ear: at(1, 0, 4, 0), near: shot(1, 0, -3) },
    ring: { ear: at(1, 4.5, 5, 0), near: shot(1, 4.5, -3) },
    kiln: { ear: at(-21, 0, 5, 0), near: shot(-21, 0, -1) },
    dish: { ear: at(-2.5, -2, -15, 0), near: shot(-2.5, -2, -21) },
    lip: { ear: at(25.5, 0, 3, 90), near: shot(18, 0, 3) },
  },
  counterweight: {
    deck: { ear: at(-24, 0, 3, 0), near: shot(-24, 0, -4), far: shot(22, 0, 3) },
    aisle: { ear: at(-4, 0, 8.8, 270), near: shot(4, 0, 9) },
    sump: { ear: at(-3, -5, 3, 0), near: shot(3, -5, -3) },
    head: { ear: at(-5, 4.5, 8, 0), near: shot(5, 4.5, 6) },
  },
}
