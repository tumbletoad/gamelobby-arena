# Sluice

**Two chambers share one body of water. Open the pumps for your side and drown the other one, and every metre of water you send over gives them a new way back.**

A tidal lock on a cold coast. Each team has a chamber at its end. The pump hall stands between them. The map is the same for both teams after half a turn, about 93 x 50 m with floors at -4.1, 0 and 4.5 m. [plan.ts](plan.ts) holds the heights, [layout.ts](layout.ts) the shape with a name for every part, [sim.ts](sim.ts) the rules.

## A match

- Three pumps start closed. A Ram opens a closed wheel for the own team and closes one of the enemy.
- Each open pump moves the same amount of water, for both sides and at every level. Two against one is a slow win, three against none floods a chamber in 80 s.
- The pumps speed up at 60, 120, 180 and 240 s of a flood, for both sides alike.
- The last fifth of the way to the red line takes twice as long, so whoever is losing has time for a last try. The way back never slows down.
- With two runners the water runs one and a half times as fast.
- Rising water lifts the stair of the losing side to the balcony. A sign shows it from about half way on.
- The chamber that reaches the red line loses the flood. The horn sounds, the gates open, the water runs back and everybody starts again after 5 s. Two floods win the match.
- At the time limit more floods win, then the drier side. Equal in both means overtime: the next change decides, and after 90 s it is a draw.

## What the water does

| Own chamber | Opens | Closes |
|---|---|---|
| Low | The culvert is a dry, covered run between the chamber floor and the middle of the hall | The floating stair ends far below the balcony. The way up is inside the hall or through the lock house |
| Equal | The culvert is waist deep and slow, unless you slide in. From the stair a jump and a kick off the edge reach the balcony | |
| High | The floating stair carries a runner from the quay onto the balcony with one jump. 3.1 s from a start instead of 4.0 | The culvert is under water. Swimming it is slow and out of sight |

The losing side gets the fast high route. That is the comeback, together with a fresh start after each flood. No rule helps anybody.

## Places

| Call | What it is |
|---|---|
| Low pump | The middle of the hall, between two pistons that lift you to the bridge while the pump runs |
| North, south pump | On the galleries, 4.5 m up. Each stands 2.5 m nearer to the team whose machine gallery ends there. The wheel turns on a thin spindle below the wide pipe, so whoever turns it sees who stands opposite |
| Bridge | Over the low pump, bare, with the Piledriver |
| Catwalk, balcony | The high front of each side, inside and outside the hall |
| Sight glass | A column as tall as the hall. It shows the water of the chamber behind it |
| Slot, culvert, chamber | The low way. The plate lies on the chamber floor |
| Apron, back quay | The dry edge around the chamber |
| Breakwater, sea quay, sea stair | Outside, in the wind, past the beacon and up the outer wall to the Plumbline and the far pump |
| Duct, machine gallery | Two long rooms on the other side, one over the other, joined by a hatch |
| Lock house | The base. Eight starts on two floors and the quay, each on the axis of a way out and out of sight of the other half |

## Tricks

- Drop from the bridge and use the Ram on the low wheel in the fall.
- Ride a piston and jump from it onto the bridge. The low wheel answers from the piston in the lower part of its stroke.
- Slide down the slot. The slide goes through waist deep water almost as fast as a run on dry ground.
- Tether the crane beam and swing from the bridge pier to the far catwalk in 1.6 s. Nobody can stand on the beam.
- A Ram into the chamber floor throws a runner up to the apron.
- A kick off the balcony edge gets a runner up from the floating stair even at equal water.

## Measured

Bots play whole matches, half of them with swapped seats. 3 v 3 with hard bots, 100 matches per version, the same seeds and the same bots:

| | One long round | One round, speeding up, with help for the side behind | Best of three, short floods | Best of three, now | Best of three, majority counts more |
|---|---|---|---|---|---|
| Match, median (10% to 90%) | 604 s (279 to 604) | 489 s (335 to 604) | 336 s (226 to 508) | **500 s (320 to 683)** | 531 s (362 to 766) |
| Lead changes per minute | 0.10 | 0.26 | 0.33 | **0.25** | 0.17 |
| Last lead change to the end | 390 s | 176 s | 141 s | **207 s** | 232 s |
| Ahead at one third, lost | 24% | 43% | 40% | **40%** | 35% |
| Ahead at one half, lost | 15% | 40% | 29% | **29%** | 27% |
| Results 2:1 | | | 47% | **50%** | 45% |
| Flood, median (10% to 90%) | | | 126 s (83 to 214) | **185 s (132 to 265)** | 210 s (146 to 293) |
| First flood lost, match won | | | 26% | **26%** | 22% |

The side ahead has more floods, or the drier chamber when those are equal. The first two versions had a limit of 10 minutes, the others 15. 4 v 4 with regular bots gives the same picture: 484 s per match, 188 s per flood, 49% of results 2:1, 26% won after a lost first flood. A second run of 400 matches with other seeds, 3 v 3 with hard bots, gives 452 s per match, 183 s per flood, 46% of results 2:1 and 23% won after a lost first flood. Two equal teams in independent floods would come back in 25% of matches, so little or nothing carries over from one flood to the next.

Seconds from the starts of a team, fastest and mean, by its own water:

| To | Low | Equal | High |
|---|---|---|---|
| Low pump | 4.9, 5.2 | 4.8, 5.1 | 4.9, 5.3 |
| Near side pump | 4.9, 5.5 | 5.0, 5.4 | 5.2, 5.5 |
| Far side pump | 5.0, 6.2 | 5.1, 6.3 | 5.2, 6.2 |
| Balcony | 4.1, 5.3 | 4.0, 5.4 | 3.1, 3.6 |
| Slot | 3.9, 4.2 | 4.1, 4.3 | 4.5, 5.0 |
| Sea stair, with the Plumbline | 3.6, 4.8 | 3.7, 4.9 | 3.7, 4.8 |
| Base of the enemy, fastest | 8.7 | 9.1 | 8.6 |

The sides are even. In the run of 400 matches Ember won 209 and Tide 191. Most fights happen at 4 to 19 m, half of them within 10 m. Of all pairs of places that see each other 87% are less than 30 m apart. The main long lines are 62 to 65 m, through a portal or the balcony and over the water. A few narrow ones from portal to portal and through a sea door reach 81 to 86 m.

## Art

Every model, texture coordinate and light of this map comes from the scripts in [art](art). Nothing was downloaded, scanned or generated by a service. Surfaces and parts come from this repository, `assets/surfaces` and `assets/kit`, whose recipes are in `tools/forge`.

| File | Makes |
|---|---|
| `art/works.py` | The level as clean walls, paving, paint and age. It reads `generated/level.json`, so the picture follows the collision |
| `art/hall.py` | The pump hall: shell, glass roof, arcades, galleries, the gears in the round windows |
| `art/machine.py` | Pumps, pistons, the beam and the two sight glasses |
| `art/lock.py` | Portals, chambers, the floating stair, quays, breakwater and coast |
| `art/rooms.py` | The rooms behind the walls, the beacon's hut and the storm gate over each side |
| `art/sluice.py` | Runs all of them, bakes the light and writes what ships |
| `art/place.json` | Sun, sky, haze and the places the pictures are taken from |
| `scenery.ts` | Puts it together in the game and moves the machine |
| `water.ts`, `ripples.ts` | The water, from above and below, and the waves on it. All of its pictures are computed at the start |

```sh
node tools/forge/blender.mjs --light --minutes 10 maps/sluice/art/sluice.py --look hall,chamber   # pictures, in .audit/sluice/look
node tools/forge/blender.mjs --minutes 45 maps/sluice/art/sluice.py --bake --final                # what ships, in assets
```

Yellow is what a Ram works. Red-orange with a sun, teeth or zigzags belongs to Ember, blue with waves to Tide. Brass and red iron move.

Every space has one thing people call it by. It stands in view of whoever comes in:

| Space | Landmark |
|---|---|
| Pump hall | The Beam: 28 m of red iron over two pistons, with the yellow wheel of the low pump below it |
| Chamber | The Red Stair, which floats and rises with the water |
| Culvert | The Gate, a striped sluice blade in the roof of the tunnel |
| Sea quay | The Light, a beacon in the colour of its side |
| Sea stair | The Pipeline, which marches out to sea |
| Machine gallery | The Dynamo, a ring of copper taller than a runner |
| Pipe duct | The Main, a pipe one can walk along |
| Base | The Tide Clock, a dial two floors high. Its hand shows the water of the own chamber |
| Over each side, from everywhere | The Storm Gate, a red iron leaf drawn up between two towers, with the sign of the side |

Each wall around a lock looks different, so one look tells where one stands: glazed tiles below the hall, limestone below the base, one long pour with water runs below the gallery, dark boards along the breakwater. The rooms are limewashed, which keeps them brighter than the runners in them.

When a flood is won, the gears in the round windows race, the iron weights in the gable of the drowned side fall onto their buffers and the lamps flash in the colour of the winner.

The sky one sees is clear. The bake uses a whiter and brighter one (`bake` in `place.json`), so shade stays neutral and runners of both colours stand out in it.
