# Counterweight

**Two decks hang from one great wheel. The living weigh their deck down, so every runner a crew loses lifts the ones who are left.**

A hoist in a deep shaft. Up to eight runners split between two crews, each on its own iron deck with a fixed tower between them. A crew with more than four runners fills a second row nearer the tower. Nobody returns before the next round. The map is the same for both crews after half a turn, 70 x 28 m, with tower floors at -5, 0 and 4.5 m and decks that travel from -6.5 to 6.5 m. [plan.ts](plan.ts) holds the heights, [layout.ts](layout.ts) the shape with a name for every part, [sim.ts](sim.ts) the rules.

## A match

- The last crew standing takes the round. Five rounds take the match. If the last two take each other out, nobody gets the round.
- In a match of four against four, a difference of one runner moves both decks 3.25 m. A difference of two moves them 6.5 m. In smaller matches the runners weigh more, so the last one of two counts as much as the last two of four.
- A deck starts 0.4 s after the loss and needs 1.9 s for one step and 2.9 s for two. It stays under 4 m/s.
- Shields run on the height of the deck. They return half a second after the last hit at the top, 4 s when level and 9 s at the bottom. A broken one takes a second longer. That wait goes with the deck while it moves, also for whoever was hit before. All the way up they charge to half as much again.
- A Ram on the yellow wheel turns the winch. The own deck goes up one step, the other one down one step, on top of the weight. It stays that way until the others turn it back, 3 s later at the earliest. No deck goes past its ends.
- The great wheel lets go 22 s after the start, in a duel after 26 s. Every loss brings that 8 s closer, but never closer than the 8 s in which it creaks before. Both decks and both counterweights sink, and after 3 s the water rises. Whoever runs at the creak or even at the drop gets to the head dry.
- Deep water takes a whole runner in exactly 9 s, at every height of the deck, also one who hops at its surface. It takes first what a high deck charged on top of a full shield. Nobody gets a shield back while adrift, and whoever stands again waits for it as after a hit.
- 28 s after the wheel the water reaches the head and stays knee-deep over it. Only the bridge in the middle stays dry, a low hump 0.15 m above the last water, 9 m long and 3.4 m wide. The last stand begins: everybody loses life, 3.5 every half second and a little more each time, wherever they are and whatever they do. A whole runner has 11 s. Only a crew that has the dry part of the bridge for itself loses nothing. While both stand on it, both lose. The phase line counts the seconds until then with "Be on the bridge in 23 s" and says "Get on the bridge" from 5 s before. The sign names the bridge to everybody who is up.
- A round needs somebody on both sides. If a crew has left, the next one waits up to 30 s for its return. Then the match belongs to those who stayed.
- Whoever comes back into the match while a round runs enters on the own deck as it stands. Once the great wheel has let go they wait for the next round, and the panel says so.
- Draws cannot go on for ever. After twice the rounds plus one the match ends with whoever leads.

## What the height does

| Own deck | Opens | Closes |
|---|---|---|
| Up, few left | A step down onto the head, sight over all of its cover, and the fast shield. The winch is 3.6 s away | Everybody knows where you are. A crate on the shelf and one on the back rake let others climb up |
| Level | The landing, the window, the ramps and the gutter, all within 3 s | |
| Down, many left | The sump is a jump away, 3.7 s to its plate | The winch is 4.5 s away. The way up leads past the front of the tower, in sight of the head |

The counterweight of each deck stands in the gate room of its side. It is a second gauge: a column high over the head means the deck is far down, a lid level with the floor means it is all the way up. The number on its ivory field, at the height of the eyes, says how many steps the deck hangs below its highest place.

## Places

| Call | What it is |
|---|---|
| Deck | The start. Chains, two yokes and cargo that hides a runner. The middle stays open, so the first look falls on the yellow wheel |
| Landing, rakes | The front of the tower: a landing before the door, a ramp down to the right and one up to the left |
| Gate room | Behind the door, with the counterweight |
| Winch | The middle of the tower, open to the sky, with a wheel on both faces of the housing |
| Aisle | Along both sides of the middle floor, with the Breaker under a slot in the roof and the stair from the sump |
| Window, hatch | The two ends of an aisle |
| Head | The top of the tower. The Piledriver lies on the bare bridge over the winch, a hump 0.6 m high with a ramp of 22 degrees at both ends, and the last stand is about it |
| Sump | The bottom, between the feet of the tower, with the plate in the middle |
| Shelf, gutter | The walks beside a deck, high on the left with the Plumbline where it meets the head, low on the right with the Arc |
| Back rake | Behind the deck, from the gutter to the shelf, with the only large health of a side on its landing |

## Three openings

| | First thing | Fastest, mean | Answer |
|---|---|---|---|
| Over | Piledriver on the bridge | 3.9 s, 5.5 s | It lies in the open. The Plumbline lies where the shelf meets the head and looks along the whole bridge |
| Through | Breaker in the aisle | 3.5 s, 3.8 s | Drop through the slot, or come up the stair behind it |
| Under | Plate in the sump | 4.4 s, 5.0 s | Charges down the stair of the aisle. The way back up is seen from the landing |

Both crews are as fast, so a race for the middle is a fight.

## Finding the way

- The first look falls on the yellow wheel, and its sign hangs over it as long as one stands on its floor or higher.
- A floor below it the sign moves to the foot of the nearest way up and carries an arrow. On a ramp it stays at the upper end, also while somebody hops. The same sign leads to the head once the wheel creaks, and from there to the nearer end of the bridge.
- The sign never hangs behind a wall or a gap for whoever walks straight at it. It waits at the next door or corner first and glides on in 0.15 s. There it also stays for whoever is close, because nothing else marks the corner. [ways.ts](ways.ts) picks the way and the corners. A test walks blindly at the sign without a jump, from all over every floor with a new look only every 0.2 s, and on 32 routes that begin in a wrong direction with one every 0.1, 0.2 or 0.3 s. It gets to the winch and to the bridge each time.
- Green is the way up and nothing else on this map. Every ramp and stair that leads up wears it on both edges, with small lamps, and in bars across like the rungs of a ladder. Plates with a stair and an arrow stand at the corners.
- The rising main of the pump is green as well. It runs along the walls of every room to the next ramp, through a wall where the way goes through one, and climbs beside the ramp to the head. Whoever follows it gets out.
- `--check` counts from where the way up can be seen, without the screen. From every one of 754 places below the head a mark is in view, and in 91 to 97% of all directions, by area.
- From the creak on the line at the top begins with "Climb" for everybody below the head. In the flood it says "Swim to a green ramp" to whoever swims and "Follow the green line up" to everybody else down there. Some 21 s after the wheel the water closes the doors of the winch floor under their lintels. Then the sign leads up through the well, or through the slot over an aisle, and the line says "Swim up through the opening". The clock at the top has the seconds. The line says only the last ones, and only to those who are up, because the water is at the lower floors long before. In the last stand it says "Swim to the bridge" and "Onto the bridge". The sign beside it points to the next step. Whoever has fallen reads what their crew needs, and no order.
- Before a round the sentence below the countdown goes by the own crew. Two and more read about the last team standing, somebody alone reads about the bridge. Whoever the water took reads how to do better, once: the ramps, the tower if they fell off it again after the warning, or the bridge if they were up until the last stand.
- A word that got lost on the way is sent again. Nobody reads it if the round has gone on since: another round, a round that is decided, one more loss. At the end the result stands alone.

## When only kills count

In a deathmatch and a team deathmatch the machine rests. Both decks lie level with the winch floor, the dock stays dry, and everybody's shield returns as on any other map. Nobody can turn the wheel of the winch, so it is grey: yellow belongs to what a Ram works.

`b.free()` in [layout.ts](layout.ts) has the places to which people return, eleven on each half and equal after half a turn: three on a deck behind cargo, one at the far end of the gutter, one in the gate room, one in each aisle, three in the sump and one on the head between the drum and the wall. Each has something tall or a floor between it and the middle of the head. None lies on the shelf, which is as high as the head and hides nobody. They were chosen by hand. In matches of six regular bots, each for themselves, 4% of 1138 returns were hit within 3 s.

## Tricks

- Run at the landing and use the Ram on its floor. The head is 3.8 s from the start instead of 5.4, and the Piledriver 4.6 instead of 6.1.
- From a deck one step down the same Ram saves a second: 5.1 s instead of 6.1.
- Turn the winch right after you took somebody out. Your deck stays level, and theirs does not get the step that their loss had earned.
- Drop from the head through the slot onto whoever takes the Breaker.
- Drop off the end of the shelf along the wall. It is the shortest way from the Plumbline to the sump, and swimmers come up there.
- Lean over the edge of a sinking deck and it sets you down on the floor it passes.

## Measured

Bots play whole matches. These tables come from the time when the wheel let go after 32 s. Rounds are shorter today, see [What the earlier flood costs](#what-the-earlier-flood-costs).

4 v 4 with hard bots, nobody helped in secret. The last column adds up three sets of 200 matches with other seeds:

| | Shields the same at every height | Shields by height, a brake on the wheel | With the winch | Now, with a dry bridge in the flood |
|---|---|---|---|---|
| Rounds | 895 | 3654 | 4578 | **4552** |
| Round, median (10% to 90%) | 45 s (26 to 63) | 47 s (29 to 64) | 49 s (30 to 64) | **47 s (30 to 57)** |
| Rounds of 35 to 80 s | 76% | 82% | 83% | **85%** |
| The first to fall waits, median | 34 s | 37 s | 37 s | **35 s** |
| Won from two behind | 7% | 12.6% | 12.4% | **14.7%** (476 of 3241) |
| Won from one behind | 29% | 33% | 33% | **34%** |

| From | 2 v 4 | 1 v 2 | 1 v 3 | 1 v 4 |
|---|---|---|---|---|
| Won | 19% | 19% | 8% | 2% |

The shields by height brought the comebacks. The winch does not add to them. It gives both sides something worth fighting for, see below.

Two equal runners who meet the others one at a time would win 19% from 2 v 4, 25% from 1 v 2 and 13% from 1 v 3. A lone runner still meets two at once too often.

Other crews and other hands, 200 matches each:

| | 4 v 4 hard | 3 v 3 hard | 2 v 2 hard | 4 v 4 regular |
|---|---|---|---|---|
| Rounds | 4552 | 1514 | 1515 | 1520 |
| Round, median | 47 s | 46 s | 45 s | 52 s |
| Rounds of 35 to 80 s | 85% | 81% | 78% | 97% |
| The first to fall waits, median | 35 s | 30 s | 20 s | 36 s |
| Won from two behind | 14.7% | 7% | - | 13% |
| Won from one behind | 34% | 31% | 22% | 34% |
| Died without an enemy | 9% | 11% | 15% | 18% |

Bots do not see the water. Up to one death in five has no enemy behind it, mostly bots that hunt somebody or run for an item down there, and some comebacks are owed to that. In a trial where they climb as soon as the wheel lets go, 3% died without an enemy, 12% were won from two behind and the round lasted 42 s.

In a crew of three, two behind is always one against three. Heavier runners change nothing there, because the deck is at the top already, and neither does more shield at the top.

A match lasts 7 minutes. The sides are even: over all versions of the flood Ember won 6759 rounds and Tide 6860. The longest round took 65 s. The longest calm of a round is 9 s in the median and 16 s in one of ten.

Kills by tool: Breaker 27%, Riveter 18%, Arc 14%, Plumbline 13%, Piledriver 11%, the water 12%. Half of all fights happen within 11 m, one in ten beyond 24 m. Deaths: winch floor 37%, head 28%, front ramps 16%, sump 9%, decks 6%, shelves, gutters and back rakes 4%. Somebody comes by the back rakes in 54% of rounds and takes a large health there in 47%.

## What the winch is worth

The first wheel was a brake that held both decks for 8 s. To see what a wheel does and not who gets there first, half of all turns did nothing, by chance:

| | Turns | Crew that turned it won | After a turn that did nothing |
|---|---|---|---|
| Brake, holds both decks | 351 | 65% | 63% |
| Brake, holds only the own deck | 774 | 65% | 63% |
| Lifts the own deck one step for 12 s | 2470 | 57% | 47% |
| **Lifts the own deck one step until the others turn it back** | 2295 | **56%** | **44%** |

The last one does the most, helps those who are behind (35% against 21%) as much as those who are ahead, and has no clock that somebody has to learn. The winch was turned about three times in a round then.

With the earlier flood of today the winch opens the round, and the fight decides it. In 800 matches with crews of two and four, half of the rounds had a wheel that turned and moved nothing:

| | With the winch | With a wheel that moves nothing |
|---|---|---|
| Crew that turned it first won | 49% | 49% |
| Crew that turned it last won | **59%** | 49% |
| Crew that took somebody out first won | 77% | 75% |
| A crew that is one down but turned it last won | 30% | 25% |

It is turned twice in a round, and in 98.6% before the first loss, because a loss starts the climb. A round takes 35 s in the median, and the water ends 15% of them.

## What the last stand is worth

Before, somebody who held Space at the surface breathed for ever, and two who hid shared nothing or won by luck. Two runners, one on each side, put on the head or on anything above it when the wheel lets go:

| One | The other | Who takes the round |
|---|---|---|
| Hides | Hides | Nobody. Both fall in the same step, 57 s into a duel |
| Holds Space | Holds Space | Nobody, in the same step |
| Hides | Holds Space | Nobody, in the same step |
| Hides, after a hit of 20 | Hides or holds Space | The one without the hit |
| Stands on the bridge with 40 life left | Hides or holds Space, whole | **The one on the bridge** |
| Stands on the bridge | Stands on the bridge | Nobody, until one of them shoots |

What a high deck charged on top of a full shield is gone when it begins. The last stand holds on the drum of the great wheel, on a counterweight, on every step and crate, on a tether and in the air.

The same against a hard, a regular or an easy bot, 24 rounds for each of nine hiding places, once still and once with Space held. The bot fights and the other one waits:

| | The bot won | The one who waited won | Nobody |
|---|---|---|---|
| Easy | 432 | 0 | 0 |
| Regular | 380 | 51 | 1 |
| Hard | 408 | 20 | 4 |

In the lost rounds that were traced the bot had stayed low for too long, and deep water took most of its life. Hard ones hunt longer. Between whole crews 3% of rounds get to a last stand, 9% with regular bots, and it is over after 1.1 s in the median and 5 s at most.

Seconds from the starts of a team, fastest and mean, by the height of its own deck. The runner knows the way and meets nobody:

| To | Lowest | Level | Highest |
|---|---|---|---|
| Yellow wheel | 5.1, 7.3 | 2.8, 3.3 | 3.4, 3.7 |
| Piledriver | 7.7, 9.5 | 3.9, 5.5 | 3.3, 4.5 |
| Own Breaker | 4.8, 6.6 | 3.5, 3.8 | 3.7, 4.4 |
| Plate in the sump | 2.9, 3.9 | 4.4, 5.0 | 4.4, 4.8 |
| Front of the head | 6.1, 7.7 | 2.5, 2.9 | 2.4, 2.8 |
| Deck of the enemy | 10.5, 14.9 | 6.1, 7.2 | 6.4, 7.3 |

## What the earlier flood costs

The wheel once let go after 32 s in every match. Whoever fell first with four a side then watched for up to 59 s. The first cure was 22, 26 or 28 s for two, three and four a side, and 8 s less for every loss. 100 matches between bots for each row, before and after:

| | First to fall waits, median | Longest wait | Round, median | One down still wins | Winch turns in a round |
|---|---|---|---|---|---|
| 2 a side, regular | 19 to 16 s | 59 to 43 s | 46 to 38 s | 16 to 14% | 4.1 to 2.9 |
| 2 a side, hard | 21 to 17 s | 57 to 43 s | 41 to 32 s | **21 to 16%** | |
| 3 a side, regular | 31 to 24 s | 57 to 46 s | 48 to 41 s | 23 to 21% | |
| 3 a side, hard | 33 to 24 s | 57 to 43 s | 42 to 34 s | 25 to 26% | |
| 4 a side, regular | 37 to **30 s** | 59 to 48 s | 49 to 41 s | 29 to 26% | |
| 4 a side, hard | 36 to 27 s | 59 to 47 s | 41 to 33 s | 32 to 31% | |

The waits include the 5.5 s between two rounds. The price is fewer comebacks with two a side and about 30% fewer turns of the winch in a round, because a round is shorter. One and two a side have changed since, see below.

Since then the time is 22 s for three and four a side as well, one rule for everybody but a duel. Before and after, with 40 matches a cell for three a side and 140 for four:

| | First to fall waits, median | Longest wait | Round, median | One down still wins | Winch turns in a round | Somebody new among bots watches, in 10 min |
|---|---|---|---|---|---|---|
| 3 a side, regular | 23 to 22 s | 44 to 44 s | 40 to 36 s | 20 to 24% | 2.2 to 1.9 | 110 to 98 s |
| 3 a side, hard | 23 to 21 s | 46 to 41 s | 32 to 30 s | 25 to 24% | 2.1 to 1.9 | 186 to 151 s |
| 4 a side, regular | 28 to 25 s | 50 to 44 s | 40 to 36 s | 25 to 25% | 2.4 to 2.0 | 133 to 118 s |
| 4 a side, hard | 25 to 23 s | 45 to 42 s | 31 to 30 s | 29 to 29% | 2.3 to 1.8 | 191 to 168 s |

The last column comes from 50 matches a cell, give or take 9 s. A warning of 5 s instead of 8 s won nothing clear. Water that rises 30% faster won no more than the 22 s do.

Shorter rounds cost turns of the winch, so whoever lost a round once began the next one with the winch on their side. 960 matches between bots spoke against it. The winch turned 1.3 to 1.6 times in a round instead of 1.9, and with four a side the losers won 60% of the next rounds. The first turn also came later, after 6 to 8 s instead of 3 to 4 s. Today both crews run for the wheel in the first seconds, and that race opens the round. A gift leaves only one of them a reason to run.

## One or two on a side

A tower for eight is large for two. They walked past each other, and somebody new drowned three times without having met anybody. So a round of one or two a side is played a little differently:

- They start 9 m further ahead, at the front of the deck, with the ramp down on the right and the ramp up on the left of the door. Nobody can see such a start for the first 2.2 s, and then from more than 20 m, with cover within three steps.
- Bots first go beside the winch, both to the same side of it. After 5 s they look for each other on their own, first where they saw or heard somebody last, then at the places they have not seen for longest. Nobody tells a bot where a rival is. After the creak they climb to the nearer end of the bridge and from there onto it.
- A duel has 26 s before the flood instead of 18.

20 matches a row with the same seeds, at least 140 rounds. Seconds from the start for one in ten, for half and for nine in ten:

| | First rival in view | First damage | Rounds with a hit before the flood |
|---|---|---|---|
| Duel, easy | 7.9 / 16.7 / 24.0 to 3.3 / **7.0** / 16.1 | 9.0 / 19.1 / 27.7 to 3.4 / **7.6** / 16.9 | 41 to 98% |
| Duel, regular | 6.6 / 14.3 / 31.2 to 2.1 / **5.0** / 10.6 | 8.4 / 16.4 / 33.2 to 2.5 / **5.7** / 11.1 | 61 to 99% |
| 2 a side, easy | 5.3 / 10.9 / 23.3 to 3.4 / **6.1** / 11.3 | 6.7 / 17.5 / 25.3 to 3.7 / **7.3** / 13.5 | 92 to 100% |
| 2 a side, regular | 4.7 / 8.8 / 20.6 to 2.7 / **5.3** / 9.3 | 5.6 / 11.9 / 24.6 to 3.3 / **6.1** / 10.7 | 99 to 100% |

A duel takes 40 s in the median with easy bots and 30 s with regular ones, before it was 47 and 36 s. The water ends 8% and 6% of 100 matches, before it was 15% and 7% of 20. Both sides win as often: 387 to 393 rounds with easy bots, 361 to 377 with regular ones. Three and four a side keep their starts, their goals and their clock.

## Tried and dropped

- A brake on the yellow wheel. See above.
- A plate or health under the counterweight for the crew that is behind. The enemy took it as often, and comebacks fell from 16% to 13%.
- Nets over the decks, a second plate at the start, rewards for a kill, a plate passed on by the fallen. None moved the comebacks.
- Letting go after a whole minute. The first to fall waited too long.
- Decks that sink to the bottom of the shaft. Whoever stayed on one drowned in a pit.
- Water that carries swimmers unharmed up to the head. Rounds got longer and only 10% were won from two behind.
- Water that ends 3 m over the head. The last ones swam, and whoever kept hopping won.

## Art

Every model, texture coordinate and light of this map comes from the scripts in [art](art). Nothing was downloaded, scanned or generated by a service. Surfaces and parts come from this repository, `assets/surfaces` and `assets/kit`.

| File | Makes |
|---|---|
| `art/works.py` | What all of them share, with the numbers of [plan.ts](plan.ts) |
| `art/quarry.py` | The shaft: walls, sills, corbels, ring bolts, staffs, the pits of the decks and the shelf |
| `art/tower.py` | The tower with its ramps, and the bridge, the drums and the slabs on the head. The iron undersides of bridge and ramps go into `moving.glb`, where probes light them |
| `art/rooms.py` | The rooms inside, the sump and the ramp behind a deck |
| `art/ways.py` | The green ways up: edges and bars, the rising main and the plates |
| `art/wheel.py`, `art/deck.py` | The machine: wheel, trestles, winch, decks, slings and counterweights |
| `art/counterweight.py` | Runs all of them, bakes the light and writes what ships |
| `art/check.py` | Lists what hangs in the air. Compares the picture with the collision from every place where somebody can stand, and counts from where the way up can be seen |
| `art/place.json` | Sun, sky, haze and the tints of the surfaces |
| `scenery.ts`, `water.ts` | Put it together in the game, move the machine and draw the flood |
| `joints.ts` | Keeps the thin joints of the shaft walls from flickering on the low level |
| `panel.ts`, `ways.ts` | The section at the top of the screen, the signs, and the way up |

```sh
node tools/forge/blender.mjs --minutes 45 maps/counterweight/art/counterweight.py --bake --final   # what ships, in assets
node tools/forge/blender.mjs --minutes 8 maps/counterweight/art/counterweight.py --check           # what nothing holds, what looks solid and is not, and what stops people unseen
node tools/forge/blender.mjs --minutes 8 maps/counterweight/art/counterweight.py --moving          # only moving.glb, without a bake
node tools/forge/cover.ts counterweight                                                            # whether shots end where the picture does
```

A shot ends where the picture does, within a hand. Runners meet simpler shapes in a few places, named `clip/` in [layout.ts](layout.ts): a box around each yellow wheel, a band as wide as the pegs of the great wheel, and the screws of the winch as wide as their collars.

- **A quarry.** The shaft was sawn out of pale limestone, and the tower is what was left standing. Courses are flat, big below and smaller above. What stands out has a job: a sill at every step back, corbels below the rim, one row of ring bolts, four staffs that measure the water in metres over the sump.
- **Oxblood is the machine.** The wheel, its trestles, the slings of the decks, the counterweights and the drums that take up their ropes are red. Whatever was built around them is blackened iron or oak, so a red runner never stands before red at the height of the eyes. Where red iron does stand behind people who fight, it carries a worn ivory field: on the counterweights in the gate rooms, and on the brackets of the slings, which a runner in the pit has behind them when the deck is down. Yellow is the wheel that a Ram turns and nothing else.
- **Pale below.** The floods have left their lime on the plates of the decks, so whoever stands in the sump or in a pit stands before a light wall. The sump is lit cool, with one warm lamp over the way out. Two long lamps hang over the walk of each pit. Tide's pit lies under the sunny wall and never sees the sun, so its lamps are stronger than Ember's: both pits should play alike. A broad ivory field on the rear wall, under the sign, sets off whoever stands at the foot of the ramp. The decks take their light from the probes, so the lamps hang high: close to the hull they would make it as light as the stone.
- **Cold morning.** The sun comes over one long wall, high enough to reach both decks. One clean edge of shade lies across each of them, and it moves as the deck does: going up means coming into the light, going down means leaving it. The hub of the wheel stands in the sun over the dark tower. The sump gets next to none and lives by its lamps. The wheel throws its shadow onto the other long wall, and the shadow turns with the decks. The trestle on the sunny side throws none, because it would cover that of the wheel.
- **The waterline.** Stone is dark up to 4.95 m, where every flood has ended so far, with a rim of silt. [water.ts](water.ts) draws the flood: thick with dust while it rises, clear and calm over the head, so the bridge can be read from any side. A pale line marks its edge on whatever stands in it. From below, the water is thin and bright and the stone in it as light as when dry, so a runner stays a dark shape as far as a tool reaches. Light runs over the floor and the surface is a bright ceiling, so a diver sees at once where the air is. Nothing bends or sways the picture. What it touched stays wet until the next round.
