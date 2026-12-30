"""Concrete cast against smooth panels of 1.5 by 1 m. The seams sweat a dark line, each panel sits a hair off its
neighbour, and the ties that held the two sides together leave plugged holes."""
import numpy as np
from lib.field import Field, F, mix, ranked, rounded, scale, step


def make():
    f = Field(3.0, seed=11)
    ident, dx, dy, n = f.grid(1.5, 1.0)
    r = f.rng(1)
    wave = f.noise(2, 0.5, 0.05, 2) * 0.0004
    side = rounded(dx + wave, dy + wave, 1.5, 1.0, 0.0005)
    tone = (r.permutation(n) / (n - 1) * 2 - 1)[ident].astype(F)
    # Panels: small steps in depth, a slight belly between the supports.
    h = r.uniform(-0.0009, 0.0009, n)[ident] + r.uniform(-0.0012, 0.0012, n)[ident] * dx + r.uniform(-0.001, 0.001, n)[ident] * dy
    h = h + f.noise(3, 0.9, 0.12, 2.2) * 0.00045 + f.noise(4, 0.05, 0.004, 1.4) * 0.00005 + f.noise(5, 0.004, 0.0016, 0.3) * 0.000022
    along = f.noise(6, 0.4, 0.006, 1.2)
    lip = np.exp(-(side / 0.0016) ** 2)
    h = h + lip * np.where(along > 0.1, 0.0013 * step(0.1, 1.2, along), -0.0016 * step(0.1, -1.0, along))
    sweat = np.exp(-side / 0.012) * (0.55 + 0.45 * step(-1.2, 0.8, along))
    honey = np.exp(-side / 0.022) * step(1.15, 1.75, f.noise(7, 0.25, 0.02, 1.2))
    pits = f.cells(8, 0.007)[0]
    h = h - honey * step(0.0036, 0.001, pits) * 0.0022
    # Ties, four to a panel.
    tx, ty = np.abs(dx) - 0.375, np.abs(dy) - 0.25
    q = np.sqrt(tx * tx + ty * ty)
    which = (ident * 4 + (dx > 0) * 2 + (dy > 0)).astype(np.int32)
    plug = r.uniform(0.004, 0.011, n * 4)[which]
    rim = f.noise(9, 0.02, 0.003, 1.0) * 0.0005
    cone = step(0.0150, 0.0125, q + rim)
    h = h - cone * plug + np.exp(-((q - 0.0165) / 0.0018) ** 2) * 0.0005
    inside = step(0.0130, 0.0118, q + rim)
    h = h + inside * f.noise(10, 0.006, 0.0016, 0.5) * 0.00028
    # Air holes gather toward the top of every pour and along the edges.
    dens = np.clip(0.08 + 0.75 * step(0.1, 0.48, -dy) * step(0.3, 0.8, ranked(f.noise(11, 0.5, 0.05, 1.3))) + 0.25 * np.exp(-side / 0.05), 0, 1)
    holes = np.zeros_like(h)
    f.stamp(holes, f.scatter(12, 1500, 0.0009, 0.0062, 2.7, dens),
            lambda x, y, s, a, b: np.sqrt(np.clip(1 - (x * x + (y * (1 + 0.5 * a)) ** 2) / (s * s), 0, 1)) * s * (0.5 + 0.4 * b), 'max')
    h = h - holes * (1 - cone)
    nails = np.zeros_like(h)
    spots = [(x * 0.25 + 0.125 + r.normal(0, 0.008), (k + e) * 1.0 + s * 0.028, 0.0028) for k in range(3) for e, s in ((0, 1), (1, -1)) for x in range(12)]
    f.stamp(nails, spots, lambda x, y, s: step(s, s * 0.6, np.sqrt(x * x + y * y)), 'max')
    h = h + nails * 0.00035
    # Hairline cracks from shrinkage, only a few.
    crack = np.abs(f.noise(13, 0.8, 0.02, 2.0))
    crack = step(0.030, 0.004, crack) * step(1.2, 1.9, f.noise(14, 0.8, 0.15, 1.8))
    h = h - crack * 0.0004

    ao = f.occlusion(h, 0.02, 1.3)
    cavity = step(0.99, 0.7, ao)
    cloud = f.noise(20, 0.6, 0.012, 1.45)
    marble = np.abs(f.warp(f.noise(21, 0.35, 0.02, 1.3), f.noise(22, 0.3, 0.05, 1.8) * 0.05, f.noise(23, 0.3, 0.05, 1.8) * 0.05))
    speck = f.noise(24, 0.004, 0.0016, 0.2)
    pale, cool = np.array([0.445, 0.432, 0.405]), np.array([0.375, 0.372, 0.357])
    base = mix(pale, cool, step(-1.6, 1.8, cloud * 0.8 + tone * 0.6))
    base = scale(base, np.clip(1 + tone * 0.055 - step(0.35, 0.0, marble) * 0.05 + speck * 0.018, 0.6, 1.3))
    base = mix(base, np.array([0.235, 0.232, 0.222]), np.clip(sweat * 0.62 + honey * 0.25, 0, 0.8))
    drip = f.run(step(0.013, 0.011, q) * step(0.55, 0.95, r.random(n * 4)[which]), 0.10, f.noise(25, 0.1, 0.01, 1.3) * 0.06)
    drip = f.blur(drip, 0.0025, 0.004) * step(-1.0, 1.0, f.noise(26, 0.03, 0.003, 1.0, (0.3, 3)))
    base = mix(base, np.array([0.21, 0.125, 0.075]), np.clip(drip, 0, 1) * 0.42)
    base = mix(base, np.array([0.30, 0.292, 0.27]), inside * 0.55)
    base = mix(base, np.array([0.19, 0.12, 0.08]), nails * 0.5)
    base = scale(base, 1 - cavity * 0.35 - crack * 0.45)
    rough = 0.66 + cloud * 0.035 + step(0.35, 0, marble) * 0.05 + sweat * 0.12 + honey * 0.15 + inside * 0.2 + speck * 0.012
    return {'concrete_cast': dict(base=f.even(base, 0.35, 0.6), normal=f.normal(h), ao=ao, rough=np.clip(rough, 0.45, 0.95), height=h)}
