"""The runner's skeleton: rest joints, bone frames and forward kinematics.

Working axes are x right, y forward, z up, in metres. A bone frame has x to the runner's right,
y forward and z against the bone's direction for limbs, so the same angles mean the same thing on
every limb. Export converts to glTF axes (x right, y up, facing -z).

Positive rotation about x swings a limb forward, bends an elbow and leans the spine back.
Positive rotation about z turns left. Mirroring a pose negates y and z.
"""
import numpy as np

ARM_DROP = 42.0   # Degrees between a vertical arm and the rest pose.
SIDES = {'R': 1, 'L': -1}


def _side(points):
    return {s: {k: np.array([v[0] * m, v[1], v[2]]) for k, v in points.items()} for s, m in SIDES.items()}


_a = np.radians(ARM_DROP)
_down = np.array([np.sin(_a), 0.0, -np.cos(_a)])
_shoulder = np.array([0.214, -0.022, 1.450])
_elbow = _shoulder + _down * 0.288
_fore = np.array([np.sin(_a) * 0.985, 0.17, -np.cos(_a) * 0.985])
_fore /= np.linalg.norm(_fore)
_wrist = _elbow + _fore * 0.264

JOINTS = _side({
    'hip': (0.102, 0.0, 0.915), 'knee': (0.114, 0.012, 0.496), 'ankle': (0.122, -0.022, 0.100),
    'ball': (0.134, 0.108, 0.034), 'toe': (0.140, 0.186, 0.032),
    'clavicle': (0.028, 0.004, 1.466), 'shoulder': _shoulder, 'elbow': _elbow, 'wrist': _wrist,
})


def unit(v):
    return v / np.linalg.norm(v)


def frame_along(direction, forward=(0, 1, 0)):
    """Columns are the axes of a limb frame whose z points against `direction`."""
    z = -unit(np.asarray(direction, float))
    y = np.asarray(forward, float)
    y = unit(y - z * (y @ z))
    return np.stack([np.cross(y, z), y, z], 1)


EYE = np.eye(3)
BONES = []      # (name, parent, position, frame)


def _bone(name, parent, pos, rot=EYE):
    BONES.append((name, parent, np.asarray(pos, float), rot))


_bone('root', None, (0, 0, 0))
_bone('pelvis', 'root', (0, 0, 0.950))
_bone('spine1', 'pelvis', (0, -0.006, 1.045))
_bone('spine2', 'spine1', (0, -0.012, 1.150))
_bone('chest', 'spine2', (0, -0.016, 1.268))
_bone('neck', 'chest', (0, -0.018, 1.492))
_bone('head', 'neck', (0, 0.006, 1.556))
for s in 'RL':
    m = SIDES[s]
    j = JOINTS[s]
    arm = frame_along(j['elbow'] - j['shoulder'])
    fore = frame_along(j['wrist'] - j['elbow'])
    _bone('clavicle' + s, 'chest', j['clavicle'], EYE)
    _bone('upperarm' + s, 'clavicle' + s, j['shoulder'], arm)
    _bone('pauldron' + s, 'clavicle' + s, j['shoulder'], arm)
    _bone('armtwist' + s, 'upperarm' + s, j['shoulder'] * 0.5 + j['elbow'] * 0.5, arm)
    _bone('forearm' + s, 'upperarm' + s, j['elbow'], fore)
    _bone('foretwist' + s, 'forearm' + s, j['elbow'] * 0.45 + j['wrist'] * 0.55, fore)
    _bone('hand' + s, 'forearm' + s, j['wrist'], fore)
    # Fingers. Local x is dorsal for the right hand and palmar for the left, y runs to the thumb.
    out = fore[:, 0] * m
    fwd, dist = fore[:, 1], -fore[:, 2]
    w = j['wrist']
    for f, (dx, dy, dz, l1) in {'index': (0.004, 0.030, 0.094, 0.043), 'middle': (0.007, 0.008, 0.098, 0.047),
                                'ring': (0.004, -0.0235, 0.090, 0.041)}.items():
        base = w + out * dx + fwd * dy + dist * dz
        d = unit(dist - out * 0.16 + fwd * {'index': 0.07, 'middle': 0.0, 'ring': -0.09}[f])
        fr = frame_along(d, fwd)
        _bone(f + '1' + s, 'hand' + s, base, fr)
        d2 = unit(dist - out * 0.42 + fwd * {'index': 0.05, 'middle': 0.0, 'ring': -0.07}[f])
        _bone(f + '2' + s, f + '1' + s, base + d * l1, frame_along(d2, fwd))
    base = w - out * 0.010 + fwd * 0.026 + dist * 0.026
    d = unit(dist * 0.72 + fwd * 0.62 - out * 0.32)
    fr = frame_along(d, unit(fwd - dist * 0.7))
    _bone('thumb1' + s, 'hand' + s, base, fr)
    d2 = unit(dist * 0.90 + fwd * 0.34 - out * 0.28)
    _bone('thumb2' + s, 'thumb1' + s, base + d * 0.050, frame_along(d2, unit(fwd - dist * 0.4)))
    _bone('thigh' + s, 'pelvis', j['hip'], frame_along(j['knee'] - j['hip']))
    _bone('shin' + s, 'thigh' + s, j['knee'], frame_along(j['ankle'] - j['knee']))
    # The hip plate hangs on its own bone, see hinge() in motion.py.
    _bone('skirt' + s, 'pelvis', j['hip'], frame_along(j['knee'] - j['hip']))
    _bone('knee' + s, 'thigh' + s, j['knee'], frame_along(j['ankle'] - j['knee']))
    toe = unit(np.array([j['toe'][0] - j['ankle'][0], j['toe'][1] - j['ankle'][1], 0]))
    foot = np.stack([np.cross(toe, [0, 0, 1]), toe, [0, 0, 1]], 1)
    _bone('foot' + s, 'shin' + s, j['ankle'], foot)
    _bone('toe' + s, 'foot' + s, j['ball'], foot)

# The Ram rides on the left forearm. Its head slides along the bone, its vents hinge open.
_f = next(b for b in BONES if b[0] == 'forearmL')
_out, _fwd, _dist = -_f[3][:, 0], _f[3][:, 1], -_f[3][:, 2]
_bone('ram', 'forearmL', _f[2] + _dist * 0.06 + _out * 0.03, _f[3])
_bone('ramhead', 'ram', _f[2] + _dist * 0.25 + _out * 0.03, _f[3])
_bone('ramvent', 'ram', _f[2] + _dist * 0.045 + _out * 0.105, _f[3])

NAMES = [b[0] for b in BONES]
INDEX = {n: i for i, n in enumerate(NAMES)}
PARENT = [INDEX[b[1]] if b[1] else -1 for b in BONES]
REST_POS = np.array([b[2] for b in BONES])
REST_ROT = np.array([b[3] for b in BONES])
MODEL_POS = REST_POS
MODEL_LOCAL = np.array([REST_ROT[p].T @ (MODEL_POS[i] - MODEL_POS[p]) if p >= 0 else MODEL_POS[i] for i, p in enumerate(PARENT)])

# Proportions. Every shape is modelled around the joints above and then scaled along the axes of its bone,
# together with the joints that hang from it. Low and wide: a deep trunk on short, thick legs.
BUILD = {'pelvis': (1.08, 1.08, 1.0), 'spine1': (1.10, 1.10, 1.0), 'spine2': (1.10, 1.10, 1.0), 'chest': (1.10, 1.08, 1.0), 'clavicle': (1.10, 1.08, 1.0),
         'upperarm': (1.10, 1.10, 1.0), 'armtwist': (1.10, 1.10, 1.0), 'pauldron': (1.08, 1.08, 1.05), 'forearm': (1.06, 1.06, 1.0), 'foretwist': (1.06, 1.06, 1.0),
         'hand': (1.13, 1.12, 1.08), 'index': (1.12, 1.12, 1.08), 'middle': (1.12, 1.12, 1.08), 'ring': (1.12, 1.12, 1.08), 'thumb': (1.12, 1.12, 1.08),
         'thigh': (1.18, 1.16, 0.975), 'skirt': (1.18, 1.16, 1.0), 'knee': (1.16, 1.14, 1.05), 'shin': (1.16, 1.14, 0.94), 'foot': (1.16, 1.08, 1.0), 'toe': (1.16, 1.08, 1.0)}
# The whole body, so that the helmet is where src/sim/shapes.ts has the head.
SIZE = 1.04
SCALE = SIZE * np.array([BUILD.get(n) or BUILD.get(n.rstrip('RL').rstrip('12')) or BUILD.get(n.rstrip('RL')) or (1, 1, 1) for n in NAMES], float)
LOCAL_POS = np.array([MODEL_LOCAL[i] * SCALE[p] if p >= 0 else MODEL_LOCAL[i] for i, p in enumerate(PARENT)])


def _rest():
    out = np.zeros_like(MODEL_POS)
    for i, p in enumerate(PARENT):
        out[i] = LOCAL_POS[i] if p < 0 else out[p] + REST_ROT[p] @ LOCAL_POS[i]
    return out


# The soles stay on the floor, so the pelvis comes down with the shorter legs.
LOCAL_POS[INDEX['pelvis'], 2] -= _rest()[INDEX['footR'], 2] - MODEL_POS[INDEX['footR'], 2] * SCALE[INDEX['footR'], 2]
REST_POS = _rest()
JOINTS = {s: {k: REST_POS[INDEX[n + s]] for k, n in (('hip', 'thigh'), ('knee', 'shin'), ('ankle', 'foot'), ('ball', 'toe'), ('clavicle', 'clavicle'),
                                                     ('shoulder', 'upperarm'), ('elbow', 'forearm'), ('wrist', 'hand'))} for s in 'RL'}
LOCAL_ROT = np.array([REST_ROT[p].T @ REST_ROT[i] if p >= 0 else REST_ROT[i] for i, p in enumerate(PARENT)])


def euler(x=0.0, y=0.0, z=0.0):
    """Degrees. Applied in the order y, x, z, so z is the outermost turn."""
    x, y, z = np.radians([x, y, z])
    cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z)
    X = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Z @ X @ Y


def half_turn(q, share=0.5):
    """The same rotation, `share` of the way."""
    a = np.arccos(np.clip((np.trace(q) - 1) / 2, -1, 1))
    if a < 1e-5:
        return EYE
    k = (q - q.T) / (2 * np.sin(a))
    a *= share
    return EYE + np.sin(a) * k + (1 - np.cos(a)) * k @ k


# Bones that follow another one: name, driver, share of its rotation.
FOLLOW = {'kneeR': ('shinR', 0.5), 'kneeL': ('shinL', 0.5), 'pauldronR': ('upperarmR', 0.62), 'pauldronL': ('upperarmL', 0.62), 'skirtR': ('thighR', 0.55), 'skirtL': ('thighL', 0.55)}


def solve(pose=None, offset=(0, 0, 0), local=MODEL_LOCAL):
    """World positions and frames. `pose` maps bone names to (x, y, z) degrees or a matrix. `local` picks the modelling or the finished joints."""
    pose = pose or {}
    LOCAL_POS = local
    pos, rot = np.zeros((len(BONES), 3)), np.zeros((len(BONES), 3, 3))
    for i, n in enumerate(NAMES):
        q = pose.get(n)
        if q is None and n in FOLLOW and FOLLOW[n][0] in pose:
            d = pose[FOLLOW[n][0]]
            q = half_turn(d if getattr(d, 'shape', None) == (3, 3) else euler(*d), FOLLOW[n][1])
        q = EYE if q is None else q if getattr(q, 'shape', None) == (3, 3) else euler(*q)
        p = PARENT[i]
        if p < 0:
            pos[i], rot[i] = LOCAL_POS[i] + np.asarray(offset, float), LOCAL_ROT[i] @ q
        else:
            pos[i] = pos[p] + rot[p] @ LOCAL_POS[i]
            rot[i] = rot[p] @ LOCAL_ROT[i] @ q
    return pos, rot
