"""How each tool is held, over the whole range of the aim.

A hold clip has one frame per pitch in PITCH. The game samples it by pitch instead of by time.
Places are metres from the middle between the shoulders, in the frame of the aim: right, forward, up.
"""
import numpy as np
from motion import *

PITCH = (-89, -45, 0, 45, 89)
PIVOT = np.array([0, 0.0, 1.42 * sk.SIZE])
GRIP = np.array([-0.0405, 0.0067, -0.082])           # Centre of a closed fist in the frame of the right hand, before the size of the body.
FIST = np.array([[1, 0, 0], [0, 0, -1.0], [0, 1.0, 0]])   # Thumb up, knuckles ahead.
RAKE = -9                                          # The handles of all tools lean back this far.
WEB = -26                                          # The right hand turns this far around the handle, so its wrist is behind the tool and not beside it.
RIGHT = euler(RAKE) @ euler(z=WEB) @ FIST          # The right hand in the frame of the tool.
SOCKET = RIGHT.T                                   # A tool in the frame of the hand, forward y and up z.

# at: palm of the right hand. left: palm of the left hand from there. turn: how far the chest turns aside.
HOLDS = {
    'riveter': dict(at=(0.085, 0.35, -0.085), left=(0, 0.157, -0.022), turn=-20),
    'breaker': dict(at=(0.135, 0.265, -0.225), left=(0, 0.127, -0.018), turn=-27),
    'arc': dict(at=(0.115, 0.295, -0.165), left=(0, 0.140, -0.026), turn=-23),
    'piledriver': dict(at=(0.150, 0.270, -0.045), left=(0, 0.211, -0.034), turn=-30),
    'plumbline': dict(at=(0.090, 0.215, -0.060), left=(0, 0.300, 0.056), turn=-36, under=True),
}
CHEST = (-34, -17, -3, 17, 32)
FIST_TURN = -40
SHIFT = np.array([(0, 0.34, 0.05), (0, 0.12, 0.02), (0, 0, 0), (0, -0.02, -0.06), (0, 0.07, -0.17)])
RIGHT_ELBOW = np.array([(0.80, -0.55, -0.1), (0.66, -0.50, -0.45), (0.55, -0.35, -0.75), (0.62, -0.05, -0.78), (0.72, 0.30, -0.62)])
LEFT_ELBOW = np.array([(-0.90, -0.30, 0.1), (-0.70, -0.35, -0.48), (-0.34, -0.15, -0.93), (-0.46, 0.08, -0.88), (-0.62, 0.45, -0.60)])


def under(distal, thumb):
    """Frame of a left hand from the way of the knuckles and of the thumb."""
    z = -unit(np.asarray(distal, float))
    y = np.asarray(thumb, float)
    y = unit(y - z * (y @ z))
    return np.stack([np.cross(y, z), y, z], 1)


def palm(hand, side):
    return hand @ (GRIP * sk.SIZE * (1 if side == 'R' else -1, 1, 1))


def grips(h, pitch, shift, base=PIVOT, elbows=(RIGHT_ELBOW[2], LEFT_ELBOW[2])):
    """Wrist, hand frame and elbow side of both arms for one aim."""
    aim = euler(pitch)
    # A tool held low would swing into the belly as the aim goes down, so it comes up to the line of the eyes.
    place = np.array(h['at'], float) * sk.SIZE + (0.018, 0.012, 0)
    place[2] += (-0.05 - place[2]) * np.sin(np.radians(max(-pitch, 0)))
    at = base + np.asarray(shift) + aim @ place
    right = aim @ RIGHT
    # The fist turns around the foregrip until it is in line with the forearm, so the back of the hand stays clear of the Ram.
    left = aim @ (under((0.80, 0.10, 0.58), (0.0, 1, 0.1)) if h.get('under') else euler(-5) @ euler(z=h.get('fist', FIST_TURN)) @ FIST)
    other = at + aim @ np.asarray(h['left'], float)
    return (at - palm(right, 'R'), right, elbows[0]), (other - palm(left, 'L'), left, elbows[1])


def hold(tool, stance):
    h = HOLDS[tool]
    c = Clip('hold_' + tool, 1.0, 4)
    for k, v in stance.items():
        c.set(**{k: v})
    pel = np.asarray(stance['pelvisR'], float)
    drop = np.asarray(stance['pelvis'], float)
    c.data['spine'] = np.array([(p - pel[0], 0, h['turn'] - pel[2]) for p in CHEST], float)
    c.data['head'] = np.array([(np.clip(0.90 * p, k - 35, k + 30), 0, 0) for p, k in zip(PITCH, CHEST)], float)
    c.set(headW=1.0, curlR=(0.50, 0.93, 0.93, 0.80), curlL=(0.78, 0.80, 0.80, 0.55) if h.get('under') else (0.92, 0.92, 0.92, 0.80))
    c.set(clavL=(0, 3, -9), clavR=(0, -2, 5))
    base = PIVOT + drop * (1, 1, 1)
    both = [grips(h, p, SHIFT[i], base, (RIGHT_ELBOW[i], LEFT_ELBOW[i])) for i, p in enumerate(PITCH)]
    c.data['gripR'] = lambda i: both[i][0]
    c.data['gripL'] = lambda i: both[i][1]
    return c


def over(c, tool, pitch):
    """Puts both hands on a tool in a frame of another clip, the way the game lays a hold over a run."""
    h = HOLDS[tool]
    c = {k: v for k, v in c.items() if k not in ('armR', 'armL')}
    pel = np.asarray(c.get('pelvisR', (0, 0, 0)), float)
    lean = float(np.asarray(c.get('spine', (0, 0, 0)), float)[0]) if pitch == 0 else float(np.interp(pitch, PITCH, CHEST)) - pel[0]
    c.update(spine=(lean, 0, h['turn'] - pel[2]), head=(0.9 * pitch, 0, 0), headW=1.0, curlR=(0.50, 0.93, 0.93, 0.80), curlL=(0.92, 0.92, 0.92, 0.80), clavL=(0, 3, -9), clavR=(0, -2, 5))
    P, _ = pose(c)
    middle = (P[INDEX['upperarmR']] + P[INDEX['upperarmL']]) / 2
    pick = lambda table: np.array([np.interp(pitch, PITCH, np.asarray(table)[:, i]) for i in range(3)])
    # The hold is made for shoulders square to the aim, so only the height and the lean of the chest are taken over.
    c['gripR'], c['gripL'] = grips(h, pitch, pick(SHIFT), np.array([middle[0] * 0.5, middle[1], middle[2] - 0.03]), (pick(RIGHT_ELBOW), pick(LEFT_ELBOW)))
    return c
