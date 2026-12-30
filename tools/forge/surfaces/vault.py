"""Floor lights: thick blocks of green glass in a frame of cast iron, four to a metre. Daylight comes through them, sight does not. Boots have
frosted them, so they do not mirror the sky, and what the brooms left lies along the iron."""
import numpy as np
from lib.field import Field, F, mix, rounded, scale, step


def make():
    f = Field(1.0, 1024, seed=163)
    ident, dx, dy, n = f.grid(0.25, 0.25)
    r = f.rng(1)
    pick = lambda a, b: r.uniform(a, b, n)[ident].astype(F)
    d = rounded(dx, dy, 0.204, 0.204, 0.030)                         # metres inside the edge of the glass
    block = step(-0.0004, 0.0010, d)
    dome = 1 - np.clip(1 - d / 0.016, 0, 1) ** 2.2
    wave = f.noise(2, 0.12, 0.02, 1.8) * 0.00009
    glass = 0.0016 * dome - 0.0010 + wave + pick(-0.0002, 0.0002)
    # The iron between them carries a row of low studs, so nobody slips.
    p = 0.025
    sx, sy = (f.x + p / 2) % p - p / 2, (f.y + p / 2) % p - p / 2
    stud = step(0.0062, 0.0036, np.hypot(sx, sy)) * step(-0.004, -0.009, d)
    cast = f.noise(3, 0.02, 0.0025, 1.0) * 0.00005
    h = np.where(block > 0.5, glass, stud * 0.0011 + cast)
    h = f.blur(h.astype(F), 0.0006)
    ao = f.occlusion(h, 0.010, 1.4)

    worn = step(-1.6, 1.8, f.noise(4, 0.16, 0.006, 1.3)) * step(0.004, 0.045, d)
    seeds = step(2.5, 3.1, f.noise(5, 0.010, 0.0026, 0.5)) * block       # bubbles from the melt
    # The thick edge gathers the green of the iron around it. In the sun the brightest block stays below sunlit concrete, or the floor looks like a row of lamps.
    core = step(0.0, 0.050, d)
    tone = pick(-1, 1)
    pane = mix(np.array([0.095, 0.163, 0.137]), np.array([0.206, 0.272, 0.237]), core)
    pane = scale(pane, 1 + tone * 0.07 + f.noise(6, 0.08, 0.01, 1.5) * 0.02)
    pane = mix(pane, np.array([0.250, 0.297, 0.262]), worn * 0.45)
    pane = mix(pane, np.array([0.36, 0.42, 0.37]), seeds * 0.5)
    iron = scale(np.array([0.078, 0.104, 0.088]) * np.ones((f.n, f.n, 1), F), 1 + f.noise(7, 0.25, 0.004, 1.2) * 0.13)
    iron = mix(iron, np.array([0.260, 0.262, 0.250]), stud * step(-0.8, 1.4, f.noise(8, 0.12, 0.01, 1.3)) * 0.75)
    dust = np.clip(step(0.97, 0.72, ao) * 0.9 + step(1.2, 2.8, f.noise(9, 0.2, 0.006, 1.2)) * 0.35, 0, 1)
    base = mix(iron, pane, block)
    base = mix(base, np.array([0.225, 0.200, 0.155]), dust * 0.42)
    rough = mix(0.52 - stud * 0.12 + f.noise(10, 0.1, 0.004, 1.1) * 0.03, 0.31 + worn * 0.24 + seeds * 0.1, block)
    rough = mix(rough, np.full_like(h, 0.85), dust * 0.6)
    metal = (1 - block) * np.clip(0.25 + stud * 0.6 - dust * 0.6, 0, 0.9)
    return {'vault_light': dict(base=base, normal=f.normal(h), ao=ao, rough=np.clip(rough, 0.12, 0.95), metal=metal)}
