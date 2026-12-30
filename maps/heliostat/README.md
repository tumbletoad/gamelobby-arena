# Heliostat

**One shaft of concentrated sunlight travels through a solar furnace. Hold it alone for a point a second, and bring its holder down for five.**

A free for all for 2 to 8 runners on a desert plateau, 60 x 58 m, with floors at -2, 0, 4.5, and 9 m. North is the great mirror, east is the drop. The furnace tower stands in the middle and throws the light down on the arena. [plan.ts](plan.ts) holds the places that the shape, the rules, the art, and the sound share. [layout.ts](layout.ts) holds the shape, with an `area/part` name for every solid. [sim.ts](sim.ts) holds the rules.

## A round

- Alone in the light you are its holder and gain a point per second. Started seconds are kept for later.
- With two or more runners in it, nobody gains. The holder stays the holder until they leave or fall.
- Bringing the holder down is worth 5 points, from anywhere and also with a push over the edge. No other kill counts. Half a second outside the light does not save a holder.
- In the light your Ram returns three times as fast.
- The first runner to reach the target wins, or the leader when the time is up. After a tie the next point decides, and after 90 s of overtime the round is a draw.

The light rests 21 to 27 s at a station. The next station is known 7 s before the light leaves: its two shutters turn first. The light then follows the line that is burned into the floor at 6.5 m/s, so you can walk with it. It picks one of the two stations that have waited longest.

A Ram on the wheel of a station calls the light there. The light leaves 3.5 s later, but only after a stay of 14 s. No wheel answers between a call and the departure. The wheel of a station rests for 20 s after the light has left that station.

## Places

| Call | What it is | Ways in |
|---|---|---|
| **Dish** (station) | A shallow bowl under the great mirror. Everybody sees it, nobody owns it | All sides |
| **Lip** (station) | A slab over the drop | The east road, the catwalk, the climb from the Field |
| **Crown** (station) | A deck at 9 m in the south. The Field shoots at it from the west, where nothing covers it | Two stairs, the draught, the leap from the gallery |
| **Kiln** (station) | A round tower without a roof. A table stands in the middle of the light | Three doors, four windows on the balcony |
| **Throat** (station) | The hearth under the furnace. The light also fills the hole of the Ring above it | Six gates, the hole |
| Ring, gallery | The two upper floors of the tower, at 4.5 m and 9 m | Two stairs from the Dish, the Span, the draught. Charges lie where the gallery leaps to the Crown |
| Span | The open bridge between the Kiln and the Ring | The balcony of the Kiln, the Ring |
| Sill, ledge | The walk at the foot of the great mirror, and along the cliff to the Field | The court stair, the bridge of the Bellows, the sigh |
| Field | A terrace of mirrors in the south. A Plumbline lies in the gap of its front edge | The long ramp, the sigh, the climb |
| Bellows | An iron house with a vent up to its landing | Three doors, the landing |
| Catwalk | The other Plumbline, over the drop | The north yard, the Lip |
| Court, west yard, east road, colonnade | The ground between them | |

## Routes

- **The spiral.** From the Dish, two stairs climb around the tower to the south side of the gallery. A plain jump leads to the Crown. The whole way takes 6 s.
- **The draught.** This vent stands between the gallery and the Crown. It carries you to 10.5 m from every direction. Hold a direction to land on either side.
- **The ramp.** From the Piledriver up to the Field. Turn left at its head and you are on the stair to the Crown, turn right and you are at the Plumbline.
- **The two long lines.** The front edge of the Field looks past the tower, 43 m to the Dish, 49 m to the Sill, and 50 m to the Lip. The corner of the catwalk looks 55 m west, over the Dish and up the court stair. Each place has two ways out and can be seen from what it sees.
- **The sigh and the bellows.** Two short vents lift you from the west yard to the Field or the ledge, and from the Bellows to its landing.

## Tricks

- The **breath** blows out of the cliff in the gap of the catwalk. Run through it, or fall beside it and let it carry you back up.
- One Ram jump reaches every floor at 4.5 m: the Sill, the Span, the balcony of the Kiln, and the Ring through its hole. Another one leads from the Span to the gallery, or from the balcony to the top of the Kiln, right over the light.
- The upper window in the north of the Ring lets you dive into the Dish in 1.3 s.
- Ram the wheel of the Crown, step into the draught beside it, and be there before the light.
- Kick off a mirror to get over the next one. All 7 mirrors face the light and turn while it travels.

## Measured

40 rounds per column, hard bots, first to 60 points within 8 minutes. Rounds show the median and the range. `node maps/heliostat/trial/rounds.ts --rounds 40 --bots 2,4,6,8` plays them.

| | 2 runners | 4 runners | 6 runners | 8 runners |
|---|---|---|---|---|
| Round, minutes | 2.3 (1.5 to 3.5) | 3.8 (2.3 to 4.7) | 4.6 (2.8 to 6.1) | 5.1 (3.7 to 7.7) |
| Points from holding | 84% | 63% | 52% | 46% |
| Holders down per minute | 1.3 | 3.6 | 5.6 | 6.7 |
| Light empty, held, contested | 39, 56, 5% | 37, 53, 10% | 33, 51, 16% | 31, 48, 21% |
| Lead changes per round, mean | 1.9 | 5.1 | 6.8 | 6.8 |
| Wheels turned per minute | 0.6 | 1.3 | 1.6 | 1.9 |
| Vent rides per runner and minute | 1.4 | 1.3 | 1.2 | 1.1 |

No round ran out of time or ended in a draw. In 30 other rounds each, the runner ahead at half time lost 41% with 4 runners, 61% with 6, and 33% with 8.

Whoever is first in the light at a station holds it for this share of all the time that anybody holds it during that visit:

| | Dish | Lip | Crown | Kiln | Throat |
|---|---|---|---|---|---|
| 2 runners | 69% | 68% | 69% | 70% | 62% |
| 4 runners | 41% | 48% | 50% | 48% | 37% |
| 6 runners | 33% | 46% | 38% | 43% | 25% |
| 8 runners | 28% | 39% | 34% | 38% | 19% |

Kills grow faster than light time when more runners join. These rules were tried with earlier bots, as the share of points that comes from holding with 4, 6, and 8 runners:

| Points besides one per second | Hard bots | Regular bots |
|---|---|---|
| 3 for a kill in or from the light, 1 for any other | 56, 40, 30% | 54, 38, 28% |
| 3 for a kill in or from the light | 66, 54, 46% | 62, 49, 41% |
| 4 for a kill on anybody in the light | 69, 58, 50% | 62, 49, 40% |
| **5 for the holder, chosen** | **66, 55, 48%** | **65, 53, 47%** |

The first three rows are recorded rounds that were counted again, 40 per number of runners with hard bots and 14 with regular ones. The last row was played, 40 and 30 rounds. Only the chosen rule gives the same game at both levels of skill.

With 8 runners the stations share the visits as follows: Dish 25%, Lip 21%, Crown 24%, Kiln 17%, and Throat 13%. A Plumbline is picked up 26 times per round and makes 8% of the kills. Bots never visit 4% of the ground.

| Seconds on foot, plain jumps | Dish | Lip | Crown | Kiln | Throat |
|---|---|---|---|---|---|
| From the Dish | | 4.5 | 6.1 | 3.5 | 2.4 |
| From the Lip | 4.5 | | 4.6 | 5.5 | 3.1 |
| From the Crown | 5.6 | 2.9 | | 5.0 | 3.3 |
| From the Kiln | 3.5 | 5.5 | 6.3 | | 2.5 |
| From the Throat | 2.4 | 3.1 | 4.0 | 2.5 | |

The light needs 2.9 to 9.1 s for the same ways, so a runner who leaves with it arrives first. Half of the kills happen within 7 m and 90% within 17 m. Of all pairs of places 21% see each other, and 22% of these views are longer than 30 m.

There are 16 starts, 4.5 s away from a station on average and 8.5 s at most. Every start looks at least 14 m far along a way out, with the tower, the mirror, or the light in view. No start of an opening sees another one, neither body nor head. In 24 rounds with 8 hard bots runners returned 3598 times. An enemy hit 13.0% of them within 3 s, 2.3% returned within 12 m of an enemy, and 14.6% met one of the two. 1.4% went down within 4 s. `node maps/heliostat/trial/returns.ts` counts this.
