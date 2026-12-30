"""Quick pictures of motion without a renderer: the shaped armour as shaded points.

node tools/forge/blender.mjs --light tools/forge/runner/strip.py <out.png> <clip:view[:frames]> ...
Views: side, front, back, three. One row per clip. An .mp4 name writes a film of the clips one after the other.
"""
import os
import subprocess
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import skeleton as sk       # noqa: E402

COLOUR = np.array([(0.16, 0.17, 0.18), (0.74, 0.22, 0.13), (0.60, 0.59, 0.57), (0.27, 0.275, 0.28), (0.11, 0.11, 0.12), (0.03, 0.03, 0.03), (0.30, 0.315, 0.33), (1.0, 0.5, 0.3)], np.float32)
VIEW = {'side': (90, 4), 'front': (0, 4), 'back': (180, 8), 'three': (38, 10), 'rear': (150, 14), 'right': (-90, 4), 'threer': (-38, 10), 'top': (90, 60)}


class Doll:
    def __init__(self, count=420_000):
        d = np.load(os.path.join(ROOT, '.audit', 'runner', 'cache', 'runner.npz'))
        rng = np.random.default_rng(2)
        parts = {}
        for n in (k[:-2] for k in d.files if k.endswith('/v')):
            v, q = d[n + '/v'], d[n + '/q']
            c = np.cross(v[q[:, 2]] - v[q[:, 0]], v[q[:, 3]] - v[q[:, 1]])
            parts[n] = (v, q, c, np.linalg.norm(c, axis=1))
        total = sum(p[3].sum() for p in parts.values())
        P, N, J, W, C = [], [], [], [], []
        for n, (v, q, c, a) in parts.items():
            k = max(int(count * a.sum() / total), 50)
            f = rng.choice(len(a), k, p=a / a.sum())
            P.append(v[q[f]].mean(1))
            N.append(c[f] / np.maximum(a[f], 1e-12)[:, None])
            J.append(d[n + '/j'][q[f, 0]])
            W.append(d[n + '/w'][q[f, 0]])
            C.append(np.repeat(COLOUR[int(d[n + '/m'])][None], k, 0))
        self.P, self.N, self.J, self.W, self.C = (np.concatenate(x).astype(np.float32 if i != 2 else np.int64) for i, x in enumerate((P, N, J, W, C)))

    def pose(self, P, R):
        M = np.einsum('bij,bkj->bik', R, sk.REST_ROT).astype(np.float32)
        T = (P - np.einsum('bij,bj->bi', M, sk.REST_POS)).astype(np.float32)
        m = np.einsum('nk,nkij->nij', self.W, M[self.J])
        t = np.einsum('nk,nki->ni', self.W, T[self.J])
        return np.einsum('nij,nj->ni', m, self.P) + t, np.einsum('nij,nj->ni', m, self.N)


def floor(shift, size=2.4, line=0.5):
    """Dots of a floor grid that moves with the ground."""
    a = np.arange(-size, size, 0.012, np.float32)
    k = np.arange(-6, 7) * line
    x = np.concatenate([np.stack([np.repeat(a, 13), np.tile(k, len(a)) + shift[1] % line], 1), np.stack([np.tile(k, len(a)) + shift[0] % line, np.repeat(a, 13)], 1)])
    x = x[(np.abs(x) < size).all(1)]
    return np.concatenate([x, np.zeros((len(x), 1))], 1).astype(np.float32)


def draw(p, n, c, view, w, h, span=2.15, centre=(0, 0, 0.92), ground=None):
    """Orthographic splats with two lights, drawn at double size."""
    az, el = np.radians(VIEW[view][0]), np.radians(VIEW[view][1])
    f = np.array([-np.sin(az) * np.cos(el), np.cos(az) * np.cos(el), np.sin(el)])      # Toward the camera.
    r = np.cross([0, 0, 1.0], f)
    r /= np.linalg.norm(r)
    u = np.cross(f, r)
    W, H = w * 2, h * 2
    img = np.full((H, W, 3), (0.50, 0.53, 0.56), np.float32)
    s = H / span

    def put(q, col, near):
        d = q - np.asarray(centre)
        x, y, z = (d @ r) * s + W / 2, H / 2 - (d @ u) * s, d @ f
        o = np.argsort(z)
        x, y, col = x[o].astype(int), y[o].astype(int), col[o]
        for dy in range(near):
            for dx in range(near):
                X, Y = x + dx, y + dy
                m = (X >= 0) & (X < W) & (Y >= 0) & (Y < H)
                img[Y[m], X[m]] = col[m]
    if ground is not None:
        put(ground, np.repeat(np.array([[0.36, 0.38, 0.40]], np.float32), len(ground), 0), 1)
    key = np.array([-0.45, 0.55, 0.70]) @ np.eye(3)
    key = 0.62 * f + 0.55 * np.array([0, 0, 1.0]) - 0.45 * r
    key /= np.linalg.norm(key)
    rim = -0.45 * f + 0.65 * r + 0.5 * np.array([0, 0, 1.0])
    rim /= np.linalg.norm(rim)
    facing = n @ f
    lit = 0.30 + 0.75 * np.clip(n @ key, 0, 1) + 0.35 * np.clip(n @ rim, 0, 1) + 0.12 * n[:, 2]
    m = facing > 0
    put(p[m], np.clip(c[m] * lit[m, None], 0, 1), 5)
    return img.reshape(h, 2, w, 2, 3).mean((1, 3))


def film(path, frames, fps):
    h, w = frames[0].shape[:2]
    run = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', str(fps), '-i', '-',
                            '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', path], stdin=subprocess.PIPE)
    for f in frames:
        run.stdin.write((np.clip(f, 0, 1) ** (1 / 1.15) * 255).astype(np.uint8).tobytes())
    run.stdin.close()
    run.wait()


def main():
    a = sys.argv[sys.argv.index('--') + 1:]
    import clips
    from lib import image
    out, jobs = os.path.abspath(a[0]), a[1:]
    doll = Doll()
    rows, frames = [], []
    for job in jobs:
        name, view, *rest = job.split(':')
        c = clips.make(name)
        P, R = c.solve()
        n = int(rest[0]) if rest else 8
        w, h = 250, 330
        if out.endswith('.mp4'):
            loops = 1 if not c.loop else max(1, round(2.0 / c.length))
            total = int(c.length * loops * 30)
            for i in range(total):
                t = i / 30
                k = int(round((t % c.length if c.loop else min(t, c.length)) * c.fps)) % c.count
                tiles = []
                for v in view.split('+'):
                    p, q = doll.pose(P[k], R[k])
                    tiles.append(draw(p, q, doll.C, v, 480, 640, ground=floor((-c.speed[0] * t, -c.speed[1] * t))))
                frames.append(np.concatenate(tiles, 1))
            continue
        row = []
        for i in range(n):
            t = c.length * i / (n if c.loop else n - 1)
            k = min(int(round(t * c.fps)), c.count - 1)
            p, q = doll.pose(P[k], R[k])
            row.append(draw(p, q, doll.C, view, w, h, ground=floor((-c.speed[0] * t, -c.speed[1] * t))))
        rows.append(np.concatenate(row, 1))
    if frames:
        film(out, frames, 30)
    else:
        width = max(r.shape[1] for r in rows)
        rows = [np.pad(r, ((0, 6), (0, width - r.shape[1]), (0, 0)), constant_values=1) for r in rows]
        image.write(out, np.concatenate(rows, 0))
    print('>> drew', out)


if __name__ == '__main__':
    main()
