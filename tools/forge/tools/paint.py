"""Cycles materials with wear that has a cause. All noise lives in tool space in millimetres.

Vertex attributes steer them, all optional:
  stripe  signed distance in mm to the edge of the ivory band, positive inside
  bare    signed distance in mm to the edge of a machined face, positive inside
  wear    0..1 rubbed by hands, straps or impact
  heat    0..1 tempered by heat
  oil     0..1 wet with oil
  grain   coordinate in mm across the machining marks
  bend    curvature at the scale of a knock, set by the kit for castings
"""
import bpy

# Works paint: matte, dark and worn. It marks panels and is never the main mass of a tool.
ENAMEL = {
    'green': (.032, .058, .046),
    'ochre': (.135, .102, .055),
    'teal': (.016, .048, .053),
    'oxide': (.086, .034, .025),
    'bone': (.205, .195, .168),
    'ivory': (.560, .520, .420),
}
IVORY = (.330, .305, .245)
PRIMER = (.105, .050, .034)
IRON = (.43, .42, .40)

handles = {}


class G:
    """Small helper around a node tree."""

    def __init__(self, tree, unit):
        self.t, self.unit = tree, unit

    def new(self, kind, **values):
        n = self.t.nodes.new(kind)
        for k, v in values.items():
            setattr(n, k, v)
        return n

    def wire(self, a, b):
        if hasattr(a, 'links'):
            self.t.links.new(a, b)
        elif hasattr(b.default_value, '__len__') and not hasattr(a, '__len__'):
            b.default_value = [a] * len(b.default_value)
        elif hasattr(a, '__len__') and len(b.default_value) == 4 and len(a) == 3:
            b.default_value = (*a, 1)
        else:
            b.default_value = a

    def math(self, op, a, b=0.0, c=0.0, clamp=False):
        n = self.new('ShaderNodeMath', operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b, c)):
            self.wire(v, n.inputs[i])
        return n.outputs[0]

    def add(self, *a):
        r = a[0]
        for b in a[1:]:
            r = self.math('ADD', r, b)
        return r

    def mul(self, *a):
        r = a[0]
        for b in a[1:]:
            r = self.math('MULTIPLY', r, b)
        return r

    def step(self, v, lo, hi):
        n = self.new('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
        self.wire(v, n.inputs[0])
        self.wire(lo, n.inputs[1])
        self.wire(hi, n.inputs[2])
        return n.outputs[0]

    def lerp(self, f, a, b):
        return self.add(a, self.mul(f, self.math('SUBTRACT', b, a)))

    def mix(self, f, a, b, mode='MIX'):
        n = self.new('ShaderNodeMix', data_type='RGBA', blend_type=mode)
        self.wire(f, n.inputs[0])
        self.wire(a, n.inputs[6])
        self.wire(b, n.inputs[7])
        return n.outputs[2]

    def attr(self, name):
        n = self.new('ShaderNodeAttribute', attribute_name=name)
        return n.outputs['Vector'] if name == 'rest' else n.outputs['Fac']

    def scale(self, v, s):
        n = self.new('ShaderNodeVectorMath', operation='MULTIPLY')
        self.wire(v, n.inputs[0])
        self.wire(s if hasattr(s, '__len__') else (s, s, s), n.inputs[1])
        return n.outputs[0]

    def noise(self, vec, s, detail=4, rough=.55, seed=0.0, dims='3D'):
        n = self.new('ShaderNodeTexNoise', noise_dimensions=dims)
        n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = rough
        if dims == '1D':
            self.wire(self.add(self.mul(vec, s), seed), n.inputs['W'])
            n.inputs['Scale'].default_value = 1
        else:
            off = self.new('ShaderNodeVectorMath', operation='ADD')
            self.wire(self.scale(vec, s), off.inputs[0])
            off.inputs[1].default_value = (seed * 17.1, seed * 5.3, seed * 9.7)
            self.wire(off.outputs[0], n.inputs['Vector'])
            n.inputs['Scale'].default_value = 1
        return n.outputs[0]

    def occlusion(self, mm, inside, samples=12):
        n = self.new('ShaderNodeAmbientOcclusion', inside=inside, only_local=True, samples=samples)
        n.inputs['Distance'].default_value = mm * self.unit
        return self.math('SUBTRACT', 1.0, n.outputs['AO'])

    def bump(self, height, mm, normal=None):
        n = self.new('ShaderNodeBump')
        n.inputs['Strength'].default_value = 1
        n.inputs['Distance'].default_value = mm * self.unit
        self.wire(height, n.inputs['Height'])
        if normal is not None:
            self.wire(normal, n.inputs['Normal'])
        return n.outputs[0]


def common(g):
    p = g.attr('rest')
    edge = g.math('MAXIMUM', g.occlusion(2.4, True), g.mul(g.step(g.attr('bend'), .05, .26), .9))
    cave = g.occlusion(7.0, False)
    return dict(p=p, edge=edge, cave=cave, big=g.noise(p, .022, 5, .6, 1), mid=g.noise(p, .11, 5, .6, 2), small=g.noise(p, .55, 4, .6, 3), fine=g.noise(p, 2.2, 3, .6, 4))


def scratches(g, p, seed=0.0, amount=.70):
    """Sparse hairlines in two directions. They cluster, as real ones do."""
    a = g.noise(p, (.035, 2.6, 2.6), 1, .5, 7 + seed)
    b = g.noise(p, (1.9, .05, 2.4), 1, .5, 9 + seed)
    where = g.step(g.noise(p, .03, 3, .6, 11 + seed), .5, .68)
    return g.mul(where, g.math('MAXIMUM', g.step(a, amount, amount + .05), g.step(b, amount + .01, amount + .06)))


def bare_steel(g, c, base=IRON, rough=.30, marks=1.0):
    """Machined metal: colour, roughness and height."""
    p = c['p']
    line = g.noise(g.add(g.attr('grain'), g.mul(c['small'], .05)), 5.5, 3, .7, 3, '1D')
    s = scratches(g, p)
    col = g.mix(g.step(c['mid'], .35, .75), base, tuple(k * .80 for k in base))
    col = g.mix(g.mul(g.step(c['cave'], .25, .8), .75), col, (.045, .038, .030))
    heat = g.add(g.attr('heat'), g.mul(g.math('SUBTRACT', c['mid'], .5), .18))
    ramp = g.new('ShaderNodeValToRGB')
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = .12, (1, 1, 1, 1)
    e[1].position, e[1].color = .95, (.33, .34, .37, 1)
    for at, tint in ((.34, (1.0, .80, .46)), (.50, (.72, .40, .22)), (.62, (.42, .24, .36)), (.76, (.24, .32, .52))):
        k = e.new(at)
        k.color = (*tint, 1)
    g.wire(heat, ramp.inputs[0])
    col = g.mix(1.0, col, ramp.outputs[0], 'MULTIPLY')
    r = g.add(rough, g.mul(g.math('SUBTRACT', line, .5), .22 * marks), g.mul(g.math('SUBTRACT', c['mid'], .5), .22), g.mul(s, .18), g.mul(g.step(c['cave'], .3, .9), .25))
    h = g.add(g.mul(line, .035 * marks), g.mul(s, -.05), g.mul(c['small'], .02))
    return col, r, h


def enamel(g, colour, chips=1.0, gloss=.50):
    """Matte works paint on steel. It chips to primer and iron only on edges that a part marks with 'wear': where hands hold it and where it meets the floor."""
    c = common(g)
    p, edge, cave = c['p'], c['edge'], c['cave']
    metal, mrough, mheight = bare_steel(g, c, tuple(k * .92 for k in IRON), .36)
    lump = g.noise(p, .16, 1.5, .42, 13)
    crumb = g.noise(p, .62, 1.0, .4, 14)
    n = g.add(g.mul(g.math('SUBTRACT', lump, .5), 1.25), g.mul(g.math('SUBTRACT', crumb, .5), .62), g.mul(g.math('SUBTRACT', c['big'], .5), 1.0))
    rubbed = g.attr('wear')
    hit = g.add(g.mul(g.step(edge, .22, .85), g.add(.10, g.mul(rubbed, .55 * chips))), g.mul(rubbed, .30), g.mul(n, .72))
    faced = g.step(g.add(g.attr('bare'), g.mul(g.math('SUBTRACT', c['small'], .5), .5)), -.12, .12)
    gone = g.math('MAXIMUM', g.step(hit, .60, .64), faced)
    primer = g.math('MAXIMUM', g.step(hit, .535, .565), g.step(g.add(g.attr('bare'), g.mul(g.math('SUBTRACT', c['mid'], .5), 1.6)), -.5, -.2))
    band = g.step(g.add(g.attr('stripe'), g.mul(g.math('SUBTRACT', c['fine'], .5), .12)), -.08, .08)
    coat = g.mix(band, colour, IVORY)
    coat = g.mix(g.mul(g.step(c['big'], .35, .75), .30), coat, tuple(k * .72 for k in colour), 'MIX')
    coat = g.mix(g.mul(g.step(c['mid'], .55, .8), .10), coat, (.75, .72, .62))
    s = scratches(g, p, 3, .72)
    coat = g.mix(g.mul(s, .35), coat, (.55, .53, .47))
    dirt = g.mul(g.step(g.add(cave, g.mul(g.math('SUBTRACT', c['mid'], .5), .5)), .22, .80), .80)
    oil = g.mul(g.attr('oil'), g.step(g.noise(p, (.10, .10, .035), 4, .6, 21), .35, .62))
    coat = g.mix(g.math('MAXIMUM', dirt, g.mul(oil, .8)), coat, (.026, .021, .016))
    base = g.mix(primer, coat, g.mix(g.mul(c['small'], .8), PRIMER, (.09, .055, .042)))
    base = g.mix(gone, base, metal)
    crough = g.add(gloss, g.mul(g.math('SUBTRACT', c['mid'], .5), .20), g.mul(g.math('SUBTRACT', c['fine'], .5), .08), g.mul(s, .2), g.mul(dirt, .35), g.mul(oil, -.12), g.mul(g.step(edge, .05, .5), .08))
    rough = g.lerp(gone, g.lerp(primer, crough, .68), mrough)
    peel = g.add(g.mul(g.noise(p, .34, 2, .5, 31), .10), g.mul(g.noise(p, .09, 3, .5, 33), .34))
    height = g.add(g.mul(g.math('SUBTRACT', 1.0, primer), .13), g.mul(g.math('SUBTRACT', 1.0, gone), .07), g.lerp(faced, peel, mheight))
    return base, rough, gone, g.bump(height, 1.0), None


def steel(g, base=IRON, rough=.27, marks=1.0, metal=1.0):
    c = common(g)
    col, r, h = bare_steel(g, c, base, rough, marks)
    worn = g.step(c['edge'], .2, .8)
    col = g.mix(g.mul(worn, .55), col, (.66, .65, .62))
    return col, g.add(r, g.mul(worn, -.05)), metal, g.bump(h, 1.0), None


def p_line(g, c):
    """Position stretched along the tool, so rubbing leaves streaks instead of spots."""
    return g.scale(c['p'], (.9, .10, .9))


def dark(g, tone=.050, rough=.42):
    """Blackened steel. Bright again where it is touched."""
    c = common(g)
    metal, mr, mh = bare_steel(g, c, (.40, .39, .37), .30)
    n = g.add(g.mul(g.math('SUBTRACT', c['mid'], .5), .55), g.mul(g.math('SUBTRACT', g.noise(p_line(g, c), 1.0, 2, .5, 17), .5), .22))
    rubbed = g.attr('wear')
    worn = g.step(g.add(g.mul(g.step(c['edge'], .30, 1.0), g.add(.38, g.mul(rubbed, .34))), g.mul(rubbed, .46), g.mul(n, 1.25)), .46, .96)
    s = scratches(g, c['p'], 5, .71)
    worn = g.math('MAXIMUM', worn, g.mul(s, .5))
    skin = g.mix(c['mid'], (tone, tone * 1.02, tone * 1.06), (tone * 1.7, tone * 1.6, tone * 1.5))
    skin = g.mix(g.mul(g.step(c['cave'], .3, .9), .7), skin, (.05, .034, .022))
    base = g.mix(worn, skin, metal)
    r = g.lerp(worn, g.add(rough, g.mul(g.math('SUBTRACT', c['mid'], .5), .24), g.mul(g.math('SUBTRACT', c['fine'], .5), .10)), mr)
    return base, r, g.lerp(worn, .85, 1.0), g.bump(g.add(g.mul(mh, .8), g.mul(c['fine'], .025)), 1.0), None


def graphite(g, tone=.042):
    """Machined steel under a hard graphite coat: the main mass of every tool. Long tool marks, thin bright edges."""
    c = common(g)
    metal, mr, mh = bare_steel(g, c, (.42, .41, .40), .30)
    line = g.noise(g.add(g.attr('grain'), g.mul(c['small'], .04)), 3.2, 4, .75, 19, '1D')
    n = g.add(g.mul(g.math('SUBTRACT', c['mid'], .5), .42), g.mul(g.math('SUBTRACT', g.noise(p_line(g, c), 1.0, 2, .5, 17), .5), .30))
    rubbed = g.attr('wear')
    worn = g.step(g.add(g.mul(g.step(c['edge'], .30, 1.0), g.add(.41, g.mul(rubbed, .34))), g.mul(rubbed, .46), g.mul(n, 1.15)), .47, .90)
    s = scratches(g, c['p'], 6, .72)
    worn = g.math('MAXIMUM', worn, g.mul(s, .35))
    skin = g.mix(c['big'], (tone * .80, tone * .84, tone * .90), (tone * 1.45, tone * 1.45, tone * 1.45))
    skin = g.mix(g.mul(g.step(c['mid'], .5, .85), .30), skin, (tone * 2.0, tone * 1.95, tone * 1.85))
    skin = g.mix(g.mul(g.step(c['cave'], .25, .9), .75), skin, (.020, .016, .012))
    skin = g.mix(g.mul(g.attr('oil'), g.mul(g.step(c['mid'], .35, .7), .7)), skin, (.012, .011, .010))
    base = g.mix(worn, skin, metal)
    r = g.lerp(worn, g.add(.49, g.mul(g.math('SUBTRACT', line, .5), .16), g.mul(g.math('SUBTRACT', c['mid'], .5), .20), g.mul(g.attr('oil'), -.14)), mr)
    return base, r, g.lerp(worn, .55, 1.0), g.bump(g.add(g.mul(line, .045), g.mul(c['fine'], .02), g.mul(s, -.03)), 1.0), None


def cast_iron(g):
    """Unpainted manganese casting: rough skin, bright where it bites."""
    c = common(g)
    metal, mr, mh = bare_steel(g, c, (.46, .45, .43), .26, .6)
    n = g.add(g.mul(g.math('SUBTRACT', c['mid'], .5), .7), g.mul(g.math('SUBTRACT', g.noise(p_line(g, c), 1.0, 2, .5, 17), .5), .3))
    worn = g.step(g.add(g.mul(g.step(c['edge'], .1, .85), .66), g.mul(g.attr('wear'), .9), n), .44, .90)
    skin = g.mix(c['small'], (.075, .070, .066), (.135, .118, .102))
    skin = g.mix(g.mul(g.step(g.add(c['cave'], g.mul(c['mid'], .4)), .4, 1.0), .8), skin, (.075, .040, .022))
    base = g.mix(worn, skin, metal)
    pits = g.add(g.mul(c['small'], .28), g.mul(c['fine'], .10), g.mul(c['mid'], .3))
    return base, g.lerp(worn, g.add(.56, g.mul(c['fine'], .16)), mr), g.lerp(worn, .75, 1.0), g.bump(g.lerp(worn, pits, g.mul(mh, .7)), 1.0), None


def brass(g, clean=(.52, .375, .185), old=(.185, .118, .055), polish=.0):
    c = common(g)
    line = g.noise(g.attr('grain'), 5.5, 3, .7, 5, '1D')
    n = g.add(g.mul(g.math('SUBTRACT', c['mid'], .5), .9), g.mul(g.math('SUBTRACT', c['small'], .5), .4))
    bright = g.step(g.add(g.mul(g.step(c['edge'], .08, .6), .55), g.mul(g.attr('wear'), .85), n, polish), .10, .62)
    s = scratches(g, c['p'], 8, .70)
    base = g.mix(bright, g.mix(c['big'], old, tuple(k * 1.35 for k in old)), clean)
    base = g.mix(g.mul(g.step(c['cave'], .22, .8), .85), base, (.055, .036, .018))
    r = g.add(g.lerp(bright, .54, .37), g.mul(g.math('SUBTRACT', line, .5), .22), g.mul(s, .16), g.mul(g.math('SUBTRACT', c['mid'], .5), .14))
    return base, r, 1.0, g.bump(g.add(g.mul(line, .03), g.mul(s, -.045), g.mul(c['small'], .03)), 1.0), None


def rubber(g):
    c = common(g)
    dust = g.mul(g.step(g.add(c['mid'], g.mul(c['edge'], .5)), .5, .95), .5)
    base = g.mix(dust, (.017, .017, .018), (.060, .056, .050))
    r = g.add(g.lerp(g.attr('wear'), .74, .50), g.mul(g.math('SUBTRACT', c['mid'], .5), .22))
    return base, r, 0.0, g.bump(g.add(g.mul(c['fine'], .05), g.mul(c['small'], .05)), 1.0), None


def ceramic(g, colour=(.62, .57, .46)):
    c = common(g)
    base = g.mix(g.mul(g.step(c['cave'], .2, .9), .7), g.mix(g.mul(c['big'], .5), colour, tuple(k * .8 for k in colour)), (.10, .075, .05))
    base = g.mix(g.step(g.attr('heat'), .3, .9), base, (.16, .10, .06))
    return base, g.add(.13, g.mul(c['mid'], .14)), 0.0, g.bump(g.mul(g.noise(c['p'], .15, 2, .5, 41), .2), 1.0), None


def flat(g, colour, rough, metal=0.0, emit=None):
    return colour, rough, metal, None, emit


def table(enamel_name):
    e = ENAMEL[enamel_name]
    return {
        'enamel': lambda g: enamel(g, e),
        'ivory': lambda g: enamel(g, ENAMEL['ivory'], .9),
        'steel': lambda g: steel(g),
        'bright': lambda g: steel(g, (.58, .57, .55), .17, .6),
        'dark': lambda g: dark(g, .026, .38),
        'graphite': lambda g: graphite(g),
        'iron': lambda g: cast_iron(g),
        'brass': lambda g: brass(g),
        'copper': lambda g: brass(g, (.62, .30, .19), (.16, .070, .042), -.05),
        'rubber': lambda g: rubber(g),
        'ceramic': lambda g: ceramic(g, (.26, .235, .19)),
        'porcelain': lambda g: ceramic(g, (.052, .020, .012)),
        'tungsten': lambda g: steel(g, (.30, .29, .28), .34, .6),
        'filament': lambda g: flat(g, (.25, .16, .40), .5, 0.0, ((.50, .28, 1.0), 2.6)),
        'face': lambda g: flat(g, (.42, .40, .34), .45),
        'ink': lambda g: flat(g, (.018, .018, .02), .5),
        'needle': lambda g: flat(g, (.52, .035, .02), .4),
        'warn': lambda g: flat(g, (.45, .07, .03), .4),
        'hot': lambda g: flat(g, (.25, .06, .02), .6, 0.0, ((1.0, .22, .025), 2.0)),
        'arc': lambda g: flat(g, (.75, .66, 1.0), .5, 0.0, ((.52, .32, 1.0), 4.0)),
        'level': lambda g: flat(g, (.35, .9, .7), .5, 0.0, ((.25, 1.0, .70), 2.0)),
        'pale': lambda g: flat(g, (.8, .86, .9), .5, 0.0, ((.78, .92, 1.0), 2.0)),
        'fuse': lambda g: flat(g, (.9, .85, .75), .5, 0.0, ((1.0, .90, .74), 2.2)),
    }


def glass_material(colour, name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = .03
    b.inputs['IOR'].default_value = 1.35
    b.inputs['Transmission Weight'].default_value = 1
    return m


GLASS = {'glass': (.93, .97, .95), 'aqua': (.55, .88, .80), 'lens': (.97, .98, 1.0)}


def materials(enamel_name, unit):
    """name -> material, made on first use. handles[name] keeps the sockets that baking needs."""
    recipes, made = table(enamel_name), {}

    def get(name):
        if name in made:
            return made[name]
        if name in GLASS:
            made[name] = glass_material(GLASS[name], name)
            return made[name]
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        t = m.node_tree
        g = G(t, unit)
        shader = t.nodes['Principled BSDF']
        base, rough, metal, normal, emit = recipes[name](g)
        rough = g.math('ADD', rough, 0.0, clamp=True) if hasattr(rough, 'links') else rough
        g.wire(base, shader.inputs['Base Color'])
        g.wire(rough, shader.inputs['Roughness'])
        g.wire(metal, shader.inputs['Metallic'])
        if normal is not None:
            g.wire(normal, shader.inputs['Normal'])
        if emit:
            shader.inputs['Emission Color'].default_value = (*emit[0], 1)
            shader.inputs['Emission Strength'].default_value = emit[1]
        handles[m.name] = dict(material=m, base=base, rough=rough, metal=metal, emit=emit, shader=shader)
        made[name] = m
        return m
    return get
