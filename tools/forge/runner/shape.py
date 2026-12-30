"""Meshes the armour in the rest pose, with its skin weights, and keeps it in the scratch folder.

node tools/forge/blender.mjs --light tools/forge/runner/shape.py <scale> [part ...]
"""
import hashlib
import os
import sys
import time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '.audit', 'runner', 'cache'))
sys.path.insert(0, HERE)


def build(scale, only=()):
    import armour
    import rig
    import sdf
    b = armour.make()
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, 'runner.npz')
    old = dict(np.load(path)) if os.path.exists(path) else {}
    data = dict(old) if only else {}
    unit = np.random.default_rng(1).random((3, 30000), np.float32)
    skin = open(rig.__file__, 'rb').read()
    made = 0
    for part in b.parts:
        if only and not any(part.name.startswith(o) for o in only):
            continue
        t = time.time()
        # A part is meshed again only when its field, size, place or skinning has changed.
        probe = part.shape(unit * (part.hi - part.lo)[:, None] + part.lo[:, None])
        place = b.frame(part.bone) if part.bone else None
        mark = hashlib.sha1(skin + np.round(probe, 6).tobytes() + repr((part.h * scale, part.mat, part.lo, part.hi, rig.sk.SCALE.tolist())).encode()
                            + (np.round(np.concatenate([place.o.T, place.r]), 5).tobytes() if place else b'')).hexdigest()
        if str(old.get(part.name + '/k')) == mark:
            data.update({part.name + x: old[part.name + x] for x in ('/v', '/q', '/m', '/k', '/j', '/w')})
            continue
        made += 1
        try:
            v, q = sdf.mesh(part.shape, part.lo, part.hi, part.h * scale)
        except ValueError:
            print('EMPTY', part.name)
            continue
        lo, hi = v.min(0), v.max(0)
        touch = [('xyz'[i] + '-+'[k]) for i in range(3) for k, m in ((0, lo[i] - part.lo[i] < 0.004), (1, part.hi[i] - hi[i] < 0.004)) if m]
        if part.bone:
            v = place.world(v.T).T
            if np.linalg.det(place.r) < 0:
                q = q[:, ::-1]
        joints, weights = rig.weigh(part.name, part.bone, v, b)
        v = rig.shape_up(v, None, joints, weights)
        data.update({part.name + '/v': v.astype(np.float32), part.name + '/q': q.astype(np.int32), part.name + '/m': np.array(part.mat), part.name + '/k': np.array(mark),
                     part.name + '/j': joints, part.name + '/w': weights})
        print(f'{part.name:16s} {len(q):7d} quads {time.time() - t:5.1f} s', ' touches ' + ' '.join(touch) if touch else '')
    np.savez(path, **data)
    print('shaped', made, 'of', len(b.parts), 'parts')


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]
    t = time.time()
    build(float(a[0]), a[1:])
    print('shaped in', round(time.time() - t, 1), 's')
