"""Builds the runner's game mesh and maps. Each stage reads what the one before it left in the scratch folder.

node tools/forge/blender.mjs --processor tools/forge/runner/build.py low ao maps mesh
node tools/forge/runner/pack.mjs                          the files in assets/wedge

low     light meshes, texture layout, weights
ao      ambient occlusion in Cycles, over moments of play
maps    normals, wear and paint of both sheets, or of one with maps:a or maps:b
mesh    clips, runner.raw.glb and arms.raw.glb
layout  pictures of the texture sheets

RUNNER=runner builds the suit before this one, for assets/runner. Its own shapes and paint stand in first/, everything else is shared.
"""
import os
import pickle
import sys
import time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
NAME = os.environ.get('RUNNER', 'wedge')
OUT = os.path.join(ROOT, '.audit', 'runner', 'build_' + NAME)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
if NAME == 'runner':
    sys.path.insert(0, os.path.join(HERE, 'first'))
import bpy                      # noqa: E402
import armour                   # noqa: E402
import design                   # noqa: E402
import lowpoly as lp            # noqa: E402
import rig                      # noqa: E402
import sdf                      # noqa: E402

SIZE = int(os.environ.get('RUNNER_SIZE', 2048))
# Narrow grooves, ribs, stitches and fasteners of the shapes in the paint. The suits in assets/ are made without them.
GROOVES = False
# Triangles before hidden faces go, and texture density relative to its neighbours.
BUDGET = {
    'undersuit': (6200, 0.85), 'helmet': (1900, 1.15), 'brow': (1700, 1.5), 'cheeks': (1200, 1.6), 'optic': (300, 1.4), 'sightplate': (900, 1.3), 'sightlip': (460, 2.2), 'jaw': (1100, 1.3), 'neckseal': (420, 0.8),
    'cuirass': (1900, 0.9), 'plastron': (1400, 1.1), 'blades': (1300, 1.05), 'key': (320, 1.2), 'spineblock': (700, 1.0), 'collar': (1000, 1.2), 'lining': (560, 0.8),
    'bellows': (1100, 0.9), 'lame': (520, 1.0), 'lumbar': (200, 1.0), 'belt': (1000, 1.1), 'buckle': (420, 1.4), 'hips': (1100, 0.95), 'rump': (900, 1.05), 'carriers': (360, 1.0), 'drums': (320, 1.0),
    'yoke': (260, 0.9), 'pauldron1': (1150, 1.3), 'lock': (120, 1.7), 'pauldron2': (620, 1.1), 'pauldron3': (460, 1.0), 'biceps': (620, 1.1), 'latch': (220, 1.7), 'damper': (420, 1.6), 'damprod': (90, 1.6), 'forelatch': (260, 1.6),
    'tasset': (560, 1.1), 'cuisse': (760, 1.05), 'ham': (340, 0.9), 'knee': (560, 1.1), 'greave': (900, 1.15), 'calf': (600, 0.95),
    'boot': (620, 0.75), 'sole': (820, 0.7), 'toecap': (300, 1.0), 'heel': (300, 0.95), 'instep': (300, 1.0),
    # The arms fill the lower half of the player's own view, the Ram most of it.
    'glove': (3600, 1.45), 'handplate': (260, 1.4), 'knuckle_thumb': (260, 1.7), 'knuckle': (110, 1.4), 'gauntlet': (1200, 1.3), 'forearmplate': (420, 0.9), 'wristring': (360, 1.1), 'elbow': (300, 0.7),
    'ramhouse': (1300, 1.25), 'ramcover': (700, 1.35), 'ramvent': (420, 1.1), 'ramhead': (2000, 1.35), 'ramrods': (240, 0.8), 'ramseal': (700, 1.2), 'gauge': (240, 1.7), 'lampgauge': (160, 1.4), 'sleeve': (1700, 0.75),
}
BUDGET.update(getattr(armour, 'BUDGET', {}))
ARMS = ('glove', 'handplate', 'knuckle', 'gauntlet', 'forearmplate', 'forelatch', 'wristring', 'elbow', 'biceps', 'latch', 'damp', 'ram', 'gauge', 'lampgauge', 'sleeve')


# What bends or folds. Everything else is a plate with flat faces and creases.
SOFT = ('undersuit', 'sleeve', 'glove', 'neckseal', 'bellows', 'boot')
THIN = ('pauldron2', 'pauldron3', 'biceps', 'latch', 'yoke', 'tasset', 'heel', 'ham', 'instep')


def look_up(name):
    for k in sorted(BUDGET, key=len, reverse=True):
        if name.startswith(k):
            return BUDGET[k]
    raise KeyError(name)


def body():
    b = armour.make()
    # The sleeves share the arms' texture, so the first-person arms need nothing else.
    suit = next(p for p in b.parts if p.name == 'undersuit')
    for s in 'RL':
        fr = b.frame('upperarm' + s)
        lo, hi = fr.world((0, 0, 0)), b.frame('forearm' + s).world((0, 0, 0.27))
        box = (np.minimum(lo, hi) - 0.11, np.maximum(lo, hi) + 0.11)
        near = lambda p, fr=fr, m=(1 if s == 'R' else -1): (fr.local(p)[2] > 0.105) & (p[0] * m > 0.2)
        b.add('sleeve' + s, None, suit.shape, design.SUIT, box, suit.h)
        b.parts[-1].keep, b.parts[-1].zone = near, suit.zone
    suit.keep = lambda p: ~((b.frame('upperarmR').local(p)[2] > 0.128) & (p[0] > 0.2) | (b.frame('upperarmL').local(p)[2] > 0.128) & (p[0] < -0.2))
    return b


def sheet(name):
    """a and b are texture sheets. The optic has none, its coordinates run across the face."""
    return 'o' if name == 'optic' else 'b' if name.startswith(ARMS) else 'a'


def place(b, part, v):
    f = b.frame(part.bone) if part.bone else None
    return f.world(v.T.astype(np.float32)).T if f else v


def clear_face(b, parts):
    """Nothing may stand in front of the optic or out of the helmet. Works on the shapes with all detail and on the light mesh."""
    head, slot = b.frame('head'), sdf.wrap(armour.WINDOW, armour.SIGHT)
    detail, sdf.DETAIL = sdf.DETAIL, True
    for part in b.parts:
        if part.bone != 'head':
            continue
        for kind, p in (('shape', sdf.mesh(part.shape, part.lo, part.hi, 0.0022)[0].T), ('mesh', head.local(parts[part.name]['v'].T.astype(np.float32)))):
            p = p.astype(np.float32)
            out, window = armour.HEAD(p), slot(p) < -0.004
            assert out.max() < 0.019, f'{part.name} ({kind}) stands {out.max() * 1000:.1f} mm out of the helmet'
            if part.name != 'optic':
                assert not (window & (p[1] > 0) & (out > -0.014)).any(), f'{part.name} ({kind}) crosses the sight'
    sdf.DETAIL = detail
    print('>> the sight is clear')


def low():
    b = body()
    sdf.DETAIL = False
    raw = {}
    t0 = time.time()
    for part in b.parts:
        count, density = look_up(part.name)
        # The rim of a plate is thinner than two cells of a coarse grid, and would come out in teeth.
        v, q = sdf.mesh(part.shape, part.lo, part.hi, part.h * (1.6 if part.name.startswith(SOFT) else 0.6 if part.name.startswith(THIN) else 0.8), sharp=not part.name.startswith(SOFT))
        frame = b.frame(part.bone) if part.bone else None
        if frame is not None and np.linalg.det(frame.r) < 0:
            q = q[:, ::-1]
        v = place(b, part, v)
        keep = getattr(part, 'keep', None)
        if keep is not None:
            q = q[keep(v[q].mean(1).T.astype(np.float32))]
            used, q = np.unique(q, return_inverse=True)
            v, q = v[used], q.reshape(-1, 4)
        raw[part.name] = [part, v, q, count, density]
    print('>> shaped', round(time.time() - t0, 1))
    # A rough version of everything decides which faces nobody can ever see. What moves against a part does not hide it, only what is fixed to the same bone.
    rough = {n: lp.decimate(r[1], r[2], max(r[3] * 3, 2400)) for n, r in raw.items()}
    suits = ('undersuit', 'sleeveR', 'sleeveL')

    def join(meshes):
        at = np.cumsum([0] + [len(v) for v, _ in meshes])
        return np.concatenate([v for v, _ in meshes]), np.concatenate([t + o for (_, t), o in zip(meshes, at)])
    # Per triangle of the suit the bone that moves all of it, or -1.
    held = {}
    for n in suits:
        v, t = rough[n]
        bones, w = rig.weigh('undersuit', None, v, b)
        bones = bones.astype(int)
        held[n] = np.where((w[t][:, :, 0] > 0.97).all(1) & (bones[t][:, :1, 0] == bones[t][:, :, 0]).all(1), bones[t][:, 0, 0], -1)

    def solid(bone):
        return join([rough[n] for n in rough if n not in suits and raw[n][0].bone == bone] + [(rough[n][0], rough[n][1][held[n] == rig.sk.INDEX[bone]]) for n in suits])
    everything = join(list(rough.values()))
    out, holes = {}, []
    for n, (v, t) in rough.items():
        part, fine, quads, count, density = raw[n]
        gone = np.zeros(len(t), bool)
        if n in suits:
            for k in np.unique(held[n][held[n] >= 0]):
                m = held[n] == k
                gone[m] = lp.hidden(v, t[m], solid(rig.sk.NAMES[k]))
        else:
            # Around the face and the throat every gap counts.
            gone = lp.hidden(v, t, solid(part.bone), rays=90 if part.bone in ('head', 'chest') else 36)
            gone &= ~lp.beside(t, ~gone)
        t = t[~gone]
        t = t[~lp.crumbs(v, t)]
        v, t = lp.compact(v, t)
        # Inner faces only show when a joint opens. They get a third of the triangles and few texels. The rods of the Ram come out whole at each blow.
        inner = lp.hidden(v, t, everything) & (n != 'ramrods')
        goal = max(int(1.2 * count / len(gone) * ((~inner).sum() + 0.35 * inner.sum())), 24)
        if inner.sum() > 40:
            loose = np.ones(len(v), bool)
            loose[t[~inner]] = False
            loose[lp.rim(t)] = False
            v, t = lp.compact(*lp.decimate(v, t, (~inner).sum() + 0.45 * inner.sum(), loose))
        v, t = lp.compact(*lp.decimate(v, t, goal))
        if n == 'undersuit':
            v, t = lp.refine(v, t, rig.bends)
        elif n.startswith('sleeve'):
            v, t = lp.refine(v, t, rig.folds(b.frame('upperarm' + n[-1])))
        frame = b.frame(part.bone) if part.bone else None
        local = frame.local(v.T.astype(np.float32)).T if frame else v
        if n.startswith(SOFT):
            local, nrm = lp.settle(part.shape, local)
            nrm = (frame.r.T @ nrm.T).T if frame else nrm
        v = place(b, part, local)
        fn, area = lp.face_normals(v, t)
        t = t[area > 1e-9]
        if not n.startswith(SOFT):
            nrm = lp.weighted(v, t)
            pick = np.random.default_rng(1).choice(len(quads), min(len(quads), 4000), False)
            q = fine[quads[pick]]
            up = np.cross(q[:, 2] - q[:, 0], q[:, 3] - q[:, 1])
            open_ = lp.strays(v, t, solid(part.bone), (q.mean(1), up / np.maximum(np.linalg.norm(up, axis=1), 1e-12)[:, None]))
            if len(open_) > 8:
                holes.append((n, len(open_), np.round(open_.mean(0), 3).tolist()))
        chart = lp.charts(v, t)
        _, area = lp.face_normals(v, t)
        dim = np.bincount(chart, area * lp.hidden(v, t, everything)) / np.bincount(chart, area)
        out[n] = {'part': n, 'v': v, 'n': nrm, 't': t, 'chart': chart, 'density': density * np.where(dim > 0.7, 0.4, 1.0), 'sheet': sheet(n)}
        print(f'>> {n:16s} kept {1 - gone.mean():4.0%} {len(t):6d} triangles {chart.max() + 1:3d} charts')
    for h in holes:
        print('>> HOLE', *h)
    clear_face(b, out)
    print('>> light mesh', round(time.time() - t0, 1), 's', sum(len(o['t']) for o in out.values()))
    for s in 'ab':
        group = [o for o in out.values() if o['sheet'] == s]
        used = lp.unwrap(group, SIZE, 5)
        print(f'>> sheet {s}: {len(group)} parts, {used:.0%} used', round(time.time() - t0, 1), 's')
    lens = out['optic']
    p = b.frame('head').local(lens['v'].T.astype(np.float32))
    # Coordinates run from 0 to 1 across the glass, upward by the same measure.
    x, z, w, _ = armour.LENS
    lens['uv'] = np.stack([0.5 + (armour.across(p) - x) / (2 * w), 0.5 + (p[2] - z) / (2 * w)], 1)[lens['t']]
    for o in out.values():
        src, uv, t = lp.split(o)
        v, n = o['v'][src], o['n'][src]
        joints, weights = rig.weigh('undersuit' if o['part'].startswith('sleeve') else o['part'], raw[o['part']][0].bone, v, b)
        o.update(v0=v.astype(np.float32), n0=n.astype(np.float32), uv=uv.astype(np.float32), t=t, joints=joints, weights=weights)
        o['tan0'] = lp.tangents(o['v0'], o['n0'], o['uv'], t)
        v, n = rig.shape_up(v, n, joints, weights)
        o.update(v=v.astype(np.float32), n=n.astype(np.float32))
        o['tan'] = lp.tangents(o['v'], o['n'], o['uv'], t)
    os.makedirs(OUT, exist_ok=True)
    pickle.dump(out, open(os.path.join(OUT, 'low.pkl'), 'wb'))
    print('>> done', round(time.time() - t0, 1), 's')


def layout():
    """Pictures of the texture sheets, one colour per part."""
    import maps as mp
    from lib import image
    parts = read_low()
    for k in 'ab':
        im = np.ones((1024, 1024, 3), np.float32)
        for i, (n, o) in enumerate(parts.items()):
            if o['sheet'] == k:
                tri, _ = mp.raster(o['uv'][o['t']], 1024)
                im[tri >= 0] = np.random.default_rng(i).random(3) * 0.8
        image.write(os.path.join(OUT, f'layout_{k}.png'), im[::-1])


def read_low():
    return pickle.load(open(os.path.join(OUT, 'low.pkl'), 'rb'))


# Moments of play in which the soft shadow between the plates is measured, named as in look.py. The rest pose alone leaves all black that a bent joint lays open, like the lower half of a kneecap in the crouch.
MOMENTS = ('rest', 'idle/riveter', 'idle/breaker@-30', 'idle/arc', 'low/riveter', 'low/arc@20', 'low_f@0.3/riveter', 'run_f/riveter', 'run_f@0.13/riveter', 'run_f@0.26/breaker', 'run_b@0.2/piledriver', 'slide@0.5/breaker', 'jump@0.2/riveter')


def ao():
    from lib import scene, image
    from look import frame_of
    scene.reset()
    s = bpy.context.scene
    s.cycles.samples = 16
    s.render.bake.margin = 0
    s.render.bake.use_clear = False
    w = bpy.data.worlds.new('w')
    s.world = w
    w.light_settings.distance = 0.22
    parts = {n: o for n, o in read_low().items() if o['sheet'] != 'o'}
    at = np.cumsum([0] + [len(o['v']) for o in parts.values()])
    tris = np.concatenate([o['t'] + a for o, a in zip(parts.values(), at)])
    # One mesh of all parts bakes five times as fast as one bake for each part.
    ob = lp.to_blender('suit', np.concatenate([o['v'] for o in parts.values()]), tris)
    me = ob.data
    me.uv_layers.new(name='uv').uv.foreach_set('vector', np.concatenate([o['uv'][o['t']] for o in parts.values()]).astype(np.float32).ravel())
    me.polygons.foreach_set('use_smooth', np.ones(len(tris), bool))
    images = {}
    for k in 'ab':
        images[k] = bpy.data.images.new('ao' + k, SIZE, SIZE, float_buffer=True)
        m = bpy.data.materials.new('ao' + k)
        m.use_nodes = True
        node = m.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = images[k]
        m.node_tree.nodes.active = node
        me.materials.append(m)
    me.polygons.foreach_set('material_index', np.concatenate([np.full(len(o['t']), 'ab'.index(o['sheet']), np.int32) for o in parts.values()]))
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    total, square = {k: 0 for k in 'ab'}, {k: 0 for k in 'ab'}
    for moment in MOMENTS:
        P, R = frame_of(moment)
        shapes = []
        for n, o in parts.items():
            v, nrm = rig.posed(o, P, R)
            if n in ('ramhead', 'ramrods'):
                # Half way out, so the back of the hammer is not baked as black as it is behind a closed gap.
                v = v - R[rig.sk.INDEX['ramhead']][:, 2] * 0.075
            shapes.append((v, nrm))
        me.vertices.foreach_set('co', np.concatenate([v for v, _ in shapes]).astype(np.float32).ravel())
        me.normals_split_custom_set_from_vertices(np.concatenate([q for _, q in shapes]).tolist())
        me.update()
        for im in images.values():
            im.pixels.foreach_set(np.full(SIZE * SIZE * 4, -1, np.float32))
            im.update()
        bpy.ops.object.bake(type='AO')
        for k, im in images.items():
            a = image.from_blender(im)[..., 0]
            total[k] = total[k] + a
            square[k] = square[k] + a * a
        print('>> shadow of', moment, flush=True)
    for k in 'ab':
        # A place counts most in the moments in which one can see it. Texels at a seam that the bake leaves out take the value beside them, or they show as pale cracks.
        baked = total[k] >= 0
        shade = np.where(total[k] > 1e-3, square[k] / np.maximum(total[k], 1e-3), 0)
        shade = image.dilate(shade[..., None], baked, 10)
        shade[~image.dilate(baked[..., None].astype(np.float32), baked, 10).astype(bool)] = 1
        image.write(os.path.join(OUT, f'ao_{k}.exr'), shade)


def maps(only=''):
    import maps as mp
    from lib import image
    # Said here, so the paint is the same after `low` and in a run of its own.
    sdf.DETAIL = GROOVES
    b = body()
    shapes = {p.name: p for p in b.parts}
    parts = read_low()
    for k in only or 'ab':
        t = time.time()
        path = os.path.join(OUT, f'ao_{k}.exr')
        shade = image.read(path)[::-1, :, 0] if os.path.exists(path) else np.ones((SIZE, SIZE), np.float32)
        group = []
        for n, o in parts.items():
            if o['sheet'] == k:
                o['part'] = shapes[n]
                group.append(o)
        base, normal, orm, mask, filled = mp.bake(group, b, SIZE, shade)
        print('>> baked sheet', k, round(time.time() - t, 1), 's')
        everything = np.concatenate([base, normal, orm, mask], 2)[::-1]
        everything = image.dilate(everything, filled[::-1], 10)
        base, normal, orm, mask = everything[..., :3], everything[..., 3:6], everything[..., 6:9], everything[..., 9:]
        # Empty texels get the mean colour, so small levels do not darken.
        name = {'a': 'body', 'b': 'arms'}[k]
        image.write(os.path.join(OUT, f'{name}_base.png'), image.to_srgb(base))
        image.write(os.path.join(OUT, f'{name}_normal.png'), normal * 0.5 + 0.5, bits=16)
        image.write(os.path.join(OUT, f'{name}_orm.png'), orm)
        image.write(os.path.join(OUT, f'{name}_mask.png'), mask)
        print('>> wrote', name, round(time.time() - t, 1), 's')


# Small parts that would take triangles from the outline of a far level. The plates of the forearms, the elbows and the knuckles stay: without them one sees the dark suit under them.
SMALL = {2: ('gauge', 'lampgauge', 'damprod', 'ramvent'),
         3: ('gauge', 'lampgauge', 'damprod', 'ramvent', 'ramrods', 'key', 'forelatch', 'drums', 'wristring', 'latch', 'lock', 'knuckle')}


def merged(parts, names):
    out, base = {k: [] for k in ('v', 'n', 'tan', 'uv', 'joints', 'weights', 't')}, 0
    for n in names:
        o = parts[n]
        for k in out:
            out[k].append(o[k] + base if k == 't' else o[k])
        base += len(o['v'])
    return {k: np.concatenate(v) for k, v in out.items()}


def dome(uv, head):
    """Normals of the glass. It mirrors as one clean dome that leans forward, which its few triangles would never give."""
    u, v = (np.asarray(uv, float).T - 0.5) * 2
    way = np.stack([0.16 + 0.26 * u, np.ones_like(u), 0.5 * v - 0.05]).astype(np.float32)
    n = (head.world(way) - head.world(way * 0)).T
    return (n / np.linalg.norm(n, axis=1)[:, None]).astype(np.float32)


def mesh():
    from glb import Glb
    import clips
    parts = read_low()
    # Skin weights and proportions are applied here, so a change of them needs no new textures.
    b = body()
    bones = {p.name: p.bone for p in b.parts}
    for k, o in parts.items():
        o['joints'], o['weights'] = rig.weigh('undersuit' if k.startswith('sleeve') else k, bones[k], o['v0'], b)
        v, n = rig.shape_up(o['v0'], o['n0'], o['joints'], o['weights'])
        o.update(v=v.astype(np.float32), n=n.astype(np.float32) if k != 'optic' else dome(o['uv'], b.frame('head')))
        o['tan'] = lp.tangents(o['v'], o['n'], o['uv'], o['t'])
    g = Glb()
    g.skeleton(sockets=clips.sockets())
    trunk = [n for n, o in parts.items() if o['sheet'] == 'a']
    arms = [n for n, o in parts.items() if o['sheet'] == 'b']
    for level in range(4):
        fits = lambda names: [n for n in names if not n.startswith(SMALL.get(level, ('-',)))]
        g.mesh(f'body_{level}', [('body', merged(parts, fits(trunk)))])
        g.mesh(f'arms_{level}', [('arms', merged(parts, fits(arms)))])
        g.mesh(f'optic_{level}', [('optic', merged(parts, ['optic']))])
    clips.into(g)
    g.save(os.path.join(OUT, 'runner.raw.glb'))
    # The player's own arms keep the size they had when the view was made around them.
    f = Glb(1 / rig.sk.SIZE)
    sk = rig.sk
    keep = [n for n in sk.NAMES if n in ('root', 'pelvis', 'spine1', 'spine2', 'chest') or n[-1] in 'RL' and not n.startswith(('thigh', 'skirt', 'shin', 'knee', 'foot', 'toe')) or n.startswith('ram')]
    f.skeleton(keep, [x for x in clips.sockets() if x[1] in keep])
    f.mesh('arms', [('arms', merged(parts, arms))])
    f.save(os.path.join(OUT, 'arms.raw.glb'))
    print('>> wrote', {n: round(os.path.getsize(os.path.join(OUT, n)) / 1e6, 1) for n in ('runner.raw.glb', 'arms.raw.glb')}, 'MB', len(clips.names()), 'clips')


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for stage in a:
        name, _, sheet_ = stage.partition(':')
        {'low': low, 'layout': layout, 'ao': ao, 'maps': maps, 'mesh': mesh}[name](*filter(None, [sheet_]))
