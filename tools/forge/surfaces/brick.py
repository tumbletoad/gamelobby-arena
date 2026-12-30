"""Firebrick of an old kiln, 300 by 100 mm in half bond with a course of headers after every five. The heat has burned each
brick a little differently: a few are overburned, dark and almost glazed. The joints are thin and full of soot."""
import numpy as np
from lib.field import Field, F, mix, ranked, rounded, scale, step

W, H = 0.3, 0.1


def make():
    f = Field(2.4, seed=97)
    rows, cols = round(f.m / H), round(f.m / W)
    row = np.floor(f.y / H).astype(np.int32)
    head = row % 6 == 5
    wide = np.where(head, W / 2, W)
    x = f.x + np.where(head, W / 4, (row % 2) * W / 2)
    col = np.floor(x / wide).astype(np.int32)
    ident = (row % rows) * cols * 2 + col % np.where(head, cols * 2, cols)
    dx, dy = (x - (col + 0.5) * wide).astype(F), (f.y - (row + 0.5) * H).astype(F)
    n = rows * cols * 2
    r = f.rng(1)
    pick = lambda a, b: r.uniform(a, b, n)[ident].astype(F)
    lean = lambda s: r.normal(0, s, n)[ident].astype(F)
    turn = lean(0.0045)
    ox, oy = dx + turn * dy + pick(-0.0011, 0.0011), dy - turn * dx + pick(-0.0010, 0.0010)
    chew = f.noise(2, 0.05, 0.003, 1.3) * 0.0009
    d = rounded(ox, oy, wide - 0.0075 - pick(0, 0.002), H - 0.0075 - pick(0, 0.0015), 0.006) + chew
    # Corners break off, more often at some bricks than at others.
    lucky = r.random(n)[ident].astype(F)
    corner = np.exp(-np.hypot(np.abs(ox) - wide / 2, np.abs(oy) - H / 2) / 0.016)
    bite = f.noise(3, 0.045, 0.003, 1.2) * 0.5 + corner * 2.0 * step(0.6, 0.98, lucky)
    body = step(-0.0003, 0.0016, d)
    chip = step(1.55, 1.72, bite) * body

    burned = step(0.93, 0.965, r.random(n)[ident].astype(F))
    clay, grain = f.noise(4, 0.02, 0.0025, 1.0), f.noise(5, 0.005, 0.0022, 0.3)
    grog = np.zeros_like(d)
    f.stamp(grog, f.scatter(6, 5200, 0.0014, 0.0042, 2.6), lambda x, y, s, a, b: np.clip(1.25 - np.hypot(x, y * (1 + a * 0.7)) / s, 0, 1), 'max')
    pits = np.zeros_like(d)
    f.stamp(pits, f.scatter(7, 1500, 0.0014, 0.0055, 2.6), lambda x, y, s, a, b: np.sqrt(np.clip(1 - (x * x + (y * (1.1 + b)) ** 2) / (s * s), 0, 1)) * s * 0.5, 'max')
    edge = np.clip(1 - d / 0.007, 0, 1) ** 2.0
    top = 0.0042 + pick(-0.0009, 0.0009) + lean(0.0050) * dx + lean(0.0085) * dy - edge * 0.0030 + f.noise(8, 0.12, 0.02, 1.9) * 0.00032 + clay * 0.00010 + grain * 0.00004 - pits * 0.8
    joint = f.noise(9, 0.02, 0.002, 1.0) * 0.00028
    h = body * top + (1 - body) * joint - f.blur(chip, 0.001) * (0.0022 + clay * 0.0004)
    ao = f.occlusion(h, 0.018, 1.25)

    tone, hue = pick(-1, 1), pick(-1, 1)
    base = mix(np.array([0.292, 0.212, 0.154]), np.array([0.238, 0.166, 0.120]), step(-1.4, 1.4, tone + clay * 0.18 + f.noise(10, 0.2, 0.01, 1.4) * 0.35))
    base = base * (1 + hue[..., None] * np.array([0.035, -0.004, -0.05], F))
    base = mix(base, np.array([0.400, 0.330, 0.250]), grog * body * 0.42)
    # Fire dulls the middle of a brick less than its rim.
    rim = step(0.026, 0.002, d) * step(0.2, 0.9, r.random(n)[ident].astype(F))
    base = mix(base, base * np.array([0.72, 0.68, 0.66], F), rim * 0.55)
    base = mix(base, np.array([0.112, 0.092, 0.084]) * (1 + clay[..., None] * 0.08), burned * 0.5)
    base = mix(base, np.array([0.345, 0.245, 0.170]), chip * 0.8)
    base = scale(base, 1 + grain * 0.03)
    base = mix(np.array([0.185, 0.156, 0.126]) * (1 + joint[..., None] * 260), base, body)
    base = mix(base, np.array([0.060, 0.050, 0.042]), np.clip(step(0.97, 0.66, ao) * 0.5, 0, 1))
    soot = step(0.55, 0.98, ranked(f.noise(11, 0.9, 0.01, 1.3, (0.7, 1.5))))
    base = mix(base, base * np.array([0.72, 0.70, 0.68], F), soot * 0.5)
    rough = 0.90 + grain * 0.015 - burned * body * (0.30 - clay * 0.03) - rim * 0.05 + chip * 0.04
    return {'firebrick': dict(base=f.even(base, 0.4, 0.6), normal=f.normal(h), ao=ao, rough=np.clip(rough, 0.45, 1), height=h)}
