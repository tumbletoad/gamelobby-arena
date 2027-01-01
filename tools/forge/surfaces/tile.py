"""Glazed wall tile, 200 by 100 mm in half bond, set by hand. Every tile leans a little, so a wall catches the light in pieces.
Glaze thins at the edges, crazes with age and chips to the clay below."""
import numpy as np
from lib.field import Field, F, mix, ranked, rounded, scale, step


def make():
    f = Field(2.0, seed=23)
    ident, dx, dy, n = f.grid(0.2, 0.1, 0.5)
    r = f.rng(1)
    pick = lambda a, b: r.uniform(a, b, n)[ident].astype(F)
    turn = r.normal(0, 0.0035, n)[ident]
    ox, oy = dx + turn * dy + pick(-0.0007, 0.0007), dy - turn * dx + pick(-0.0006, 0.0006)
    ragged = f.noise(2, 0.02, 0.002, 1.2) * 0.00018
    d = rounded(ox, oy, 0.1968, 0.0968, 0.003) + ragged
    body = step(-0.0002, 0.0004, d)
    pillow = 1 - np.clip(1 - d / 0.0055, 0, 1) ** 2.4
    sag = f.noise(3, 0.12, 0.02, 2.0) * 0.00007 + f.noise(4, 0.02, 0.005, 1.6) * 0.000012
    top = 0.0021 * pillow + pick(-0.00035, 0.00035) + r.normal(0, 0.0042, n)[ident] * dx + r.normal(0, 0.0065, n)[ident] * dy + sag
    # Chips start at edges and corners, plus a few knocks in the middle of a tile.
    corner = np.exp(-np.hypot(np.abs(ox) - 0.0984, np.abs(oy) - 0.0484) / 0.010)
    hurt = f.noise(5, 0.03, 0.0025, 1.1)
    lucky = r.random(n)[ident]
    bite = hurt * 0.55 + corner * 2.1 * step(0.55, 0.95, lucky) + np.exp(-d / 0.004) * 1.15 * step(0.3, 1.0, lucky)
    chip = step(1.62, 1.72, bite) * body
    knocks = np.zeros_like(d)
    f.stamp(knocks, f.scatter(6, 26, 0.003, 0.011, 2.2), lambda x, y, s, a, b: step(1.0, 0.86, np.hypot(x, y * (1 + a * 0.6)) / s + 0.18 * np.sin(np.arctan2(y, x) * 3 + b * 6)), 'max')
    chip = np.maximum(chip, knocks * body)
    depth = f.blur(chip, 0.0008)
    clay = f.noise(7, 0.008, 0.002, 0.9)
    # One tile in thirty is cracked through.
    split = np.abs(ox * np.cos(pick(0, 3)) + oy * np.sin(pick(0, 3)) + f.noise(8, 0.06, 0.004, 1.5) * 0.004 + pick(-0.02, 0.02))
    split = step(0.00055, 0.0001, split) * (r.random(n)[ident] < 0.035) * body
    h = np.where(body > 0.5, top, 0) * 1.0
    grout = f.noise(9, 0.01, 0.002, 0.8) * 0.00012 + f.noise(10, 0.15, 0.02, 1.4) * 0.00016
    h = body * top + (1 - body) * grout - depth * (0.0009 + 0.00018 * clay) - split * 0.0007
    lost = step(1.5, 2.1, f.noise(11, 0.12, 0.004, 1.1)) * (1 - body)
    h = h - lost * 0.0022

    ao = f.occlusion(h, 0.012, 1.3)
    tone, hue = pick(-1, 1), pick(-1, 1)
    c1, c2, _, _ = f.cells(12, 0.011)
    web = step(0.00042, 0.00004, c2 - c1) * step(0.55, 0.9, ranked(f.noise(13, 0.5, 0.05, 1.3)) + (lucky - 0.5) * 0.5) * body
    pool = step(0.0065, 0.0008, d)                                   # thin glaze at the edge shows the clay
    speck = step(2.9, 3.5, f.noise(14, 0.004, 0.0018, 0.3)) * body
    grime = np.clip(step(0.98, 0.7, ao) * 0.7 + step(0.8, 2.2, f.noise(15, 0.5, 0.01, 1.2, (0.4, 1.6))) * 0.5, 0, 1)
    smear = f.noise(16, 0.25, 0.006, 1.1, (0.5, 1.5))
    shine = 0.10 + pick(-0.02, 0.05) + np.clip(smear, 0, 2) * 0.05 + web * 0.12 + pool * 0.05
    rough = mix(np.full_like(h, 0.88), shine, body)
    rough = mix(rough, np.full_like(h, 0.84), np.clip(chip + split, 0, 1))
    normal = f.normal(h)
    out = {}
    for name, deep, thin, soil in (('tile_cream', [0.560, 0.505, 0.385], [0.60, 0.53, 0.41], [0.30, 0.235, 0.15]),
                                   ('tile_sea', [0.098, 0.150, 0.130], [0.250, 0.310, 0.272], [0.035, 0.05, 0.04])):
        glaze = mix(np.array(deep), np.array(thin), np.clip(pool * 0.55 + 0.16 * (tone * 0.5 + 0.5) + 0.022 * f.noise(17, 0.05, 0.01, 1.5), 0, 1))
        glaze = scale(glaze, 1 + tone * 0.13) * (1 + hue[..., None] * np.array([0.045, 0.0, -0.05], F))
        glaze = mix(glaze, np.array(soil), web * 0.45 + speck * 0.5)
        g = scale(np.array([0.36, 0.345, 0.31]) * np.ones((f.n, f.n, 1), F), 1 + f.noise(18, 0.3, 0.004, 1.1) * 0.10)
        g = mix(g, np.array([0.13, 0.12, 0.10]), step(-0.3, 1.6, f.noise(19, 0.4, 0.02, 1.3)) * 0.6 + lost * 0.3)
        c = mix(g, glaze, body)
        c = mix(c, scale(np.array([0.50, 0.40, 0.295]) * np.ones((f.n, f.n, 1), F), 1 + clay * 0.07), chip)
        c = mix(c, np.array([0.06, 0.055, 0.045]), split * 0.85)
        c = mix(c, c * np.array([0.52, 0.49, 0.42], F), grime * 0.55)
        out[name] = dict(base=f.even(c, 0.3, 0.6))
    out['tile_cream'].update(normal=normal, ao=ao, rough=np.clip(rough + grime * body * 0.16, 0.07, 0.95))
    return out
