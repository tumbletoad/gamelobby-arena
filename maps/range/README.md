# Range

**A yard where the makers of the tools tried them out. Every tool lies at your feet and comes back at once, and the targets never fight back.**

One player is enough, and up to three friends can join. Nothing is counted and no clock ends it. The inside of the yard is 28 x 50 m, with walls of 7 m and one floor at 4 m. [plan.ts](plan.ts) holds the measures, [layout.ts](layout.ts) the shape, [sim.ts](sim.ts) the rules and [targets.ts](targets.ts) what a target does.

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
- A dark rail on the floor shows where each one will walk.

Ram the yellow wheel to make all of them walk, or stand still. The shaft over the yard turns and can be heard as long as they walk. The setting "Targets" in the lobby decides how they begin.

## The places

- **Line.** The numbers 5, 10, 20 and 40 on the posts are metres from the white line behind which the tools lie. Every tool and pickup is back after half a second.
- **Samples.** Along the west wall lie a floor and a wall of each material: concrete, stone, tile, iron, grating, wood, sand, rubber and glass. Hear your steps and look at the marks of shots.
- **Crates.** 0.5, 1.1, 1.5, 1.8 and 2.2 m high, from south to north. You jump onto the second, pull yourself onto the third, and need a wall or the Ram for the last.
- **Slope and stair.** The slope is 18 m long and 4 m high, for slides. The stair beside it is as high on 10 m.
- **Duct.** The passage through the slope is 1.25 m high. Slide or duck.
- **Room.** Under the deck, with one door. Sound is closer there.
