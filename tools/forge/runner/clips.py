"""Every clip of the runner by name."""
import actions
import gaits
import holds
from motion import *

KINDS = {'run': (gaits.RUN, gaits.BACK, 1.0), 'walk': (gaits.WALK, gaits.WALKBACK, 0.8), 'low': (gaits.CROUCH, gaits.CROUCHBACK, 0.8)}


def names():
    return [k + '_' + d for k in KINDS for d in gaits.DIRECTIONS] + list(actions.ALL) + ['hold_' + t for t in holds.HOLDS]


def make(name):
    if name in actions.ALL:
        return actions.ALL[name]()
    kind, rest = name.split('_')
    if kind == 'hold':
        return holds.hold(rest, actions.STAND)
    ahead, back, share = KINDS[kind]
    return gaits.gait(name, back if rest in ('b', 'bl', 'br') else ahead, gaits.DIRECTIONS[rest], gaits.HIPS[rest] * share)


def sockets():
    """Places on the body as (name, bone, offset, frame)."""
    g = sk.SIZE
    left = holds.GRIP * (-1, 1, 1)
    return [('grip_r', 'handR', holds.GRIP * g, holds.SOCKET), ('grip_l', 'handL', left * g, holds.SOCKET), ('back', 'chest', (0.0, -0.235 * g, 0.03 * g), np.eye(3)), ('ram_face', 'ramhead', (-0.076 * g, 0, -0.115 * g), np.eye(3))]


def into(g):
    """Writes every clip to a GLB, only for the bones that move."""
    for name in names():
        c = make(name)
        L, M = c.local()
        turns, moves = {}, {}
        for i, n in enumerate(sk.NAMES):
            if n == 'root':
                continue
            still = np.abs(L[:, i] - L[:1, i]).max() < 1e-4
            if still and np.abs(L[0, i] - sk.LOCAL_ROT[i]).max() < 1e-4:
                continue
            turns[n] = L[:, i]
            if np.abs(M[:, i] - sk.LOCAL_POS[i]).max() > 2e-4:
                moves[n] = M[:, i]
        g.clip(name, c.t if not name.startswith('hold_') else np.arange(len(holds.PITCH)) * 0.25, turns, moves)


# Single poses for pictures.
POSES = {
    # Weight on both feet, a little wider than the shoulders, Ram arm ahead.
    'stand': {'ballR': (0.205, 0.030, SOLE), 'ballL': (-0.195, 0.200, SOLE), 'footR': (0, 0, -24), 'footL': (0, 0, 12), 'pelvis': (0.006, 0.0, -0.040), 'pelvisR': (-2, 1, 10),
              'spine': (-6, -2, -14), 'chest': (0, 0, 0), 'head': (-2, 0, 4), 'armR': (-6, 24, 10, 44), 'armL': (24, 22, -2, 62), 'curlL': (0.92, 0.92, 0.92, 0.8), 'curlR': (0.62, 0.68, 0.72, 0.5), 'handR': (6, 0, 10)},
    # The same on every side, for outlines.
    'square': {'ballR': (0.170, 0.075, SOLE), 'ballL': (-0.170, 0.075, SOLE), 'footR': (0, 0, -14), 'footL': (0, 0, 14), 'pelvis': (0, 0, -0.025), 'armR': (2, 20, 6, 26), 'armL': (2, 22, 4, 34),
               'curlL': (0.8, 0.85, 0.85, 0.7), 'curlR': (0.6, 0.65, 0.7, 0.5)},
}
