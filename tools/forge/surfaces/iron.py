"""Cast iron under many coats of paint. The sand of the mould shows as soft grain, brushes left their strokes,
knocks broke the paint through older coats and primer to rust."""
import numpy as np
from lib.field import Field, F, mix, ranked, scale, step


def make():
    f = Field(2.0, seed=31)
    skin = f.noise(1, 0.012, 0.0032, 1.0)
    lumps = f.noise(2, 0.35, 0.03, 2.2)
    strokes = f.noise(3, 0.03, 0.0016, 0.8, (1, 16)) * step(-0.5, 1.0, f.noise(4, 0.3, 0.05, 1.5))
    metal_ = np.tanh(skin * 0.9) * 0.000055 * (0.6 + 0.4 * f.noise(20, 0.2, 0.03, 1.5)) + lumps * 0.00016
    paint = 0.00045 + strokes * 0.000022 + f.noise(5, 0.008, 0.003, 1.2) * 0.00002
    sags = np.zeros_like(skin)
    f.stamp(sags, [(x, y, 0.02 + 0.02 * a, a, b) for x, y, _, a, b in f.scatter(6, 46, 0.01, 0.02)],
            lambda x, y, s, a, b: np.exp(-(x / 0.0022) ** 2) * step(s, 0, np.abs(y)) * (0.4 + 0.6 * step(-s, s * 0.7, y)) * 0.00032, 'max')
    paint = paint + sags
    # Where the paint is gone. Old damage has layers, each coat a little further back.
    c1, c2, cv, _ = f.cells(7, 0.012)
    flake = f.noise(8, 0.30, 0.0028, 1.15) + (cv - 0.5) * 0.55 + (c2 - c1) * 14
    many = f.noise(9, 0.5, 0.04, 1.4) * 0.62 - 0.55
    knocks = np.zeros_like(skin)
    f.stamp(knocks, f.scatter(10, 210, 0.0012, 0.011, 2.9), lambda x, y, s, a, b: np.clip(1.35 - np.hypot(x * np.cos(a * 6) + y * np.sin(a * 6), (y * np.cos(a * 6) - x * np.sin(a * 6)) * (1 + 2 * b)) / s, 0, 1), 'max')
    loss = flake * 0.78 + many + knocks * 2.6
    coat = step(1.86, 1.90, loss)                                    # last coat broken
    older = step(2.02, 2.06, loss)                                   # older coat broken
    bare = step(2.22, 2.30, loss)                                    # iron open to the air
    h = metal_ + paint * (1 - coat * 0.30 - older * 0.33 - bare * 0.37)
    corrode = f.noise(11, 0.012, 0.0016, 0.9)
    h = h + bare * corrode * 0.00010 + np.exp(-((loss - 1.80) / 0.05) ** 2) * 0.00008
    creep = np.clip(f.blur(bare, 0.0045) * 2.2, 0, 1) * (1 - bare)    # rust lifts and stains the paint around it
    h = h + creep * 0.00010
    ao = f.occlusion(h, 0.006, 1.2)
    weep = f.run(bare * step(0.2, 1.4, corrode + 0.5), 0.05, f.noise(12, 0.1, 0.008, 1.3) * 0.08)
    weep = f.blur(weep, 0.0012, 0.002) * (1 - bare) * step(-1, 1.2, f.noise(13, 0.03, 0.002, 1.0, (0.35, 3)))
    rust = mix(np.array([0.060, 0.030, 0.019]), np.array([0.135, 0.062, 0.030]), step(-1.4, 1.6, corrode + f.noise(14, 0.06, 0.004, 1.3) * 0.7))
    rust = mix(rust, np.array([0.042, 0.028, 0.022]), step(0.4, 1.6, f.noise(15, 0.02, 0.002, 1.1)) * 0.6)
    dust = np.clip(step(0.6, -1.2, skin) * 0.35 + step(0.2, 2.6, f.noise(16, 0.6, 0.004, 1.2, (0.35, 2.6))) * 0.4, 0, 1)
    fade = f.noise(17, 0.5, 0.03, 1.6, (0.6, 1.8))
    out = {}
    for name, top, under, primer in (('iron_green', [0.030, 0.052, 0.043], [0.105, 0.125, 0.108], [0.150, 0.060, 0.040]),
                                     ('iron_red', [0.128, 0.052, 0.040], [0.080, 0.042, 0.035], [0.250, 0.240, 0.212]),
                                     # Heliostat: a warm ash for frames, and a sand grey for panels in the sun.
                                     ('iron_ash', [0.088, 0.080, 0.070], [0.150, 0.138, 0.120], [0.120, 0.082, 0.064]),
                                     ('iron_bone', [0.330, 0.300, 0.245], [0.200, 0.196, 0.180], [0.150, 0.110, 0.088])):
        c = scale(np.array(top) * np.ones((f.n, f.n, 1), F), 1 + fade * 0.035 + strokes * 0.03 + np.clip(skin, -1, 2) * 0.03)
        c = mix(c, np.array([0.21, 0.20, 0.175]), dust * 0.10)
        # On pale paint every spot shows, so it is younger there.
        old = 0.45 if name == 'iron_bone' else 1
        c = mix(c, np.array([0.095, 0.048, 0.027]), np.clip(creep * 0.5 + weep * 0.6, 0, 1) * old)
        c = mix(c, np.array(under), coat * old)
        c = mix(c, np.array(primer), older * old)
        c = mix(c, rust, bare * old)
        out[name] = dict(base=f.even(c, 0.3, 0.4))
    rough = 0.34 + fade * 0.018 + strokes * 0.015 + dust * 0.16 + creep * 0.15 + weep * 0.2
    rough = mix(rough, 0.62 + corrode * 0.02, coat)
    rough = mix(rough, 0.90 + corrode * 0.03, bare)
    out['iron_green'].update(normal=f.normal(h, 1.25), ao=ao, rough=np.clip(rough, 0.2, 1))
    return out
