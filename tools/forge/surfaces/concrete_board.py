"""Concrete poured against rough sawn boards. The boards leave their grain, their joints leak a thin fin of grout,
and air trapped against the wood leaves small holes. Three ages share one relief."""
import numpy as np
from lib.field import Field, F, mix, ranked, scale, step


def boards(f, salt=10):
    """Lays boards of about 125 mm in rows with staggered ends. Returns per pixel: board value, position in the board, distance to its edges."""
    r = f.rng(salt)
    rows = 24
    w = r.uniform(0.8, 1.2, rows); w = w / w.sum() * f.m
    top = np.concatenate([[0], np.cumsum(w)])
    wavy = f.noise(salt + 1, 1.5, 0.3, 2) * 0.0006
    y = f.y + wavy
    row = np.clip(np.searchsorted(top, (y % f.m).ravel()).reshape(y.shape) - 1, 0, rows - 1)
    ay = (y % f.m) - top[row]
    width = w[row]
    count = np.array([1 if r.random() < 0.4 else 2 for _ in range(rows)])
    start = r.random(rows) * f.m
    split = np.where(count == 2, r.uniform(0.35, 0.65, rows), 1.0) * f.m
    ax = (f.x + f.noise(salt + 2, 0.3, 0.05, 2) * 0.0008 - start[row]) % f.m
    second = (count[row] == 2) & (ax > split[row])
    length = np.where(second, f.m - split[row], split[row])
    ax = np.where(second, ax - split[row], ax)
    ident = row * 2 + second
    side = np.minimum(ay, width - ay)
    end = np.minimum(ax, length - ax)
    return ident, ax.astype(F), ay.astype(F), width.astype(F), side.astype(F), end.astype(F)


def grain(f, ident, ax, ay, salt=20):
    """The print of sawn wood: growth rings cut lengthwise, a few knots, fibres and the marks of the saw."""
    r = f.rng(salt)
    n = 64
    heart = r.uniform(-0.05, 0.18, n)[ident]                       # where the core of the tree lies, across the board
    depth = r.uniform(0.012, 0.08, n)[ident]
    lean = r.uniform(-0.018, 0.018, n)[ident]
    ring = r.uniform(0.0068, 0.0120, n)[ident]
    slow = f.noise(salt + 1, 0.9, 0.12, 2, (3, 1)) * 0.0045
    fine = f.noise(salt + 2, 0.12, 0.012, 1.6, (7, 1)) * 0.0009
    d = depth + lean * ax + slow
    pull = np.zeros_like(d)
    for k in range(n):
        if r.random() < 0.55:
            kx, ky, kr = r.uniform(0.15, 1.3), r.uniform(0.02, 0.1), r.uniform(0.006, 0.014)
            here = ident == k
            dx, dy = (ax[here] - kx) / 2.1, ay[here] - ky
            pull[here] += np.exp(-(dx * dx + dy * dy) / (2 * (kr * 1.6) ** 2)) * r.uniform(0.018, 0.034)
    dist = np.sqrt((ay - heart) ** 2 + d * d) + fine + pull
    phase = (dist / ring) % 1
    late = step(0.35, 0.90, phase) * step(1.0, 0.93, phase)        # soft early wood, a hard dark line, then a sharp drop
    jump = np.abs(np.roll(dist, -1, 0) - dist)
    tight = np.where(jump < 0.01, np.hypot(jump, np.minimum(np.abs(np.roll(dist, -1, 1) - dist), 0.01)), 0) / ring
    late = late + (0.32 - late) * step(0.18, 0.34, f.blur(tight.astype(F), f.px))     # rings too fine to draw become a tone
    fibre = f.noise(salt + 3, 0.02, 0.0012, 0.7, (26, 1))
    saw = r.uniform(0.0075, 0.0140, n)[ident]
    tilt = r.uniform(-0.25, 0.25, n)[ident]
    bite = np.sin(2 * np.pi * (ax + tilt * ay + f.noise(salt + 4, 0.2, 0.03, 1.5) * 0.0007) / saw)
    rough = r.uniform(0.0, 1.0, n)[ident] ** 2.5
    patch = ranked(f.noise(salt + 5, 0.5, 0.05, 1.5, (2, 1)))
    return late, fibre, bite * rough * step(0.25, 0.85, patch), pull


def relief():
    f = Field(3.0, seed=7)
    ident, ax, ay, width, side, end = boards(f)
    late, fibre, saw, knot = grain(f, ident, ax, ay)
    r = f.rng(30)
    step_ = r.normal(0, 0.0015, 64)[ident]
    cup = r.uniform(-0.9, 0.9, 64)[ident] * 0.0011 * ((ay / width - 0.5) * 2) ** 2
    tone = r.uniform(-1.5, 1.5, 64)[ident].astype(F)
    worn = ranked(f.noise(31, 0.6, 0.02, 1.3))                     # how sharply the paste took the print
    sharp = 0.35 + 0.65 * step(0.1, 0.7, worn)
    h = step_ + cup + (late * 0.00052 + saw * 0.00016 + fibre * 0.00006) * sharp + knot * 0.01
    # Fins at the joints, broken off here and there.
    edge = np.minimum(side, end + 0.0006)
    along = f.noise(32, 0.35, 0.006, 1.2)
    stand = step(-0.6, 1.1, along)
    fin = np.exp(-(edge / (0.0009 + 0.0007 * stand)) ** 2) * stand
    ragged = 0.7 + 0.3 * f.noise(33, 0.01, 0.0025, 0.5)
    h = h + fin * 0.0021 * ragged
    leak = np.exp(-edge / 0.007) * step(0.2, 1.6, along)
    h = h + leak * 0.0005
    broken = np.exp(-(edge / 0.004) ** 2) * step(0.9, 1.5, f.noise(34, 0.12, 0.004, 1.0))
    sand = f.noise(35, 0.004, 0.0016, 0.3)
    h = h - broken * (0.0012 + 0.0004 * sand) + sand * 0.000035
    # Air holes, in clusters.
    dens = step(0.35, 0.95, ranked(f.noise(36, 0.9, 0.08, 1.4))) * 0.95 + 0.05
    holes = np.zeros_like(h)

    def hole(dx, dy, r, a, b):
        ang = a * 3.14
        u, v = dx * np.cos(ang) + dy * np.sin(ang), -dx * np.sin(ang) + dy * np.cos(ang)
        d = np.sqrt(u * u + (v * (1 + b * 0.8)) ** 2) / r
        return np.sqrt(np.clip(1 - d * d, 0, 1)) * r * (0.55 + 0.4 * b)
    f.stamp(holes, f.scatter(37, 1500, 0.0011, 0.0055, 2.6, dens), hole, 'max')
    h = h - holes
    return f, dict(height=h, ident=ident, tone=tone, late=late, fibre=fibre, fin=fin, leak=leak, broken=broken, sand=sand,
                   holes=step(0, 0.0012, holes), edge=edge, worn=worn, along=along, knot=step(0.004, 0.02, knot))


def make():
    f, s = relief()
    h = s['height']
    normal = f.normal(h)
    ao = f.occlusion(h, 0.02, 1.4)
    cavity = step(0.99, 0.72, ao)
    ridge = np.clip(f.edges(h, 0.004), 0, 1)
    cloud = f.flat(f.noise(50, 0.7, 0.02, 1.3, (3.5, 1)), 0.5)
    speck = f.noise(51, 0.004, 0.0016, 0.2)
    fleck = step(2.2, 3.4, f.noise(52, 0.006, 0.0022, 0.4))        # single dark grains of sand
    pale, cool, warm = np.array([0.455, 0.437, 0.402]), np.array([0.395, 0.392, 0.372]), np.array([0.43, 0.392, 0.335])

    def cement(mottle=1.0):
        c = mix(pale, cool, step(-1.4, 1.6, s['tone'] * 0.9 + cloud * 0.55))
        c = mix(c, warm, step(0.3, 2.0, s['tone'][::1] * 0.5 + f.noise(53, 0.5, 0.05, 1.4, (5, 1)) * 0.8) * 0.28)
        k = 1 + s['tone'] * 0.075 + cloud * 0.03 * mottle + speck * 0.022 - s['late'] * 0.07 + ridge * 0.07
        return scale(c, np.clip(k, 0.5, 1.4) * (1 - fleck * 0.25))

    base = cement()
    base = mix(base, np.array([0.52, 0.505, 0.47]), np.clip(s['fin'] * 0.35 + s['leak'] * 0.45, 0, 0.7))
    base = mix(base, np.array([0.33, 0.31, 0.275]), s['broken'] * 0.6)
    base = scale(base, 1 - cavity * 0.28 - s['holes'] * 0.22)
    rough = 0.80 + 0.05 * cloud * 0.6 + s['late'] * 0.03 - s['leak'] * 0.12 + s['broken'] * 0.1 + s['holes'] * 0.08
    out = {'concrete_board': dict(base=f.even(base), normal=normal, ao=ao, rough=rough, height=h)}

    # Years of rain: the skin of cement washes off, grime stays where water does not reach and settles in the grain.
    lee = f.run(np.clip(s['fin'] * 1.2 + s['holes'] * 0.4, 0, 1) * step(0.1, 0.8, f.noise(60, 0.3, 0.02, 1.2) * 0.5 + 0.5), 0.045,
                f.noise(61, 0.2, 0.01, 1.2) * 0.12)
    grime = np.clip(cavity * 0.9 + s['late'] * 0.22 + lee * 0.5 + step(0.0, 2.2, cloud + s['tone'] * 0.4) * 0.45, 0, 1)
    colony = f.noise(62, 0.05, 0.0012, 0.75)
    spots = step(0.9, 1.7, colony + cloud * 0.55 + lee * 0.9 + cavity * 0.6)
    w = scale(cement(1.3), np.full_like(h, 0.86))
    bare = step(0.55, 0.9, s['worn'] + ridge * 0.25)               # sand shows where the skin is gone
    grain_ = f.noise(63, 0.005, 0.0018, 0.2)
    w = mix(w, scale(np.array([0.40, 0.365, 0.31]) * np.ones((f.n, f.n, 1), F), 1 + grain_ * 0.13), bare * 0.5)
    w = mix(w, np.array([0.165, 0.158, 0.138]), grime * 0.62)
    w = mix(w, np.array([0.085, 0.088, 0.078]), spots * 0.5)
    w = scale(w, 1 + speck * 0.03 + ridge * 0.09)
    out['concrete_board_weathered'] = dict(base=f.even(w), rough=0.90 + bare * 0.04 - spots * 0.03 + grain_ * 0.015, ao=ao)

    # Water runs down the wall. It feeds algae, leaves lime at its edges and keeps the middle dark and smooth.
    start = step(1.35, 2.3, f.noise(70, 0.4, 0.012, 1.0, (0.5, 1.6))) * step(0.02, 0.0, s['edge'])
    wander = f.noise(71, 0.5, 0.02, 1.6) * 0.10 + (f.normal(f.blur(h, 0.002))[..., 0] - 0.5) * 1.2
    reach = 0.35 + 0.9 * ranked(f.noise(72, 1.0, 0.2, 1.5, (0.3, 3)))
    wet = f.run(start, reach, wander)
    film = np.clip(f.blur(wet, 0.006, 0.02) * 1.6, 0, 1)
    veil = f.noise(73, 0.12, 0.004, 1.0, (0.18, 3.5))
    film = np.clip(film * (0.75 + 0.3 * veil), 0, 1)
    broad = step(-0.2, 1.5, f.flat(f.noise(74, 1.4, 0.05, 1.5, (0.35, 2.5)), 0.9)) * 0.55
    damp = np.clip(film + broad * 0.7, 0, 1)
    rim = np.clip(f.blur(damp, 0.012) - damp, 0, 1)
    lime = step(0.03, 0.16, rim) * step(-0.3, 1.2, f.noise(75, 0.08, 0.004, 1.1, (0.4, 1.5)))
    t = mix(cement(1.2), out['concrete_board_weathered']['base'], 0.45)
    t = mix(t, scale(t, np.full_like(h, 0.5)) * np.array([0.98, 1.0, 0.95], F), damp * 0.85)
    green = np.clip(film * step(-0.4, 1.4, colony * 0.6 + veil * 0.6) + cavity * broad * 0.5, 0, 1)
    t = mix(t, np.array([0.066, 0.078, 0.046]), green * 0.55)
    t = mix(t, np.array([0.56, 0.55, 0.51]), lime * 0.5)
    out['concrete_board_stained'] = dict(base=f.even(t, 0.25, 0.8), rough=np.clip(0.88 - damp * 0.30 - film * 0.12 + lime * 0.1 + speck * 0.01, 0.4, 1), ao=ao)
    return out
