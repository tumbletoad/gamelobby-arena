"""Running, walking and crouched walking in eight directions.

The ball of the foot moves with the ground for the whole contact, so feet cannot slide. The swing is a
path of the ankle through hand-placed keys: heel to seat, knee drive, reach, pull back to the ground.
"""
import numpy as np
from motion import *

DIRECTIONS = {'f': 0, 'fl': 45, 'l': 90, 'bl': 135, 'b': 180, 'br': -135, 'r': -90, 'fr': -45}
# How far the hips turn away from the aim, so that legs mostly run ahead or backpedal.
HIPS = {'f': 0, 'fl': 34, 'l': 58, 'bl': -40, 'b': 0, 'br': 40, 'r': -58, 'fr': -34}


class Gait:
    """Numbers of one way of moving. Distances run along the direction of travel, 0 under the hips."""

    off = 0.095  # Metres that the body keeps back against the lean, so that the helmet stays where shots look for the head.

    def __init__(self, **k):
        self.__dict__.update(k)


RUN = Gait(speed=8.1, cycle=0.52, fps=60, touch=0.36, leave=-0.56, drop=-0.076, bob=0.020, lean=-26, sway=0.016, roll=4.5, yaw=11, width=0.066, off=0.172,
           # Swing of the ankle: phase after contact, along, up.
           swing=[(0.335, -0.67, 0.385), (0.445, -0.43, 0.470), (0.56, -0.05, 0.400), (0.69, 0.24, 0.320), (0.81, 0.385, 0.265), (0.91, 0.390, 0.185)],
           foot=[(0.0, -7), (0.07, -4), (0.135, -22), (0.215, -62)], ankle=[(0.32, -34), (0.45, -16), (0.62, 2), (0.80, 6), (0.93, -8)])
BACK = Gait(speed=8.1, cycle=0.48, fps=60, touch=0.44, leave=-0.40, drop=-0.105, bob=0.018, lean=-9, sway=0.012, roll=3.5, yaw=7, width=0.075,
            swing=[(0.33, -0.44, 0.245), (0.46, -0.27, 0.36), (0.60, 0.02, 0.41), (0.76, 0.33, 0.37), (0.90, 0.53, 0.235)],
            foot=[(0.0, -34), (0.08, -10), (0.15, -1), (0.21, 10)], ankle=[(0.34, 6), (0.50, 2), (0.70, -12), (0.90, -26)])
# Sideways the steps are shorter and quicker, so the legs do not open like scissors for somebody ahead.
SIDE = Gait(speed=8.1, cycle=0.44, fps=60, touch=0.33, leave=-0.41, drop=-0.074, bob=0.018, lean=-20, sway=0.012, roll=4.0, yaw=8, width=0.060,
            swing=[(0.320, -0.50, 0.335), (0.43, -0.29, 0.405), (0.55, 0.00, 0.360), (0.68, 0.22, 0.300), (0.80, 0.36, 0.250), (0.905, 0.37, 0.160)],
            foot=[(0.0, -9), (0.07, -5), (0.13, -24), (0.20, -60)], ankle=[(0.32, -34), (0.45, -16), (0.62, 2), (0.80, 6), (0.93, -8)])
WALK = Gait(speed=2.6, cycle=0.80, fps=30, touch=0.43, leave=-0.43, drop=-0.074, bob=-0.016, lean=-3, sway=0.020, roll=3.0, yaw=6, width=0.070,
            swing=[(0.55, -0.46, 0.235), (0.68, -0.14, 0.225), (0.80, 0.16, 0.165), (0.92, 0.33, 0.145)],
            foot=[(0.0, 17), (0.055, 2), (0.22, 0), (0.34, -20), (0.434, -50)], ankle=[(0.56, -14), (0.70, 3), (0.86, 9)])
WALKBACK = Gait(speed=2.6, cycle=0.72, fps=30, touch=0.36, leave=-0.40, drop=-0.092, bob=-0.012, lean=-2, sway=0.018, roll=2.5, yaw=5, width=0.080,
                swing=[(0.56, -0.31, 0.205), (0.70, -0.05, 0.245), (0.84, 0.25, 0.235)],
                foot=[(0.0, -30), (0.08, -6), (0.28, 0), (0.43, 14)], ankle=[(0.58, 8), (0.80, -6)])
CROUCH = Gait(speed=4.0, cycle=0.58, fps=60, touch=0.44, leave=-0.38, drop=-0.492, back=-0.26, bob=0.010, lean=-40, sway=0.018, roll=3.5, yaw=9, width=0.115,
              swing=[(0.41, -0.38, 0.215), (0.55, -0.13, 0.210), (0.72, 0.22, 0.195), (0.88, 0.45, 0.150)],
              foot=[(0.0, 4), (0.05, 0), (0.18, -12), (0.314, -44)], ankle=[(0.44, -6), (0.60, 14), (0.86, 12)])
CROUCHBACK = Gait(speed=4.0, cycle=0.54, fps=60, touch=0.33, leave=-0.41, drop=-0.478, back=-0.30, bob=0.010, lean=-43, sway=0.016, roll=2.5, yaw=6, width=0.105,
                  swing=[(0.44, -0.33, 0.190), (0.62, 0.02, 0.235), (0.80, 0.30, 0.225)],
                  foot=[(0.0, -26), (0.07, -4), (0.22, 0), (0.31, 8)], ankle=[(0.46, 14), (0.74, 6)])


def gait(name, g, way, hips):
    """One full cycle. The right foot lands at phase 0, the left one half a cycle later."""
    c = Clip(name, g.cycle, g.fps, loop=True)
    a = np.radians(way)
    along = np.array([-np.sin(a), np.cos(a), 0])
    c.speed = tuple(along[:2] * g.speed)
    hip_way = np.radians(hips)
    right = np.array([np.cos(hip_way), np.sin(hip_way), 0])
    right = right - along * (right @ along)
    right = right / max(np.linalg.norm(right), 0.35)
    turn_in = (way - hips + 180) % 360 - 180          # Travel seen from the hips.
    back = abs(turn_in) > 100
    slant = turn_in - np.sign(turn_in) * 180 if back else turn_in
    contact = (g.touch - g.leave) / (g.speed * g.cycle)
    c.marks = {'contact': contact, 'stride': g.speed * g.cycle}
    phase = c.t / g.cycle
    v = -g.speed * g.cycle                             # Along per phase during contact.
    side_scale = 1 - 0.18 * abs(np.sin(np.radians(slant)))
    for s, m in SIDES.items():
        f = np.mod(phase + (0 if s == 'R' else 0.5), 1.0)
        yaw = hips + 0.30 * slant - 5 * m
        ground_pitch = curve([(p, x, 1) for p, x in g.foot], f)[:, 0]
        balls, feet, knees, toes = [], [], [], []

        def stance(p, pitch):
            """Place of the ankle while the ball holds the ground."""
            s_ = g.touch + v * p
            rot = euler(pitch, 0, yaw) @ FOOT0[s]
            ball = along * s_ + right * (m * g.width) + np.array([0, 0, SOLE])
            return ball, ball - rot @ BALL[s]
        pitch_at = lambda p: float(curve([(q, x, 1) for q, x in g.foot], np.array([p]))[0, 0])
        e = 0.004
        _, a0 = stance(contact, pitch_at(contact))
        _, a0b = stance(contact - e, pitch_at(contact - e))
        _, a1 = stance(0, pitch_at(0))
        _, a1b = stance(e, pitch_at(e))
        keys = [(contact, a0)]
        for p, d, z in g.swing:
            # Feet come closer to the middle while they pass the standing leg.
            keys.append((p, along * d * side_scale + right * (m * g.width * (0.75 if g in (RUN, SIDE) else 1.0)) + np.array([0, 0, z])))
        keys.append((1.0, a1))
        times = np.array([k[0] for k in keys])
        pts = np.array([k[1] for k in keys])
        slopes = np.zeros_like(pts)
        for i in range(1, len(keys) - 1):
            slopes[i] = ((pts[i] - pts[i - 1]) / (times[i] - times[i - 1]) * (times[i + 1] - times[i]) + (pts[i + 1] - pts[i]) / (times[i + 1] - times[i]) * (times[i] - times[i - 1])) / (times[i + 1] - times[i - 1])
        slopes[0], slopes[-1] = (a0 - a0b) / e, (a1b - a1) / e
        for i, p in enumerate(f):
            if p <= contact + 1e-9:
                ball, _ = stance(p, ground_pitch[i])
                balls.append(ball)
                feet.append((ground_pitch[i], 0, yaw))
                toes.append(np.clip(-ground_pitch[i] - 6, 0, 48))
                knees.append(np.nan)
            else:
                k = min(np.searchsorted(times, p, 'right') - 1, len(times) - 2)
                h = times[k + 1] - times[k]
                at = hermite(pts[k], slopes[k], pts[k + 1], slopes[k + 1], h, (p - times[k]) / h)
                balls.append(at)
                feet.append((np.nan, 0, yaw))
                # They bend back in time for a landing on them.
                toes.append(24 * (1 - smooth(contact, contact + 0.10, p)) + np.clip(-g.foot[0][1] - 6, 0, 48) * smooth(0.78, 0.98, p))
                knees.append(p)
        c.data['swing' + s] = np.array(knees)[:, None]
        c.data['ball' + s] = np.array(balls)
        c.data['foot' + s] = np.array(feet, float)
        c.data['toe' + s] = np.array(toes)[:, None]
    w = 2 * np.pi * phase
    mid = contact / 2
    # The hips fall into each step and are highest in flight. A walk vaults over the leg instead.
    peak = 0.5 * (contact + 0.5) if g.bob > 0 else mid + 0.02
    lift = np.cos(2 * (w - 2 * np.pi * peak))
    lift = lift + 0.16 * np.cos(4 * (w - 2 * np.pi * peak) + 0.6)
    onto = np.cos(w - 2 * np.pi * mid)                 # 1 over the right foot, -1 over the left.
    drive = np.cos(w - 2 * np.pi * 0.02)               # 1 when the right leg reaches ahead.
    side = np.array([np.cos(hip_way), np.sin(hip_way)])
    pel = np.zeros((c.count, 3))
    pel[:, :2] = side[None] * (g.sway * onto)[:, None] + along[None, :2] * (0.010 * np.cos(2 * w - 1.0))[:, None]
    pel[:, 2] = g.drop + abs(g.bob) * lift
    crouched = g in (CROUCH, CROUCHBACK)
    lean_f, lean_s = g.lean * np.cos(np.radians(slant)) * (0.55 if back else 1), g.lean * np.sin(np.radians(slant))
    if crouched:
        # Low, the trunk always folds over the thighs, so the helmet stays above the feet.
        pel[:, :2] += g.back * np.array([-np.sin(hip_way), np.cos(hip_way)])
        lean_f, lean_s = g.lean, -7 * np.sin(np.radians(slant))
    c.data['pelvis'] = pel
    tilt = np.zeros((c.count, 3))
    tilt[:, 0] = lean_f + 2.2 * np.cos(2 * w - 0.6)
    tilt[:, 1] = g.roll * onto * -1 + lean_s * 0.8 * (-1 if back else 1)
    tilt[:, 2] = hips + g.yaw * drive * (-1 if back else 1)
    c.data['pelvisR'] = tilt
    # The ribs turn against the hips and stay a beat behind them.
    late = np.cos(w - 2 * np.pi * 0.06)
    spine = np.zeros((c.count, 3))
    spine[:, 0] = (-40 + 5 * abs(np.sin(a)) if crouched else -5 if not back else 1) + 2.0 * np.cos(2 * w - 1.6)
    spine[:, 1] = g.roll * 1.25 * np.cos(w - 2 * np.pi * (mid + 0.03)) - lean_s * 0.45 * (-1 if back else 1)
    spine[:, 2] = -hips * 0.92 - g.yaw * 1.9 * late * (-1 if back else 1)
    c.data['spine'] = spine
    c.set(head=(0, 0, 0), headW=0.9)
    swing = np.cos(w - 2 * np.pi * 0.04)
    big = 1.0 if g in (RUN, BACK, SIDE) else 0.55
    c.data['armR'] = np.stack([-4 - 36 * big * swing, 12 + 3 * swing, 10 + 0 * swing, 82 * big + 10 - 16 * big * np.cos(w - 0.9)], 1)
    c.data['armL'] = np.stack([0 + 27 * big * swing, 17 - 3 * swing, 8 + 0 * swing, 74 * big + 14 + 12 * big * np.cos(w - 0.9)], 1)
    c.set(curlR=(0.7, 0.75, 0.8, 0.5), curlL=(0.8, 0.85, 0.85, 0.6))
    finish(c, g, contact)
    # All of it moves against the lean, until the helmet is where shots look for the head.
    if crouched:
        off = [0.015 + (0 if back else 0.055 * np.sin(-a)), 0.150]
    elif back:
        off = [-0.015 * np.sin(a), 0.015]
    else:
        off = [-0.080 * np.sin(a) * g.speed / 8.1, (g.off * np.cos(a) + 0.030 * abs(np.sin(a))) * g.speed / 8.1]
    for part in ('pelvis', 'ballR', 'ballL'):
        c.data[part][:, :2] -= off
    return c


def finish(c, g, contact):
    """Solves the legs of a cycle once with ankle places in the air and foot angles on the ground."""
    n = c.count
    for s in 'RL':
        free = c.data.pop('swing' + s)[:, 0]
        keys = [(p, x) for p, x in g.ankle]
        place = c.data['ball' + s]
        feet = c.data['foot' + s]
        for i in range(n):
            if np.isnan(free[i]):
                continue
            # The foot hangs from the shin at the ankle angle asked for.
            yaw = feet[i, 2]
            pel = euler(*c.data['pelvisR'][i])
            hip = sk.LOCAL_POS[INDEX['pelvis']] + c.data['pelvis'][i] + pel @ sk.LOCAL_POS[INDEX['thigh' + s]]
            heading = np.degrees(np.arctan2(-pel[0, 1], pel[1, 1]))
            diff = (yaw - heading + 180) % 360 - 180
            pole = euler(z=heading + 0.55 * diff) @ np.array([0, 1.0, 0])
            d = unit(place[i] - hip)
            _, lo = reach(hip, place[i], THIGH, SHIN, -(pole - d * (pole @ d)))
            shin_pitch = np.degrees(np.arctan2(-(lo[:, 2] @ (euler(z=yaw) @ np.array([0, 1.0, 0]))), lo[2, 2]))
            p = free[i]
            first, last = g.foot[-1][1], g.foot[0][1]
            hang = shin_pitch + float(curve([(contact, keys[0][1])] + keys + [(1.0, keys[-1][1])], np.array([p]))[0, 0])
            on = 1 - smooth(contact, contact + 0.13, p)
            near = smooth(0.86, 1.0, p)
            pitch = hang * (1 - on) * (1 - near) + first * on + last * near
            rot = euler(pitch, 0, yaw) @ FOOT0[s]
            feet[i, 0] = pitch
            place[i] = place[i] + rot @ BALL[s]
            # Toes never dip into the floor, and come down only as the ground takes over.
            clear = SOLE + 0.004 + 0.030 * smooth(1.0, 0.90, p) * smooth(contact, contact + 0.12, p)
            place[i][2] = clear + 0.01 * np.logaddexp(0, (place[i][2] - clear) / 0.01)


def all_gaits():
    out = []
    for d, way in DIRECTIONS.items():
        hips = HIPS[d]
        back = d in ('b', 'bl', 'br')
        out.append(gait('run_' + d, BACK if back else SIDE if d in 'lr' else RUN, way, hips))
        out.append(gait('walk_' + d, WALKBACK if back else WALK, way, hips * 0.8))
        out.append(gait('low_' + d, CROUCHBACK if back else CROUCH, way, hips * 0.8))
    return out
