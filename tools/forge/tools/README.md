# Tools and pickups

Scripts make everything in `assets/tools`. Nothing is downloaded or painted by hand. Shapes, materials and movement are original.

| File | What it does |
| --- | --- |
| `kit.py` | Shapes: castings from distance fields, lathes, prisms and sweeps. Every part has a dense and a light mesh. |
| `paint.py` | Materials for Cycles: graphite, blackened steel, works paint, rubber, brass, glass. Wear, heat, oil and stripes follow attributes of the shape. |
| `family.py` | The rule of the family and the parts that all tools share: handle, trigger, back plate with sunk gauge, front grip. |
| `riveter.py` `breaker.py` `arc.py` `piledriver.py` `plumbline.py` | One design each. `HOLD` is its place before the eye. |
| `pickups.py` | The charge, health, breast plate, charge pack and floor marker. |
| `look.py` | Pictures of the dense models in Cycles. |
| `make.py` | Unwraps, bakes and exports one model with its movable nodes. |
| `clips.mjs` | Movement of the working parts, as functions of time. |
| `assemble.mjs` | Compresses textures, adds clips and world models, writes `grips.json`. |
| `show.mjs` `show.ts` | Pictures of the real first-person module in the real engine. |
| `strips.mjs` | Film strips of every movement of the hands, played by the real rules on a real map. |

## Making them again

Each Blender job takes three to five minutes on a fast graphics card and waits for its turn.

```sh
node tools/forge/blender.mjs --minutes 12 tools/forge/tools/make.py riveter .audit/tools/out
node tools/heavy.mjs --light 8 -- node tools/forge/tools/assemble.mjs .audit/tools/out assets/tools riveter
node tools/forge/tools/show.mjs shots.json .audit/tools/engine
```

`make.py riveter <folder> 1` leaves out the bake and gives a plain grey model in half a minute, to try a shape in the game. `show.mjs --scene place` and `--scene yard` draw the tools in a baked place. `STAGE_ASSETS` names the folder above it, see [the forge](../README.md). A shot can also show things on the floor (`things`), others with a tool in their hands (`runners`) or one tool alone (`portrait`). `portraits.json` holds the pictures of all five tools:

```sh
STAGE_ASSETS=.audit/forge/stage node tools/forge/tools/show.mjs tools/forge/tools/portraits.json .audit/tools/beauty --size 1920x1080 --scene yard
```

After a change in `clips.mjs` or in a hold only the second step is needed, as long as the shape stays the same.

The normal maps are the largest part of each file. They keep x in the three colours and y in alpha, so the small ETC1S format holds both directions apart and one map takes 1.1 MB, not 2.5. `twoWays` in `src/client/firstperson/models.ts` reads them and finds z again. Files and code belong together: a map that is stored the usual way looks wrong there.

## Movement

`src/client/firstperson/motion.ts` moves the hands and `tuning.ts` holds every number. A shot throws the tool back within 20 ms. Climb and roll swing out slowly after it, slower for a heavy tool. During a burst the tool stays pushed back a little and comes home when the burst ends. No movement ever delays a shot or turns the aim.

- **Beats** let the hands feel a part that arrives inside the tool, such as the sled of the Breaker or a tooth of the Piledriver's rack. They stand beside the shot in `tuning.ts` at the same times as in `clips.mjs`. Change both together.
- **Ready** is told by one part of each heavy tool, which catches in the step in which the next shot can leave. The jaws of the Breaker bite, the weight of the Piledriver locks, and the bubble in the level of the Plumbline comes to the middle and lights up. The sound of the pawl falls on the same moment, and the crosshair turns from a hairline into its whole shape. `lock` in `tuning.ts` names the second of the clip at which the part catches, and the clip runs at the rate that brings it to the wait of the rules. A new tool comes to rest and catches when the change is over. One that was put away in the middle of its work comes back at work.
- Hands and rules may lie 30 ms apart at most. `tests/firstperson/models.test.ts` measures the files, `tests/sim/ready.test.ts` asks the rules.

Look at a change as a film, 24 pictures over the whole action:

```sh
node tools/forge/tools/strips.mjs .audit/tools/strips --tool riveter --act fire --act land   # the lower right corner
node tools/forge/tools/strips.mjs .audit/tools/strips --act ram --whole                      # the whole picture
```

The acts are draw, fire, pause, second, last, away, ram, throw, run, jump, land, slide and turn.

## The hold

`HOLD` and `src/client/firstperson/tuning.ts` decide what a player sees of the tool and the arms. `tests/firstperson/hold.test.ts` draws them with a small rasteriser and measures the picture in every state of movement: how far they reach, what the arm hides, and that nothing comes near the crosshair. `tests/firstperson/models.test.ts` checks the files themselves, also for pieces that are inside out. A mirror in a matrix makes one, and the bake then turns it black.

## On the floor

`src/client/firstperson/things.ts` shows the things that lie in the arena. A tool is larger there than in the hand, leans back and swings about its side view, seen from whoever looks, so its outline always shows. An even turn would hide it twice per round. Between 6 and 24 m it grows to 1.55 times its size. From afar the body stays dark and a pale stripe runs along its upper edges, so it stands out from concrete, water and shade. The ring under each tool has a colour of its own, which also tints that stripe. White rings carry supplies. The ring is thinner and dimmer than the tool above it. The shape stays the first sign, the colour is the second. While a thing is away only a faint clock runs.

Equal parts are drawn together, see `src/client/firstperson/slots.ts`: the plates of each quarter of the map, all rings, and each part of each kind of supplies. So a map may hold many supplies at almost no cost for the page. The tools stay apart, because there are only one or two of each and each changes its model with its own distance. The plate throws no shadow, because nobody could see one: it rises 26 mm, and from `medium` up the shadows of the sun begin more than 45 mm above a floor. On `low` small things throw none at all.

## Axes and names

Design files use millimetres with X right, Y ahead and Z up. The GLB uses metres with X right, Y up and -Z ahead. The origin of a tool is the palm of the right hand.

A tool file holds the node `hands` with the first-person model, and `lod1` and `lod2` with 6000 and 1500 triangles for the hands of others. Nodes that move: `trigger` and `dial` on every tool, and `hammer`, `wheel`, `hot`, `sled`, `jaw_u`, `jaw_l`, `spring_l`, `spring_r`, `puck`, `prongs`, `plasma`, `beam`, `weight`, `tray`, `slug`, `wire`, `drum`, `ratchet`, `sight`, `bob`, `bubble` where they fit. Empty nodes named `at_...` mark places such as the muzzle.
