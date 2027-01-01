"""Bar grating seen straight on, with holes in its alpha. Only for the far levels of the real grating in the kit."""
import numpy as np
from lib.field import Field, F, scale, step


def make():
    f = Field(1.0, 1024, seed=107)
    p, q = 1 / 30, 0.1
    bar = step(0.0030, 0.0015, np.abs((f.x + p / 2) % p - p / 2))
    rod = step(0.0042, 0.0025, np.abs((f.y + q / 2) % q - q / 2))
    alpha = np.maximum(bar, rod)
    base = scale(np.array([0.40, 0.41, 0.415]) * np.ones((f.n, f.n, 1), F), 1 + f.noise(1, 0.3, 0.01, 1.2) * 0.08 - rod * (1 - bar) * 0.25)
    h = bar * 0.001 + rod * 0.0006
    return {'grating': dict(base=base, alpha=alpha, normal=f.normal(f.blur(h, 0.001)), rough=np.full_like(bar, 0.5), metal=np.full_like(bar, 0.95), ao=np.ones_like(bar))}
