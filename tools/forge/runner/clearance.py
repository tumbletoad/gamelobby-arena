"""Finds plates that cut into each other while the body moves. Reads what shape.py made and the poses that the game's own rig writes.

node tests/runner/play.ts .audit/runner/poses.json
node tools/forge/blender.mjs --light tools/forge/runner/clearance.py .audit/runner/poses.json [every n-th] [scene ...]
With `holds` instead of a file it takes the hold poses straight from holds.py.
"""
import json
import os
import sys
import time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import armour                   # noqa: E402
from glb import C                # noqa: E402
import sdf                      # noqa: E402
import skeleton as sk           # noqa: E402
from shape import OUT           # noqa: E402

F = np.float32
# Deeper than this into a neighbour, beyond what it already is at rest, counts as a cut. A plate is 9 to 14 mm thick and nothing can be deeper in it than half of that, so the limit lies well below.
LIMIT = 0.0035


def frames(path):
    """Bone places and frames in Blender's axes from what tests/runner/play.ts wrote."""
    data = json.load(open(path))
    order = [data['bones'].index(n) for n in sk.NAMES]
    for p in data['poses']:
        at, q = np.array(p['at']).reshape(-1, 3)[order], np.array(p['turn']).reshape(-1, 4)[order]
        x, y, z, w = (q / np.linalg.norm(q, axis=1)[:, None]).T
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
                      [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]]).transpose(2, 0, 1)
        yield p['name'], at @ C, np.einsum('ji,bjk,kl->bil', C, R, C)


def holds():
    """The hold poses as they are written, before the game mixes them."""
    import clips
    import look
    from holds import HOLDS, PITCH
    for tool in HOLDS:
        for i, pitch in enumerate(PITCH):
            yield (f'hold_{tool}@{pitch}', *look.frame_of(f'hold_{tool}@{i / clips.make("hold_" + tool).fps}'))


def main(path, every=1, only=()):
    t0 = time.time()
    b = armour.make()
    sdf.DETAIL = False
    data = np.load(os.path.join(OUT, 'runner.npz'))
    rng = np.random.default_rng(2)
    plates = []
    for part in b.parts:
        w, j = data[part.name + '/w'], data[part.name + '/j']
        if w[:, 0].min() < 0.999 or not part.bone:
            continue
        v = data[part.name + '/v']
        v = v[rng.permutation(len(v))[:700]].astype(float)
        bone = int(j[0, 0])
        local = (v - sk.REST_POS[bone]) @ sk.REST_ROT[bone]
        mid = (local.min(0) + local.max(0)) / 2
        plates.append((part, bone, local, mid, np.linalg.norm(local - mid, axis=1).max(), b.frame(part.bone)))

    def depth(P, R, i, k):
        """How deep plate i reaches into plate k."""
        _, x, local, mid, far, _ = plates[i]
        q, y, _, mid2, far2, fr = plates[k]
        c2 = P[y] + R[y] @ mid2
        w = P[x] + local @ R[x].T
        w = w[np.linalg.norm(w - c2, axis=1) < far2 + 0.002]
        if not len(w):
            return 0.0, None
        # Back to the space in which the plate was modelled.
        m = sk.MODEL_POS[y] + ((w - P[y]) @ R[y] / sk.SCALE[y]) @ sk.REST_ROT[y].T
        p = fr.local(m.T.astype(F))
        near = ((p > q.lo[:, None]) & (p < q.hi[:, None])).all(0)
        if not near.any():
            return 0.0, None
        d = -q.shape(p[:, near])
        at = int(d.argmax())
        return float(d[at]), w[near][at]
    bone, mid, far = np.array([p[1] for p in plates]), np.array([p[3] for p in plates]), np.array([p[4] for p in plates])

    def close(P, R):
        c = P[bone] + np.einsum('nij,nj->ni', R[bone], mid)
        near = np.linalg.norm(c[:, None] - c[None], axis=2) < far[:, None] + far[None]
        return np.argwhere(near & (bone[:, None] != bone[None])).tolist()
    still = {(i, k): depth(sk.REST_POS, sk.REST_ROT, i, k)[0] for i, k in close(sk.REST_POS, sk.REST_ROT)}
    found, poses = {}, 0
    for n, (name, P, R) in enumerate(holds() if path == 'holds' else frames(path)):
        if n % every or only and not name.startswith(tuple(only)):
            continue
        poses += 1
        for i, k in close(P, R):
            d, at = depth(P, R, i, k)
            over = d - max(still.get((i, k), 0), 0)
            if over > LIMIT:
                found.setdefault(tuple(sorted((plates[i][0].name, plates[k][0].name))), []).append((over, name, np.round(at, 2)))
    for key, hits in sorted(found.items(), key=lambda kv: -max(h[0] for h in kv[1])):
        hits.sort(key=lambda h: -h[0])
        print(f'>> {key[0]} and {key[1]}: {hits[0][0] * 1000:.0f} mm in {hits[0][1]} at {hits[0][2]}, {len(hits)} poses, also', ' '.join(h[1] for h in hits[1:4]))
    print(f'>> {len(found)} pairs cut, {poses} poses, {len(plates)} plates, {time.time() - t0:.0f} s')


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]
    main(a[0], int(a[1]) if len(a) > 1 else 1, a[2:])
