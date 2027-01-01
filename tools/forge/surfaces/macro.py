"""One slow pattern in world space for all surfaces. Red: brightness. Green: where rain and dirt gather. Blue: roughness."""
import numpy as np
from lib.field import Field, ranked


def make():
    f = Field(23.0, 512, seed=3)
    a = f.noise(1, 9, 0.15, 1.15, (1.6, 1)) + 0.6 * f.noise(4, 6, 0.1, 1.1, (0.25, 2.4))
    b = f.noise(2, 9, 0.2, 1.5, (0.5, 1.6))
    c = f.noise(3, 11, 0.3, 1.4)
    return {'macro': dict(mask=np.dstack([ranked(a), ranked(b), ranked(c)]))}
