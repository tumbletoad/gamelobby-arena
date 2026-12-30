"""Large glazed stone, half a metre square, for floors that hold strong light. The glaze ran thick, so every slab is a small
dark mirror with a soft pillow, and it crazed in the heat. Two tones share one relief."""
import numpy as np
from lib.field import Field, F, mix, ranked, rounded, scale, step


def make():
    f = Field(2.0, seed=151)
    ident, dx, dy, n = f.grid(0.5, 0.5, 0.5)
    r = f.rng(1)
    pick = lambda a, b: r.uniform(a, b, n)[ident].astype(F)
    turn = r.normal(0, 0.0014, n)[ident]
    ox, oy = dx + turn * dy, dy - turn * dx
    chew = f.noise(2, 0.05, 0.003, 1.3)
    d = rounded(ox, oy, 0.494, 0.494, 0.006) + chew * 0.00035
    body = step(-0.0003, 0.0009, d)
    pillow = 1 - np.clip(1 - d / 0.013, 0, 1) ** 2.2
    # The glaze sagged in the kiln. Its slow waves bend what it reflects.
    sag = f.noise(3, 0.30, 0.06, 2.0) * 0.00016 + f.noise(4, 0.04, 0.010, 1.8) * 0.000014
    top = 0.0030 * pillow + pick(-0.0003, 0.0003) + r.normal(0, 0.0011, n)[ident] * dx + r.normal(0, 0.0011, n)[ident] * dy + sag
    lucky = r.random(n)[ident]
    corner = np.exp(-np.hypot(np.abs(ox) - 0.247, np.abs(oy) - 0.247) / 0.016)
    bite = f.noise(5, 0.05, 0.003, 1.1) * 0.5 + corner * 2.0 * step(0.5, 0.95, lucky) + np.exp(-d / 0.005) * 0.95 * step(0.35, 1.0, lucky)
    chip = step(1.62, 1.75, bite) * body
    depth = f.blur(chip, 0.0012)
    clay = f.noise(6, 0.010, 0.002, 0.9)
    c1, c2, _, _ = f.cells(7, 0.028)
    fine1, fine2, _, _ = f.cells(8, 0.009)
    old = ranked(f.noise(9, 0.6, 0.06, 1.4))
    web = np.maximum(step(0.00075, 0.0001, c2 - c1) * step(0.25, 0.7, old), step(0.0004, 0.00004, fine2 - fine1) * step(0.72, 0.95, old) * 0.7) * body
    grout = f.noise(10, 0.012, 0.0022, 0.8) * 0.00016 + f.noise(11, 0.2, 0.02, 1.4) * 0.00018
    h = body * top + (1 - body) * grout - depth * (0.0015 + 0.0003 * clay) - web * 0.00008
    ao = f.occlusion(h, 0.016, 1.3)

    tone, hue = pick(-1, 1), pick(-1, 1)
    pool = step(0.014, 0.001, d)
    drift = f.noise(12, 0.35, 0.03, 1.7)
    speck = step(2.7, 3.4, f.noise(13, 0.006, 0.0022, 0.4)) * body
    dust = np.clip(step(0.985, 0.75, ao) * 0.8 + step(0.9, 2.4, f.noise(14, 0.5, 0.008, 1.3)) * 0.35, 0, 1)
    smear = f.noise(15, 0.4, 0.008, 1.2)
    shine = 0.13 + pick(-0.02, 0.05) + np.clip(smear, 0, 2) * 0.05 + web * 0.10 + pool * 0.05
    rough = mix(np.full_like(h, 0.88), shine, body)
    rough = mix(rough, np.full_like(h, 0.82), np.clip(chip + dust * 0.45, 0, 1))
    normal = f.normal(h)
    out = {}
    for name, deep, thin, soil in (('glaze_jade', [0.205, 0.262, 0.232], [0.335, 0.385, 0.330], [0.12, 0.125, 0.095]),
                                   ('glaze_petrol', [0.040, 0.074, 0.076], [0.130, 0.180, 0.165], [0.018, 0.022, 0.018])):
        glaze = mix(np.array(deep), np.array(thin), np.clip(pool * 0.6 + 0.13 * (tone * 0.5 + 0.5) + drift * 0.05, 0, 1))
        glaze = scale(glaze, 1 + tone * 0.10) * (1 + hue[..., None] * np.array([0.05, 0.0, -0.05], F))
        glaze = mix(glaze, np.array(soil), web * 0.5 + speck * 0.45)
        joint = scale(np.array([0.30, 0.265, 0.205]) * np.ones((f.n, f.n, 1), F), 1 + f.noise(16, 0.3, 0.004, 1.1) * 0.10)
        c = mix(joint, glaze, body)
        c = mix(c, scale(np.array([0.46, 0.375, 0.27]) * np.ones((f.n, f.n, 1), F), 1 + clay * 0.07), chip)
        c = mix(c, np.array([0.33, 0.265, 0.18]), dust * body * 0.16)
        out[name] = dict(base=f.even(c, 0.4, 0.5))
    out['glaze_jade'].update(normal=normal, ao=ao, rough=np.clip(rough, 0.08, 0.95))
    return out
