"""The desert's stone. Limestone ashlar with softened edges and shell pits, sandstone ashlar with its bedding,
and plain dressed limestone without joints for copings and trims."""
import numpy as np
from lib.field import Field, F, mix, ranked, rounded, scale, step


def ashlar(f, salt, soft, w=1.0, h=0.5):
    ident, dx, dy, n = f.grid(w, h, 0.5)
    r = f.rng(salt)
    pick = lambda a, b: r.uniform(a, b, n)[ident].astype(F)
    turn = pick(-0.0022, 0.0022)
    ox, oy = dx + turn * dy, dy - turn * dx
    chew = f.noise(salt + 1, 0.10, 0.004, 1.35) * soft * 0.42 + f.noise(salt + 2, 0.35, 0.08, 1.6) * soft * 0.35
    d = rounded(ox, oy, w - 0.007 - pick(0, 0.003), h - 0.007 - pick(0, 0.003), 0.012) + chew * step(0.05, 0.0, rounded(ox, oy, w, h, 0.01))
    knock = np.zeros_like(d)
    spots = []
    for x, y, s, a, b in f.scatter(salt + 3, 60, 0.012, 0.05, 2.2):
        # Knocks happen at the edges of blocks.
        cy = round(y / h) * h if a < 0.6 else y
        cx = x if a < 0.6 else (round(x / w * 2) / 2) * w
        spots.append((cx + (b - 0.5) * 0.01, cy + (a - 0.3) * 0.008, s, a, b))
    f.stamp(knock, spots, lambda x, y, s, a, b: np.clip(1 - np.hypot(x * (0.6 + b * 0.8), y * (1.7 - b * 0.8)) / s, 0, 1) * s * 0.42, 'max')
    return ident, ox, oy, d, pick, knock


def limestone(f, ident, pick, d, knock, joints):
    shell = np.zeros_like(d)
    f.stamp(shell, f.scatter(20, 520, 0.0016, 0.010, 2.4, step(0.35, 0.9, ranked(f.noise(21, 0.6, 0.05, 1.3, (2.5, 1))))),
            lambda x, y, s, a, b: np.sqrt(np.clip(1 - ((x * np.cos(a * 3) + y * np.sin(a * 3)) ** 2 + ((y * np.cos(a * 3) - x * np.sin(a * 3)) * (1.2 + 2 * b)) ** 2) / (s * s), 0, 1)) * s * 0.42, 'max')
    tool = np.sin((f.x * np.cos(0.12) + f.y * np.sin(0.12)) * 2 * np.pi / 0.0062 + pick(0, 6) + f.noise(22, 0.1, 0.01, 1.5) * 1.2)
    tool = tool * step(0.1, 0.8, ranked(f.noise(23, 0.4, 0.03, 1.4)))
    grain = f.noise(24, 0.006, 0.0018, 0.5)
    face = f.noise(25, 0.5, 0.05, 1.9) * 0.0008 + f.noise(26, 0.05, 0.004, 1.2) * 0.00016 + grain * 0.00005 + tool * 0.00010 - shell
    cloud, vein = f.noise(27, 0.5, 0.01, 1.35), f.noise(28, 0.3, 0.008, 1.3, (5, 1))
    base = mix(np.array([0.520, 0.455, 0.352]), np.array([0.430, 0.372, 0.285]), step(-1.8, 1.8, cloud + pick(-1.1, 1.1)))
    base = mix(base, np.array([0.470, 0.365, 0.235]), step(0.4, 2.2, vein) * 0.35)
    base = scale(base, 1 + grain * 0.03 + tool * 0.012 + pick(-0.05, 0.05))
    return face, base, step(0, 0.001, shell), grain


def make():
    out = {}
    f = Field(3.0, seed=79)
    ident, ox, oy, d, pick, knock = ashlar(f, 1, 0.0035)
    face, base, shell, grain = limestone(f, ident, pick, d, knock, True)
    body = step(-0.0004, 0.0022, d)
    edge = np.clip(1 - d / 0.016, 0, 1) ** 2.2
    mortar = f.noise(40, 0.012, 0.0022, 0.8)
    h = body * (0.0065 + face + pick(-0.0016, 0.0016) + r_tilt(f, ident, ox, oy, 41) - edge * 0.0062 - knock) + (1 - body) * mortar * 0.0005
    h = np.where(body > 0, np.maximum(h, mortar * 0.0005), h)
    ao = f.occlusion(h, 0.03, 1.2)
    dust = np.clip(step(0.985, 0.72, ao), 0, 1)
    base = mix(np.array([0.375, 0.325, 0.245]) * (1 + mortar[..., None] * 0.05), base, body)
    base = mix(base, np.array([0.545, 0.485, 0.385]), np.clip(step(0.001, 0.008, knock) * 0.6 + np.exp(-(d / 0.006) ** 2) * body * 0.3, 0, 1))
    base = mix(base, np.array([0.265, 0.205, 0.135]), dust * 0.5 + shell * 0.3)
    varnish = step(0.6, 2.2, f.noise(42, 0.7, 0.006, 1.25, (0.6, 1.8)))
    base = mix(base, base * np.array([0.70, 0.62, 0.52], F), varnish * 0.55)
    out['limestone_block'] = dict(base=f.even(base, 0.4, 0.5), normal=f.normal(h), ao=ao, rough=np.clip(0.84 + grain * 0.015 + dust * 0.08 - varnish * 0.06, 0.6, 1), height=h)

    g = Field(2.0, 1024, seed=83)
    none = np.zeros((g.n, g.n), np.int32)
    face, base, shell, grain = limestone(g, none, lambda a, b: np.float32(0), g.x, g.x * 0, False)
    ao = g.occlusion(face, 0.02, 1.2)
    base = mix(base, np.array([0.265, 0.205, 0.135]), step(0.985, 0.72, ao) * 0.4 + shell * 0.3)
    out['limestone'] = dict(base=g.even(base, 0.3, 0.6), normal=g.normal(face), ao=ao, rough=np.clip(0.80 + grain * 0.015 + shell * 0.1, 0.6, 1))

    f = Field(3.0, seed=89)
    ident, ox, oy, d, pick, knock = ashlar(f, 50, 0.0055)
    lean = pick(-0.28, 0.28)                                        # every block was turned another way in the quarry
    bend = f.noise(60, 0.8, 0.06, 1.9) * 0.010
    depth = oy + lean * ox + bend + pick(0, 2)
    bed = f.sample(f.noise(61, 0.25, 0.003, 1.0, (0.0001, 1)), np.full_like(depth, 0.5), depth)
    fine = f.sample(f.noise(62, 0.02, 0.003, 0.6, (0.0001, 1)), np.full_like(depth, 0.5), depth)
    grain = f.noise(63, 0.005, 0.0018, 0.3)
    softness = step(-0.4, 1.6, bed + f.noise(64, 0.3, 0.02, 1.4) * 0.5)
    pock = step(2.15, 2.8, f.noise(65, 0.035, 0.004, 1.25, (2.2, 1)) + f.noise(70, 0.5, 0.1, 1.5) * 0.55)
    face = f.noise(66, 0.4, 0.03, 1.8) * 0.0013 - softness * 0.0014 + fine * 0.00022 + grain * 0.00008 - pock * 0.0024
    body = step(-0.0005, 0.0032, d)
    edge = np.clip(1 - d / 0.024, 0, 1) ** 2.0
    mortar = f.noise(67, 0.012, 0.0022, 0.8)
    h = body * (0.009 + face + pick(-0.0022, 0.0022) + r_tilt(f, ident, ox, oy, 68) - edge * 0.0085 - knock * 1.2) + (1 - body) * mortar * 0.0006
    ao = f.occlusion(h, 0.03, 1.2)
    base = mix(np.array([0.410, 0.305, 0.200]), np.array([0.325, 0.222, 0.142]), step(-1.5, 1.6, bed + fine * 0.4 + pick(-0.7, 0.7)))
    base = mix(base, np.array([0.465, 0.375, 0.262]), step(0.5, 1.8, fine - bed * 0.5) * 0.45)
    base = scale(base, 1 + grain * 0.045 + pick(-0.09, 0.09))
    base = mix(np.array([0.345, 0.275, 0.190]) * (1 + mortar[..., None] * 0.05), base, body)
    base = mix(base, np.array([0.47, 0.36, 0.24]), step(0.001, 0.01, knock) * 0.5)
    base = mix(base, np.array([0.165, 0.110, 0.070]), np.clip(step(0.98, 0.7, ao) * 0.5 + pock * 0.2, 0, 1))
    varnish = step(0.5, 2.2, f.noise(69, 0.7, 0.006, 1.25, (0.6, 1.8)))
    base = mix(base, base * np.array([0.66, 0.60, 0.55], F), varnish * 0.5)
    out['sandstone_block'] = dict(base=f.even(base, 0.4, 0.5), normal=f.normal(h), ao=ao, rough=np.clip(0.90 + grain * 0.02 - varnish * 0.08, 0.6, 1), height=h)
    return out


def r_tilt(f, ident, ox, oy, salt):
    r = f.rng(salt)
    n = ident.max() + 1
    return r.normal(0, 0.0014, n)[ident] * ox + r.normal(0, 0.0026, n)[ident] * oy
