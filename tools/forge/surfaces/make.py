"""Runs recipes one after the other and writes the images of their surfaces. Called by build.mjs."""
import gc
import importlib
import os
import sys
import time
import numpy as np
from lib import image

args = sys.argv[sys.argv.index('--') + 1:]
out, recipes = args[0], args[1:]
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def save(name, maps):
    path = os.path.join(out, name)
    if 'base' in maps:
        base = np.clip(maps['base'], 0, 1)
        alpha = maps.get('alpha')
        rgb = image.to_srgb(base)
        image.write(path + '_base.png', rgb if alpha is None else np.dstack([rgb, alpha]))
        light = base.mean(-1)
        print(f'{name}: mean colour', np.round(base.reshape(-1, 3).mean(0), 3), 'from', round(float(np.percentile(light, 1)), 3),
              'to', round(float(np.percentile(light, 99)), 3))
    if 'normal' in maps:
        image.write(path + '_normal.png', maps['normal'], bits=16)
    if 'rough' in maps:
        r = np.clip(maps['rough'], 0.04, 1)
        zero = np.zeros_like(r)
        image.write(path + '_orm.png', np.dstack([maps.get('ao', zero + 1), r, maps.get('metal', zero)]))
    if 'mask' in maps:
        image.write(path + '_mask.png', maps['mask'])
    if 'height' in maps:
        h = maps['height']
        lo, hi = np.percentile(h, [0.05, 99.95])
        image.write(path + '_height.png', np.clip((h - lo) / (hi - lo), 0, 1))
        print(f'{name}: relief {(hi - lo) * 1000:.1f} mm')


for recipe in recipes:
    began = time.time()
    done = importlib.import_module(recipe).make()
    while done:
        save(*done.popitem())
    del done
    gc.collect()
    print(f'{recipe} took {time.time() - began:.0f} s', flush=True)
