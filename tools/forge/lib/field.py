"""Tileable fields for surfaces, in numpy. Every function wraps at the edges.

A Field knows its size in pixels and in metres, so recipes speak in millimetres and not in pixels.
Arrays are float32 (n, n), row 0 at the top, x to the right."""
import numpy as np

F = np.float32


def step(a, b, x):
    """Smooth step from 0 at a to 1 at b. a may be larger than b."""
    t = np.clip((x - a) / (b - a), 0, 1)
    return (t * t * (3 - 2 * t)).astype(F)


def mix(a, b, t):
    """Blends arrays or colours. A colour with a map gives an image."""
    t = np.asarray(t, F)
    a, b = np.asarray(a, F), np.asarray(b, F)
    if t.ndim == 2 and (a.ndim == 1 or a.ndim == 3 or b.ndim == 1 or b.ndim == 3):
        t = t[..., None]
    return (a + (b - a) * t).astype(F)


def scale(image, factor):
    """Multiplies a colour image by a map."""
    return (image * factor[..., None]).astype(F)


def rounded(dx, dy, w, h, r):
    """Distance to the border of a rounded rectangle, positive inside."""
    qx, qy = np.abs(dx) - (w / 2 - r), np.abs(dy) - (h / 2 - r)
    return (r - np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2) - np.minimum(np.maximum(qx, qy), 0)).astype(F)


def unit(x):
    """Zero mean, unit deviation."""
    return ((x - x.mean()) / (x.std() + 1e-9)).astype(F)


def ranked(x):
    """Spreads values evenly over 0..1, so that a threshold covers a known share of the area."""
    lo, hi = np.histogram_bin_edges(x, 4096)[[0, -1]]
    h, e = np.histogram(x, 4096, (lo, hi))
    c = np.cumsum(h) / x.size
    return np.interp(x, e[1:], c).astype(F)


class Field:
    def __init__(self, metres, n=2048, seed=1):
        self.m, self.n, self.seed = float(metres), n, seed
        self.px = self.m / n                      # metres per pixel
        axis = (np.arange(n, dtype=F) + 0.5) * self.px
        self.x, self.y = np.meshgrid(axis, axis)  # y grows downward
        f = np.fft.fftfreq(n, 1 / n).astype(F)
        self._fy, self._fx = f[:, None], np.fft.rfftfreq(n, 1 / n).astype(F)[None, :]

    def rng(self, salt):
        return np.random.default_rng((self.seed, abs(salt)))

    # Noise

    def noise(self, salt, large, small, slope=1.0, stretch=(1, 1)):
        """Random relief with features between `large` and `small` metres, zero mean and unit deviation.
        slope 0 is white, 1 natural, 2 soft clouds. stretch (4, 1) makes features four times as long in x."""
        white = np.fft.rfft2(self.rng(salt).standard_normal((self.n, self.n), F))
        fx, fy = self._fx * stretch[0], self._fy * stretch[1]
        f = np.sqrt(fx * fx + fy * fy) / self.m   # cycles per metre
        lo, hi = 1 / large, 1 / max(small, 2 * self.px)
        with np.errstate(divide='ignore', over='ignore'):
            amp = np.where(f > 0, f ** -(slope + 0.0), 0)
            amp = amp * np.exp(-(lo / np.maximum(f, 1e-9)) ** 4) * np.exp(-(f / hi) ** 4)
        amp[0, 0] = 0
        return unit(np.fft.irfft2(white * amp, (self.n, self.n)))

    def waves(self, salt, length, spread=0.18, wander=0.35):
        """Crests that run along x about `length` metres apart, and that split and join as wind ripples do.
        Returns the phase (-pi..pi) and the strength (0..1)."""
        r = self.rng(salt)
        n, f0 = self.n, self.m / length
        fx, fy = np.fft.fftfreq(n, 1 / n)[None, :], np.fft.fftfreq(n, 1 / n)[:, None]
        band = np.exp(-((np.hypot(fx, fy) - f0) / (f0 * spread)) ** 2 - (np.arctan2(fx, np.maximum(fy, 1e-6)) / wander) ** 2) * (fy > 0)
        z = np.fft.ifft2((r.standard_normal((n, n)) + 1j * r.standard_normal((n, n))) * band)
        a = np.abs(z)
        return np.angle(z).astype(F), np.clip(a / (a.mean() * 1.6), 0, 1).astype(F)

    def cells(self, salt, size, jitter=1.0, ratio=1.0):
        """Worley cells of about `size` metres. Returns nearest distance, second distance (metres),
        a random value per cell and the offset to its centre."""
        gx = max(1, round(self.m / (size * ratio)))
        gy = max(1, round(self.m / size))
        r = self.rng(salt)
        jx, jy, val = (r.random((gy, gx), F) for _ in range(3))
        cx, cy = self.m / gx, self.m / gy
        ix, iy = np.floor(self.x / cx).astype(np.int32), np.floor(self.y / cy).astype(np.int32)
        d1 = np.full((self.n, self.n), 1e9, F); d2 = d1.copy()
        v = np.zeros_like(d1); ox = np.zeros_like(d1); oy = np.zeros_like(d1)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                kx, ky = ix + dx, iy + dy
                wx, wy = kx % gx, ky % gy
                px = (kx + 0.5 + (jx[wy, wx] - 0.5) * jitter) * cx - self.x
                py = (ky + 0.5 + (jy[wy, wx] - 0.5) * jitter) * cy - self.y
                d = np.sqrt(px * px + py * py)
                near = d < d1
                d2 = np.where(near, d1, np.minimum(d2, d))
                v = np.where(near, val[wy, wx], v)
                ox, oy = np.where(near, -px, ox), np.where(near, -py, oy)
                d1 = np.where(near, d, d1)
        return d1, d2, v, (ox, oy)

    # Filters

    def blur(self, a, metres, metres_y=None):
        """Gaussian blur with this standard deviation."""
        sx, sy = metres / self.m, (metres if metres_y is None else metres_y) / self.m
        g = np.exp(-2 * np.pi ** 2 * ((self._fx * sx) ** 2 + (self._fy * sy) ** 2)).astype(F)
        return np.fft.irfft2(np.fft.rfft2(a) * g, (self.n, self.n)).astype(F)

    def flat(self, a, metres):
        """Removes everything larger than `metres`, so that a tile shows no pattern from far away."""
        return (a - self.blur(a, metres) + a.mean()).astype(F)

    def even(self, image, metres=0.3, strength=0.7):
        """Takes out part of the slow brightness changes of a colour image, so that no spot stands out in every repeat."""
        l = image.mean(-1)
        slow = self.blur(l, metres)
        return scale(image, (l.mean() / np.maximum(slow, 1e-4)) ** strength)

    def sample(self, a, x, y):
        """Reads the map at positions in metres."""
        u, v = x / self.px - 0.5, y / self.px - 0.5
        x0, y0 = np.floor(u).astype(np.int32), np.floor(v).astype(np.int32)
        fx, fy = (u - x0).astype(F), (v - y0).astype(F)
        if a.ndim == 3:
            fx, fy = fx[..., None], fy[..., None]
        n = self.n
        x0 %= n; y0 %= n
        x1, y1 = (x0 + 1) % n, (y0 + 1) % n
        return ((a[y0, x0] * (1 - fx) + a[y0, x1] * fx) * (1 - fy) + (a[y1, x0] * (1 - fx) + a[y1, x1] * fx) * fy).astype(F)

    def warp(self, a, dx, dy):
        return self.sample(a, self.x + dx, self.y + dy)

    def run(self, source, length, wander=None, thin=0.0):
        """Lets something flow down from its sources. length is the distance in metres after which 1/e is left,
        a number or a map. wander is a sideways map in metres per metre."""
        n = self.n
        keep = np.exp(-self.px / np.maximum(np.broadcast_to(np.asarray(length, F), (n, n)), 1e-4)).astype(F)
        out = np.zeros((n, n), F)
        row = np.zeros(n, F)
        index = np.arange(n)
        for y in range(-n, n):
            k = y % n
            if wander is not None:
                p = index - wander[k]
                i0 = np.floor(p).astype(np.int32); f = (p - i0).astype(F)
                row = row[i0 % n] * (1 - f) + row[(i0 + 1) % n] * f
            row = np.maximum(row * keep[k] - thin, source[k]) if thin else np.maximum(row * keep[k], source[k])
            if y >= 0:
                out[k] = row
        return out

    # Marks

    def stamp(self, target, places, shape, mode='add'):
        """Adds small marks. places is a list of (x, y, radius, *rest) in metres and
        shape(dx, dy, radius, *rest) gives the mark on a patch of offsets in metres."""
        n = self.n
        for x, y, r, *rest in places:
            k = int(np.ceil(r / self.px)) + 2
            cx, cy = int(x / self.px), int(y / self.px)
            ix, iy = np.arange(cx - k, cx + k + 1), np.arange(cy - k, cy + k + 1)
            dx = ((ix + 0.5) * self.px - x).astype(F)[None, :]
            dy = ((iy + 0.5) * self.px - y).astype(F)[:, None]
            patch = shape(dx, dy, r, *rest)
            at = np.ix_(iy % n, ix % n)
            if mode == 'add':
                target[at] += patch
            elif mode == 'max':
                target[at] = np.maximum(target[at], patch)
            else:
                target[at] = np.minimum(target[at], patch)
        return target

    def scatter(self, salt, count, small, large, power=2.5, density=None):
        """Random places with sizes that follow a power law. density is an optional map of 0..1."""
        r = self.rng(salt)
        out = []
        while len(out) < count:
            x, y = r.random(2) * self.m
            if density is not None and r.random() > density[int(y / self.px) % self.n, int(x / self.px) % self.n]:
                continue
            t = r.random()
            a, b = small ** (1 - power), large ** (1 - power)
            out.append((x, y, (a + (b - a) * t) ** (1 / (1 - power)), r.random(), r.random()))
        return out

    # Shapes

    def grid(self, w, h, shift=0.0, wobble=None):
        """Courses of w by h metres. Every second course moves by `shift` of a width. Returns ids, offsets from the
        centre (x, y) and a random generator friendly count."""
        y = self.y if wobble is None else self.y + wobble[1]
        x = self.x if wobble is None else self.x + wobble[0]
        ny, nx = round(self.m / h), round(self.m / w)
        row = np.floor(y / h).astype(np.int32)
        sx = x + (row % 2) * shift * w
        col = np.floor(sx / w).astype(np.int32)
        ident = (row % ny) * nx + (col % nx)
        return ident, (sx - (col + 0.5) * w).astype(F), (y - (row + 0.5) * h).astype(F), nx * ny

    # Results

    def normal(self, height, strength=1.0):
        """OpenGL normal map (0..1) from height in metres."""
        gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * self.px) * strength
        gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * self.px) * strength
        l = 1 / np.sqrt(gx * gx + gy * gy + 1)
        return np.stack([-gx * l, gy * l, l], -1).astype(F) * 0.5 + 0.5

    def occlusion(self, height, reach=0.02, strength=1.0, directions=8, steps=7):
        """Share of the sky that a point sees, from the horizon in several directions up to `reach` metres."""
        total = np.zeros((self.n, self.n), F)
        far = max(2.0, reach / self.px)
        for d in range(directions):
            a = 2 * np.pi * (d + 0.5) / directions
            top = np.zeros_like(total)
            seen = set()
            for s in range(1, steps + 1):
                r = far ** (s / steps)
                dx, dy = round(np.cos(a) * r), round(np.sin(a) * r)
                if (dx, dy) == (0, 0) or (dx, dy) in seen:
                    continue
                seen.add((dx, dy))
                rise = (np.roll(height, (-dy, -dx), (0, 1)) - height) / (np.hypot(dx, dy) * self.px)
                fade = 1 - (r / far) ** 2 * 0.7
                top = np.maximum(top, rise * strength * fade)
            total += 1 - top / np.sqrt(1 + top * top)
        return (total / directions).astype(F)

    def edges(self, height, metres):
        """Positive on edges and ridges, negative in cavities, about -1..1."""
        d = height - self.blur(height, metres)
        return np.clip(d / (3 * d.std() + 1e-9), -1, 1).astype(F)
