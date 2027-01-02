# Range

**The yard of the works that made the tools. Every tool lies at your feet and comes back at once, and the targets never fight back.**

Behind the east wall stands the hall where the tools were built, and behind the north wall the drop hammer on which they broke whatever had to hold. One player is enough, and up to three friends can join. Nothing is counted and no clock ends it. The inside of the yard is 28 x 50 m, with walls of 7 m and one floor at 4 m. [plan.ts](plan.ts) holds the measures, [layout.ts](layout.ts) the shape, [sim.ts](sim.ts) the rules and [targets.ts](targets.ts) what a target does.

## The targets

Targets are runners. They have the same body, head, shield, health and weight as you, so what works here works in a match. They take every place that players leave free, seven for one player and four for four.

| Target | Stands | Walks |
|---|---|---|
| 5 m | Faces you | Steps from side to side at 3.6 m/s and keeps facing you |
| 10 m | Shows its back | Goes away and comes back, at 3.6 m/s |
| 20 m | Shows its side | Strafes at full speed |
| Slope | Half way up | Goes up and down |
| 40 m | Faces you | Steps from side to side at 5 m/s |
| 15 m | Ducks | Goes away and comes back while it ducks |
| Deck | On the edge, 4 m up | Goes back from the edge and returns |

- One whom you take down stands at its post again after 0.8 s. The first shot at it counts.
- One whom you push away walks back. If it has not found its way after 6 s, a fresh one takes its place.
- Once its shield is full again its health is too, so every test starts from the same place.
- Rails on the floor show where each one will walk.

Ram the yellow wheel to make all of them walk, or stand still. As long as they walk, the shaft over the yard turns and can be heard, and so does the great gear on the hammer. The setting "Targets" in the lobby decides how they begin.

## The places

- **Line.** The numbers 5, 10, 20 and 40 on the posts are metres from the broad white line behind which the tools lie. Every tool and pickup is back after half a second.
- **Samples.** Along the west wall lie a floor and a wall of each material: concrete, stone, tile, iron, grating, wood, sand, rubber and glass. The plate above each one shows what it is. Hear your steps and look at the marks of shots.
- **Crates.** 0.5, 1.1, 1.5, 1.8, 2 and 2.5 m high, from south to north. A plain jump reaches the first five. The last one takes a jump with the feet drawn up.
- **Stones.** Three of them lie behind the start, 1 m high. A jump from a run crosses the first gap, 6.8 m wide. The second is 8.8 m wide and takes a slide before the jump.
- **Stair and slope.** Both lead up to the deck, 4 m high. The stair is 10 m long and makes a slide faster, the slope is 18 m long and keeps it going. The stair is solid, and the slope leaves only the duct open.
- **Duct.** The passage through the slope is 1.25 m high. Slide or duck.
- **Perch.** The ledge on the west wall is 3 m high, too high for a jump. Its plate shows how to get there: run along the wall, jump, and press jump again beside the wall. The Ram gets there too.
- **Room.** Under the deck, with two doors. Sound is closer there.

The stones, the crates and the perch are measured for the jump of 1.9 m in `src/sim/tuning.ts`. Change them with it.

## The picture

Blender builds the yard from the recipes in `art/` around the collision in `generated/level.json`.

```sh
node tools/forge/blender.mjs --minutes 45 maps/range/art/range.py --look [names]               # pictures from Cycles
node tools/forge/blender.mjs --minutes 45 maps/range/art/range.py --bake --final --out <folder>  # what ships, 2 to 3 minutes
node tools/forge/dark.ts range <folder>                                                        # black places that a runner can see
node tools/forge/cover.ts range <folder>                                                       # what stops shots and does not look like it
```

`walls.py` makes the walls and windows, `lane.py` the floor, samples, marks, shaft and wheel, `course.py` everything to climb, and `beyond.py` what stands behind the walls. Up to 2.6 m the walls are limewashed, so that a suit of any colour stands out before them. Only the wheel is yellow.
