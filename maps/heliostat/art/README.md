# Heliostat's art

Blender builds the whole place from these recipes around the collision in `generated/level.json`. A change of a wall in `layout.ts` changes the picture with it.

```sh
node tools/forge/blender.mjs --minutes 45 maps/heliostat/art/heliostat.py --look [names]     # pictures from Cycles
node tools/forge/blender.mjs --minutes 45 maps/heliostat/art/heliostat.py --bake --out <folder>          # quick light
node tools/forge/blender.mjs --minutes 45 maps/heliostat/art/heliostat.py --bake --final --out <folder>  # what ships, about 6 minutes
node tools/forge/dark.ts heliostat <folder>                                                  # black places that a runner can see
node tools/forge/cover.ts heliostat <folder>                                                 # what stops shots and does not look like it
```

Without `--out` the bake writes straight into `maps/heliostat/assets`. `light.json` is the last file it writes. Bake into a folder of its own, run `dark.ts` and `cover.ts` on it, look at it, and copy it over then.

| Recipe | Makes |
|---|---|
| `works.py` | what all share: axes, circles, plain colours |
| `yard.py`, `rest.py` | the floor of the plateau, all other floors and plain walls |
| `dish.py`, `kiln.py`, `bellows.py`, `lip.py`, `tower.py`, `south.py` | the stations and the tower |
| `gear.py` | the cableway, the rails, the shafts, the quadrants on the walls and the arm on the tower |
| `great.py`, `far.py`, `moving.py` | the great mirror, the land around, everything that moves |
| `place.json` | sun, sky, air, colours of the surfaces, cameras |

Colours, brightness and dirt in `place.json` also count while the game runs. They can be tuned without a bake.

## Rules of the picture

- Only what a Ram can work is yellow. The light is the only white thing.
- Walls behind a fight are pale up to about 2.2 m, so that a suit of any colour stands out. In direct sun they stay darker than the circle of light.
- Picture and collision agree within 3 cm where a foot or a shot can meet them.

## Weight

By the count recorded on 30 December 2026 the package weighed 43.7 MB: surfaces 27.5, models and light 15.1, sound 1.0, code 0.1. The largest files on 1 January 2027, in MB:

| File | | File | |
|---|---|---|---|
| `world.glb` | 8.2 | `concrete_cast_base` | 1.9 |
| `south.ktx2` | 3.7 | `rock_strata_normal` | 1.2 |
| `props.glb` | 2.6 | `firebrick_normal` | 1.0 |
| `concrete_board_normal` | 2.6 | `heliostat.ogg` | 0.9 |
| `light_0.ktx2` | 2.3 | `limestone_block_normal` | 0.9 |

If it must weigh less, begin with the boards of the Lip. Only that slab uses them, and with their weathered colour they take about 3.5 MB. The picture of the south in the great mirror comes next.
