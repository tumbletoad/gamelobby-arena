"""Writes a skinned GLB. Converts from working axes (z up, facing +y) to glTF (y up, facing -z)."""
import json
import struct
import numpy as np
import skeleton as sk

C = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)
KIND = {np.dtype(np.float32): 5126, np.dtype(np.uint32): 5125, np.dtype(np.uint16): 5123, np.dtype(np.uint8): 5121}
SHAPE = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}


def quaternion(r):
    """Rotation matrices (N, 3, 3) to (x, y, z, w)."""
    r = np.asarray(r, float).reshape(-1, 3, 3)
    k = np.stack([1 + r[:, 0, 0] - r[:, 1, 1] - r[:, 2, 2], 1 - r[:, 0, 0] + r[:, 1, 1] - r[:, 2, 2],
                  1 - r[:, 0, 0] - r[:, 1, 1] + r[:, 2, 2], 1 + r[:, 0, 0] + r[:, 1, 1] + r[:, 2, 2]], 1)
    i = k.argmax(1)
    a, b, c = r[:, 2, 1] - r[:, 1, 2], r[:, 0, 2] - r[:, 2, 0], r[:, 1, 0] - r[:, 0, 1]
    d, e, f = r[:, 0, 1] + r[:, 1, 0], r[:, 0, 2] + r[:, 2, 0], r[:, 1, 2] + r[:, 2, 1]
    q = np.stack([np.stack([k[:, 0], d, e, a], 1), np.stack([d, k[:, 1], f, b], 1), np.stack([e, f, k[:, 2], c], 1), np.stack([a, b, c, k[:, 3]], 1)], 1)
    q = q[np.arange(len(r)), i]
    return q / np.linalg.norm(q, axis=1)[:, None]


def turn(r):
    """The same rotation in glTF axes."""
    return C @ r @ C.T


class Glb:
    def __init__(self, size=1.0):
        """`size` scales everything that is written."""
        self.size, self.blob = size, bytearray()
        self.j = {'asset': {'version': '2.0', 'generator': 'arena runner forge'}, 'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [],
                  'accessors': [], 'bufferViews': [], 'materials': [], 'skins': [], 'animations': []}

    def accessor(self, a, target=None, span=False, normalized=False):
        a = np.ascontiguousarray(a)
        while len(self.blob) % 4:
            self.blob.append(0)
        view = {'buffer': 0, 'byteOffset': len(self.blob), 'byteLength': a.nbytes}
        if target:
            view['target'] = target
        self.blob += a.tobytes()
        self.j['bufferViews'].append(view)
        width = 1 if a.ndim == 1 else int(np.prod(a.shape[1:]))
        d = {'bufferView': len(self.j['bufferViews']) - 1, 'componentType': KIND[a.dtype], 'count': len(a), 'type': SHAPE[width]}
        if normalized:
            d['normalized'] = True
        if span:
            d['min'], d['max'] = a.reshape(len(a), -1).min(0).tolist(), a.reshape(len(a), -1).max(0).tolist()
        self.j['accessors'].append(d)
        return len(self.j['accessors']) - 1

    def material(self, name):
        for i, m in enumerate(self.j['materials']):
            if m['name'] == name:
                return i
        self.j['materials'].append({'name': name, 'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1]}})
        return len(self.j['materials']) - 1

    def skeleton(self, bones=None, sockets=()):
        """Joint nodes for the named bones, in the order of the skeleton. Sockets are (name, bone, offset, frame)."""
        names = [n for n in sk.NAMES if bones is None or n in bones]
        self.joints = {}
        for n in names:
            i = sk.INDEX[n]
            p = sk.PARENT[i]
            while p >= 0 and sk.NAMES[p] not in self.joints:
                p = sk.PARENT[p]
            r = sk.REST_ROT[i] if p < 0 else sk.REST_ROT[p].T @ sk.REST_ROT[i]
            t = sk.REST_POS[i] if p < 0 else sk.REST_ROT[p].T @ (sk.REST_POS[i] - sk.REST_POS[p])
            self.j['nodes'].append({'name': n, 'translation': (C @ t * self.size).round(6).tolist(), 'rotation': quaternion(turn(r))[0].round(7).tolist()})
            k = len(self.j['nodes']) - 1
            self.joints[n] = k
            (self.j['nodes'][self.joints[sk.NAMES[p]]].setdefault('children', []) if p >= 0 else self.j['scenes'][0]['nodes']).append(k)
        for name, bone, t, r in sockets:
            self.j['nodes'].append({'name': name, 'translation': (C @ np.asarray(t, float) * self.size).round(6).tolist(), 'rotation': quaternion(turn(r))[0].round(7).tolist()})
            self.j['nodes'][self.joints[bone]].setdefault('children', []).append(len(self.j['nodes']) - 1)
        inv = []
        for n in names:
            i = sk.INDEX[n]
            m = np.eye(4)
            r = turn(sk.REST_ROT[i])
            m[:3, :3] = r.T
            m[:3, 3] = -r.T @ (C @ sk.REST_POS[i]) * self.size
            inv.append(m.T.ravel())
        self.remap = np.zeros(len(sk.NAMES), np.uint8)
        for k, n in enumerate(names):
            self.remap[sk.INDEX[n]] = k
        self.j['skins'].append({'name': 'runner', 'joints': [self.joints[n] for n in names], 'skeleton': self.joints[names[0]],
                                'inverseBindMatrices': self.accessor(np.array(inv, np.float32))})

    def mesh(self, name, prims):
        """prims: list of (material name, dict with v, n, tan, uv, joints, weights, t)."""
        out = []
        for mat, m in prims:
            at = {'POSITION': self.accessor((m['v'] @ C.T * self.size).astype(np.float32), 34962, True), 'NORMAL': self.accessor((m['n'] @ C.T).astype(np.float32), 34962)}
            if 'tan' in m:
                tan = np.concatenate([m['tan'][:, :3] @ C.T, m['tan'][:, 3:]], 1)
                at['TANGENT'] = self.accessor(tan.astype(np.float32), 34962)
            uv = np.stack([m['uv'][:, 0], 1 - m['uv'][:, 1]], 1)
            at['TEXCOORD_0'] = self.accessor(uv.astype(np.float32), 34962)
            at['JOINTS_0'] = self.accessor(self.remap[m['joints']], 34962)
            at['WEIGHTS_0'] = self.accessor(m['weights'].astype(np.float32), 34962)
            out.append({'attributes': at, 'indices': self.accessor(m['t'].astype(np.uint32).ravel(), 34963), 'material': self.material(mat)})
        self.j['meshes'].append({'name': name, 'primitives': out})
        self.j['nodes'].append({'name': name, 'mesh': len(self.j['meshes']) - 1, 'skin': 0})
        self.j['scenes'][0]['nodes'].append(len(self.j['nodes']) - 1)

    def clip(self, name, times, turns, moves):
        """turns: bone -> (T, 3, 3) local rotations. moves: bone -> (T, 3) local positions."""
        at = self.accessor(np.asarray(times, np.float32), None, True)
        samplers, channels = [], []
        for n, r in turns.items():
            q = quaternion(turn(np.asarray(r)))
            for i in range(1, len(q)):
                if q[i] @ q[i - 1] < 0:
                    q[i] = -q[i]
            samplers.append({'input': at, 'output': self.accessor(q.astype(np.float32)), 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': self.joints[n], 'path': 'rotation'}})
        for n, t in moves.items():
            samplers.append({'input': at, 'output': self.accessor((np.asarray(t) @ C.T * self.size).astype(np.float32)), 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': self.joints[n], 'path': 'translation'}})
        self.j['animations'].append({'name': name, 'samplers': samplers, 'channels': channels})

    def save(self, path):
        j = {k: v for k, v in self.j.items() if v != []}
        while len(self.blob) % 4:
            self.blob.append(0)
        j['buffers'] = [{'byteLength': len(self.blob)}]
        text = json.dumps(j, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(text) + 8 + len(self.blob)))
            f.write(struct.pack('<II', len(text), 0x4E4F534A) + text)
            f.write(struct.pack('<II', len(self.blob), 0x004E4942) + bytes(self.blob))
