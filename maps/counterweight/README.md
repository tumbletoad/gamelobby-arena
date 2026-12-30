# Counterweight

**Two decks hang from one great wheel. The living weigh their deck down, so every runner a crew loses lifts the ones who are left.**

A hoist in a deep shaft. Two crews of up to four stand on two iron decks with a fixed tower between them. Nobody returns before the next round. The map is the same for both crews after half a turn, 70 x 28 m, with tower floors at -5, 0 and 4.5 m and decks that travel from -6.5 to 6.5 m. [plan.ts](plan.ts) holds the heights, [layout.ts](layout.ts) the shape with a name for every part, [sim.ts](sim.ts) the rules.

## A match

- The last crew standing takes the round. Five rounds take the match. If the last two take each other out, nobody gets the round.
- One runner of difference in a full crew moves both decks 3.25 m, two move them 6.5 m. A smaller crew has heavier runners, so the last one of two counts as much as the last two of four.
- A deck starts 0.4 s after the loss and needs 1.9 s for one step and 2.9 s for two. It stays under 4 m/s.
- Shields run on the height of the deck. They return half a second after the last hit at the top, 4 s when level and 9 s at the bottom. All the way up they charge to 150.
- A Ram on the yellow wheel turns the winch. The own deck goes up one step, the other one down one step, on top of the weight. It stays that way until the others turn it back, 3 s later at the earliest. No deck goes past its ends.
- 32 s after the start the great wheel lets go. It creaks for 8 s before. Both decks sink to one jump below the sump, and after 3 s the water rises until even the head of the tower is under. Water too deep to stand in takes a whole runner in 9 s. Whoever runs at the creak or even at the drop gets to the head dry. One against one, the wheel lets go within 10 s.
- Draws cannot go on for ever. After twice the rounds plus one the match ends with whoever leads.

## What the height does

| Own deck | Opens | Closes |
|---|---|---|
| Up, few left | A step down onto the head, sight over all of its cover, and the fast shield. The winch is 3.4 s away | Everybody knows where you are. A crate on the shelf and one on the back rake let others climb up |
| Level | The landing, the window, the ramps and the gutter, all within 3 s | |
| Down, many left | The sump is a jump away, 2.9 s to its plate | The winch is 5.1 s away. The way up leads past the front of the tower, in sight of the head |

The counterweight of each deck stands in the gate room of its side. It is a second gauge: a column high over the head means the deck is far down, a lid level with the floor means it is all the way up.

## Places

| Call | What it is |
|---|---|
| Deck | The start. Chains, two yokes and cargo that hides a runner. The middle stays open, so the first look falls on the yellow wheel |
| Landing, rakes | The front of the tower: a landing before the door, a ramp down to the right and one up to the left |
| Gate room | Behind the door, with the counterweight |
| Winch | The middle of the tower, open to the sky, with a wheel on both faces of the housing |
| Aisle | Along both sides of the middle floor, with the Breaker under a slot in the roof and the stair from the sump |
| Window, hatch | The two ends of an aisle |
| Head | The top of the tower. The Piledriver lies on the bare bridge over the winch |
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

## Tricks

- Run at the landing and use the Ram on its floor. The head is 2.5 s from the start instead of 3.5, and the Piledriver 3.9 instead of 4.7.
- From a deck one step down the same Ram saves more: 3.5 s instead of 6.0.
- Turn the winch right after you took somebody out. Your deck stays level, and theirs does not get the step that their loss had earned.
- Drop from the head through the slot onto whoever takes the Breaker.
- Drop off the end of the shelf along the wall. It is the shortest way from the Plumbline to the sump, and swimmers come up there.
- Lean over the edge of a sinking deck and it sets you down on the floor it passes.

## Measured

Bots play whole matches. 4 v 4 with hard bots, nobody helped in secret:

| | Shields the same at every height | Shields by height, a brake on the wheel | Now, with the winch |
|---|---|---|---|
| Rounds | 895 | 3654 | **1510** |
| Round, median (10% to 90%) | 45 s (26 to 63) | 47 s (29 to 64) | **50 s (30 to 64)** |
| Rounds of 35 to 80 s | 76% | 82% | **83%** |
| The first to fall waits, median | 34 s | 37 s | **38 s** |
| Won from two behind | 7% | 12.6% | **14%** (146 of 1064) |
| Won from one behind | 29% | 33% | **35%** |

| From | 2 v 4 | 1 v 2 | 1 v 3 | 1 v 4 |
|---|---|---|---|---|
| Won | 20% | 15% | 4% | 2% |

Two equal runners who meet the others one at a time would win 19% from 2 v 4, 25% from 1 v 2 and 13% from 1 v 3. A lone runner still meets two at once too often.

In 3 v 3 the median round takes 49 s, the first to fall waits 33 s, 30% win from one behind and 6% from two behind. In a crew of three that is always one against three. Heavier runners change nothing there (7%), because the deck is at the top already, and neither does more shield at the top (5%).

A match lasts 7 minutes. The sides are even: Ember won 765 rounds and Tide 738. The longest round took 82 s. The longest calm of a round is 9 s in the median and 18 s in one of ten.

Kills by tool: Breaker 24%, Riveter 20%, Plumbline 15%, Arc 15%, Piledriver 13%, the water 7%. Half of all fights happen within 11 m, one in ten beyond 24 m. Deaths: winch floor 36%, head 30%, front ramps 16%, sump 8%, decks 5%, shelves, gutters and back rakes 5%. Somebody comes by the back rakes in 55% of rounds and takes a large health there in 48%.

## What the winch is worth

The first wheel was a brake that held both decks for 8 s. To see what a wheel does and not who gets there first, half of all turns did nothing, by chance:

| | Turns | Crew that turned it won | After a turn that did nothing |
|---|---|---|---|
| Brake, holds both decks | 351 | 65% | 63% |
| Brake, holds only the own deck | 774 | 65% | 63% |
| Lifts the own deck one step for 12 s | 2470 | 57% | 47% |
| **Lifts the own deck one step until the others turn it back** | 2295 | **56%** | **44%** |

The last one does the most, helps those who are behind (35% against 21%) as much as those who are ahead, and has no clock that somebody has to learn. The winch is turned about four times in a round.

Seconds from the starts of a team, fastest and mean, by the height of its own deck. The runner knows the way and meets nobody:

| To | Lowest | Level | Highest |
|---|---|---|---|
| Yellow wheel | 5.1, 7.3 | 2.8, 3.3 | 3.4, 3.7 |
| Piledriver | 7.7, 9.5 | 3.9, 5.5 | 3.3, 4.5 |
| Own Breaker | 4.8, 6.6 | 3.5, 3.8 | 3.7, 4.4 |
| Plate in the sump | 2.9, 3.9 | 4.4, 5.0 | 4.4, 4.8 |
| Front of the head | 6.1, 7.7 | 2.5, 2.9 | 2.4, 2.8 |
| Deck of the enemy | 10.5, 14.9 | 6.1, 7.2 | 6.4, 7.3 |

## Tried and dropped

- A brake on the yellow wheel. See above.
- A plate or health under the counterweight for the crew that is behind. The enemy took it as often, and comebacks fell from 16% to 13%.
- Nets over the decks, a second plate at the start, rewards for a kill, a plate passed on by the fallen. None moved the comebacks.
- Letting go after a whole minute. The first to fall waited too long.
- Decks that sink to the bottom of the shaft. Whoever stayed on one drowned in a pit.
- Water that carries swimmers unharmed up to the head. Rounds got longer and only 10% were won from two behind.
