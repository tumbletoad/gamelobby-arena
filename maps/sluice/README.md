# Sluice

**Two chambers share one body of water. Open the pumps for your side and drown the other one, and every metre of water you send over gives them a new way back.**

A tidal lock on a cold coast. Each team has a chamber at its end. The pump hall stands between them. The map is the same for both teams after half a turn, about 93 x 50 m with floors at -4.1, 0 and 4.5 m. [plan.ts](plan.ts) holds the heights, [layout.ts](layout.ts) the shape with a name for every part, [sim.ts](sim.ts) the rules.

## A match

- Three pumps start closed. A Ram opens a closed wheel for the own team and closes one of the enemy.
- When both teams strike a closed wheel within a quarter of a second it jerks and stays closed. Both have spent their Ram and both are told.
- Each open pump moves the same amount of water, for both sides and at every level. Two against one is a slow win, three against none floods a chamber in 80 s.
- The pumps speed up at 60, 120, 180 and 240 s of a flood, for both sides alike.
- The last fifth of the way to the red line takes twice as long, so whoever is losing has time for a last try. The way back never slows down.
- With two runners the water runs one and a half times as fast.
- Rising water lifts the stair of the losing side to the balcony. A sign shows it from about half way on.
- The chamber that reaches the red line loses the flood. The horn sounds, the gates open, the Storm Gate falls, the water runs back and everybody starts again after 6 s. Two floods win the match.
- At the time limit more floods win, then the drier side. Equal in both means overtime: the next change decides, and after 90 s it is a draw.
- A word that got lost on the way is sent again. Nobody reads it if the water has turned or come further since, if the pump has changed hands, or once the chamber is flooded. Only the horn is always read.

## Deathmatch and team deathmatch

Only kills count, and the lock is out of work. The water stands equal in both chambers, the three pumps stay shut, both pistons wait below the bridge and no gate falls. The stair floats where a jump and a kick off its edge reach the balcony, the culvert is waist deep.

- Everybody returns at one of 16 places, eight on each side after half a turn: on the sea quay and in the duct, on two floors of the lock house side, before the hall and in both of its aisles. All of them are dry. No two of them see each other, and each looks along a way out. Teams still begin before their own lock house.
- The wheels are painted in the dark green of the hall, for a Ram does nothing to them. Lamps, collars and the red line show nobody's score. The gears in the round windows turn slowly, the pumps hum, the culverts drip and the sea goes on.

## What the water does

| Own chamber | Opens | Closes |
|---|---|---|
| Low | The culvert is a dry, covered run between the chamber floor and the middle of the hall | The floating stair ends far below the balcony. The way up is inside the hall or through the lock house |
| Equal | The culvert is waist deep and slow, unless you slide in. From the stair a jump and a kick off the edge reach the balcony | |
| High | The floating stair carries a runner from the quay onto the balcony with one jump. About 3.4 s from a place of return instead of 4.4 | The culvert is under water. Swimming it is slow and out of sight |

The losing side gets the fast high route. That is the comeback, together with a fresh start after each flood. No rule helps anybody.

## Places

| Call | What it is |
|---|---|
| Middle pump | The middle of the hall, between two pistons that lift you to the bridge while the pump runs |
| North, south pump | On the galleries, 4.5 m up. Each stands 2.5 m nearer to the team whose machine gallery ends there. The wheel turns on a thin spindle below the wide pipe, so whoever turns it sees who stands opposite |
| Bridge | Over the middle pump, bare, with the Piledriver |
| Catwalk, balcony | The high front of each side, inside and outside the hall |
| Sight glass | A column as tall as the hall. It shows the water of the chamber behind it |
| Slot, culvert, chamber | The low way. The plate lies on the chamber floor |
| Apron, back quay | The dry edge around the chamber |
| Breakwater, sea quay, sea stair | Outside, in the wind, past the beacon and up the outer wall to the Plumbline and the far pump |
| Duct, machine gallery | Two long rooms on the other side, one over the other, joined by a hatch |
| Lock house | The base. A flood begins in a wedge of eight on the quay before it, with the chamber, the stair and the hall in view. Whoever returns does so at one of eight places on two floors and the quay, each on the axis of a way out and out of sight of the other half |

## Tricks

- Drop from the bridge and use the Ram on the low wheel in the fall.
- Ride a piston and jump from it onto the bridge. The low wheel answers from the piston in the lower part of its stroke.
- Slide down the slot. The slide goes through waist deep water almost as fast as a run on dry ground.
- Tether the crane beam and swing from the bridge pier to the far catwalk in 1.6 s. With the Ram one gets from the bridge onto the back of the beam, a narrow way across the hall that half the map looks at.
- A Ram into the chamber floor throws a runner up to the apron.
- A kick off the balcony edge gets a runner up from the floating stair even at equal water.

## Measured

Bots played 100 whole matches with six runners, half of them with swapped seats:

| | |
|---|---|
| Match, median (10% to 90%) | 552 s (362 to 703) |
| Flood, median | 205 s |
| Behind at one half, still won | 42% |
| Matches won per side | 48% and 52% |
| Kills per minute | 11.2 |
| Killed within 3 s of a start | nobody |

The side behind has fewer floods, or the wetter chamber when those are equal.

A flood begins closer to the pumps than a return does. Bots turn the first one after 5.0 s, and it decides nothing: over 200 matches its side won 49% of the floods.

Seconds from the places where a team returns, fastest and mean, by its own water:

| To | Low | Equal | High |
|---|---|---|---|
| Middle pump | 4.9, 5.2 | 4.8, 5.1 | 4.9, 5.3 |
| Near side pump | 4.9, 5.5 | 5.0, 5.4 | 5.2, 5.5 |
| Far side pump | 5.0, 6.2 | 5.1, 6.3 | 5.2, 6.2 |
| Balcony | 4.1, 5.3 | 4.0, 5.4 | 3.1, 3.6 |
| Slot | 3.9, 4.2 | 4.1, 4.3 | 4.5, 5.0 |
| Sea stair, with the Plumbline | 3.6, 4.8 | 3.7, 4.9 | 3.7, 4.8 |
| Base of the enemy, fastest | 8.7 | 9.1 | 8.6 |

Of all pairs of places that see each other 87% are less than 30 m apart. The main long lines are 62 to 65 m, through a portal or the balcony and over the water. A few narrow ones from portal to portal and through a sea door reach 81 to 86 m.

## Art

Every model, texture coordinate and light of this map comes from the scripts in [art](art). Nothing was downloaded, scanned or generated by a service. Surfaces and parts come from this repository, `assets/surfaces` and `assets/kit`, whose recipes are in `tools/forge`.

| File | Makes |
|---|---|
| `art/works.py` | The level as clean walls, paving, paint and age. It reads `generated/level.json`, so the picture follows the collision |
| `art/hall.py` | The pump hall: shell, glass roof, arcades, galleries, the gears in the round windows |
| `art/machine.py` | Pumps, pistons, the beam and the two sight glasses |
| `art/lock.py` | Portals, chambers, the floating stair, quays, breakwater and the conduits out at sea |
| `art/rooms.py` | The rooms behind the walls, the beacon's hut and the storm gate over each side |
| `art/sluice.py` | Runs all of them, bakes the light and writes what ships |
| `art/place.json` | Sun, sky, haze and the places the pictures are taken from |
| `scenery.ts` | Puts it together in the game and moves the machine |
| `wheels.ts` | The paint of the wheels, which says what the next Ram does |
| `storm.ts`, `gate.ts` | The Storm Gate that falls after a flood, and the sea it throws up. `gate.ts` has the moments, for the picture, the sound and the test |
| `panel.ts`, `ways.ts` | Tanks and pipes at the top of the screen, the signs, and the way up for whoever does not know it yet |
| `coast.ts` | The other side of the bay: three ranges in the haze and a house on a rock, computed at the start |
| `water.ts`, `ripples.ts` | The water, from above and below, and the waves on it. All of its pictures are computed at the start |

```sh
node tools/forge/blender.mjs --light --minutes 10 maps/sluice/art/sluice.py --look hall,chamber   # pictures, in .audit/sluice/look
node tools/forge/blender.mjs --minutes 45 maps/sluice/art/sluice.py --bake --final                # what ships, in assets
```

Yellow is what a Ram works. A shut wheel is all yellow. One that the others hold has blocks of their colour on its rim, and one Ram strikes them off. The own one wears the own colour and dark arms, without any yellow. The hub of the low wheel carries rays in the colour of its holder, swept back against the turn, and none while it is shut. Where only kills count no wheel has any yellow. Red-orange with a sun, teeth or zigzags belongs to Ember, blue with waves to Tide. Brass and red iron move.

Every space has one thing people call it by. It stands in view of whoever comes in:

| Space | Landmark |
|---|---|
| Pump hall | The Beam: 28 m of red iron over two pistons, with the yellow wheel of the middle pump below it |
| Chamber | The Red Stair, which floats and rises with the water |
| Culvert | The Gate, a striped sluice blade in the roof of the tunnel |
| Sea quay | The Light, a beacon in the colour of its side |
| Sea stair | The Pipeline, which marches out to sea |
| Machine gallery | The Dynamo, a ring of copper taller than a runner |
| Pipe duct | The Main, a pipe one can walk along |
| Base | The Tide Clock, a dial two floors high. Its hand shows the water of the own chamber |
| Over each side, from everywhere | The Storm Gate, a red iron leaf drawn up between two towers, with the sign of the side |

Each wall around a lock looks different, so one look tells where one stands: glazed tiles below the hall, warm stone below the base, one long pour with water runs below the gallery, dark boards along the breakwater. The rooms are limewashed, which keeps them brighter than the runners in them.

When a flood is won, the lamps go out and the gears in the round windows race. Then the Storm Gate over the drowned side lets go, falls into the sea and trembles once, together with the iron weights in the gable of that side. From the middle of the bridge light in the colour of the winner runs to both ends of the hall within half a second. It takes the collars of both sight glasses on its way and falls down their columns, past the eyes of everybody. The gate is drawn up while everybody waits for the next flood. After the last one it stays down. It hangs 49 m beyond the last place a runner can reach.

As long as a runner has not stood at a high pump in this match, a hollow sign hangs over the nearest way up to it. In the sea the sign hangs over the ramp out of it, for everybody.

The sky one sees is clear. The bake uses a whiter and brighter one (`bake` in `place.json`), so shade stays neutral and runners of both colours stand out in it.
