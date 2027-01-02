"""The walls of the yard: brick over a band of limewash, before which a suit of any colour stands out, and the front of the works along the east side."""
from works import *

BAND = 2.6                                                              # the lime ends here, over every head
TOP = WALL - 0.4


def build():
    shell()
    windows()
    age()


def shell():
    def mat(s, n, at):
        if n.z > 0.5:
            return 'concrete_precast'
        return 'limewash' if at.z < BAND else 'firebrick'

    def see(at, n):
        if abs(n.z) > 0.5:
            return 0, 0.15, 0
        foot = 0.85 * max(0, 1 - at.z / 0.5)
        return 0, max(foot, 0.35 * max(0, 1 - (TOP - at.z) / 0.8), 0.25 * max(0, 1 - abs(at.z - BAND) / 0.4) if at.z > BAND else 0), 0
    place.skin('walls', place.faces('wall', keep=lambda s, n, at: n.z > -0.5), mat, cuts=(0.25, 0.5, BAND, 3.2, 5.8), see=see)
    place.skin('coping', place.faces('coping'), STONE, see=lambda at, n: (0, 0.5 if n.z < -0.5 else 0.2, 0))
    place.skin('piers', place.faces('pier'), STONE, cuts=(0.5, 5.8), see=grime(0, TOP, 0.7, 0.45))
    # A course of headers where the lime ends. It lies so flat that nobody hangs on it.
    p = Part('course')
    for a, b, n in (((WEST, 9.9), (WEST, NORTH), X), ((WEST, SOUTH), (WEST, -16.1), X), ((EAST, SOUTH), (EAST, 15.5), -X), ((WEST, SOUTH), (EAST, SOUTH), Y), ((WEST, NORTH), (4, NORTH), -Y)):
        a, b = Vector((*a, BAND + 0.06)), Vector((*b, BAND + 0.06))
        m = facing((a + b) / 2, n)
        p.box(((b - a).length, 0.12, 0.05), (0, 0, 0), STONE, 0.008, m, skip='-z -x +x')
    p.object()


def windows():
    """The works look into the yard. What is made behind this wall is tried in front of it."""
    glass = Part('window_dark')
    stone = Part('window_stone')
    for y in (-21, -17, -13, -9, -5, -1, 3, 7):
        kit.place('window_2x3', (EAST - 0.02, y, 3.3), 90)
        m = facing((EAST, y, 4.8), -X)
        glass.box((1.96, 2.96, 0.01), (0, 0, 0.0), 'behind_glass', 0, m, skip='-z')
        stone.box((2.5, 0.28, 0.05), (0, 1.66, 0.0), STONE, 0.008, m, skip='-z')
        stone.box((2.4, 0.16, 0.06), (0, -1.58, 0.0), STONE, 0.01, m, skip='-z')
        for s in (-1, 1):
            stone.box((0.16, 3.0, 0.04), (s * 1.08, 0.02, 0.0), STONE, 0.008, m, skip='-z')
    glass.object()
    stone.object()


def age():
    for x, y, n in ((WEST, 19, X), (WEST, 12.2, X), (WEST, -12, X), (-11.5, NORTH, -Y), (-1.4, NORTH, -Y), (2.6, NORTH, -Y), (EAST, -19, -X), (EAST, -3, -X), (EAST, 5, -X), (-8, SOUTH, Y), (4, SOUTH, Y)):
        leak(Vector((x, y, TOP - 0.02)), n, rng.uniform(0.9, 1.4), rng)
    for y in (-17, -9, 3):
        rust(Vector((EAST, y + 0.9, 3.2)), -X, 0.8, rng)
