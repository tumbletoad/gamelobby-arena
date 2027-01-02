# Heliostat

**One shaft of concentrated sunlight travels through a solar furnace. Hold it alone for a point a second, and bring its holder down for five.**

A free for all for 2 to 8 runners on a desert plateau, 60 x 58 m, with floors at -2, 0, 4.5, and 9 m. North is the great mirror, east is the drop. The furnace tower stands in the middle and throws the light down on the arena. [plan.ts](plan.ts) holds the places that the shape, the rules, the art, and the sound share. [layout.ts](layout.ts) holds the shape, with an `area/part` name for every solid. [sim.ts](sim.ts) holds the rules.

## A round

- At Go the light is still on its way. It needs 7 s down its beam to the Dish, the Kiln or the Throat, and a sign shows the place from then on. Until it lands nobody takes harm from a tool, no wheel answers, and whatever still flies or lies ready then is gone. From every start there is time to look around, to take a tool, and to be there first.
- Alone in the light you are its holder and gain a point per second. Started seconds are kept for later.
- With two or more runners in it, nobody gains. The holder stays the holder until they leave or fall.
- Bringing the holder down is worth 5 points, from anywhere and also with a push over the edge. Whoever gets the kill also gets the points when the victim fell later, if they last touched them while they held the light. No other kill counts. Half a second outside the light does not save a holder.
- In the light your Ram returns three times as fast.
- The first runner to reach the target wins, or the leader when the time is up. After a tie the round goes on until somebody leads alone, and after 90 s of overtime it is a draw.
- A word that got lost on the way is sent again. Nobody reads it if the match has gone on since: fewer points of somebody who has more. After the end only the reward for a holder is read.

The light rests 21 to 27 s at a station. The next station is known 7 s before the light leaves: its two shutters turn first. The light then follows the line that is burned into the floor at 6.5 m/s, so you can walk with it. It picks one of the two stations that have waited longest.

Brass needles lie in the floor along that line, on the upper round and on the ways to it. Over each of them light and shade draw an arrow with a broad head and a blunt shaft. It points along the shortest way on foot to the light, and to the next station as soon as it is known. Every start has some in view. The arm on the neck of the tower points at the same station from above. [gleam.ts](gleam.ts) holds the needles, `ways` and `links` in [plan.ts](plan.ts) say where they lie and how one gets on where there are none.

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

- **The spiral.** From the Dish, two stairs climb around the tower to the south side of the gallery. A plain jump leads to the Crown. The whole way takes 7 s.
- **The draught.** This vent stands between the gallery and the Crown. It carries you to 10.5 m from every direction. Hold a direction to land on either side.
- **The ramp.** From the Piledriver up to the Field. Turn left at its head and you are on the stair to the Crown, turn right and you are at the Plumbline.
- **The two long lines.** The front edge of the Field looks past the tower, 43 m to the Dish, 49 m to the Sill, and 50 m to the Lip. The corner of the catwalk looks 55 m west, over the Dish and up the court stair. Each place has two ways out and can be seen from what it sees.
- **The sigh and the bellows.** Two short vents lift you from the west yard to the Field or the ledge, and from the Bellows to its landing.

## Tricks

- The **breath** blows out of the cliff in the gap of the catwalk. Run through it, or fall beside it and let it carry you back up.
- One Ram jump reaches every floor at 4.5 m: the Sill, the Span, the balcony of the Kiln, and the Ring through its hole. Another one leads from the Span to the gallery, or from the balcony to the top of the Kiln, right over the light.
- The upper window in the north of the Ring lets you dive into the Dish in 1.3 s.
- Ram the wheel of the Crown, step into the draught beside it, and be there before the light.
- A good jump gets onto the top of any of the 7 mirrors. They face the light and turn while it travels.

## When only kills count

Deathmatch and team deathmatch use the rules of the core, with the machine at rest. `rest` in [sim.ts](sim.ts) lets the light stand in the Throat in every match, landed long before the start. It gives no point, protects nobody and makes no Ram faster. The seven mirrors and the two shutters of the Throat face it, all other shutters stand edge-on, and nothing turns. No wheel answers. The vents carry as ever.

Its shaft stays as the landmark in the middle, soft down to the floor. The lit circle, its rim, the curtain and the arrows over the brass are not drawn, and the wheels wear the ash of the iron around them instead of yellow. The desert, the vents and the Kiln still sound, the light does not hum.

The 16 starts serve both ways to play, for the opening and for every return. They belong to nobody. Two teams still open as two groups, because friends stand together where no side has places of its own.

## Measured

40 rounds per column, hard bots, first to 60 points within 8 minutes. Rounds show the median and the range. `node maps/heliostat/trial/rounds.ts --rounds 40 --bots 2,4,6,8` plays them.

| | 2 runners | 4 runners | 6 runners | 8 runners |
|---|---|---|---|---|
| Round, minutes | 2.6 (1.8 to 3.6) | 3.7 (2.5 to 5.0) | 4.4 (2.6 to 5.5) | 5.4 (3.5 to 6.4) |
| Points from holding | 84% | 63% | 49% | 43% |
| Holders down per minute | 1.3 | 3.7 | 5.8 | 6.9 |
| Light empty, held, contested | 38, 56, 6% | 33, 53, 14% | 29, 48, 22% | 27, 45, 28% |
| Lead changes per round, mean | 2.7 | 5.9 | 6.5 | 7.4 |
| Wheels turned per minute | 0.9 | 1.3 | 1.7 | 2.0 |
| Vent rides per runner and minute | 1.7 | 1.6 | 1.4 | 1.4 |

No round ran out of time or ended in a draw. In 30 other rounds each, the runner ahead at half time lost 41% with 4 runners, 48% with 6, and 69% with 8.

Whoever is first in the light at a station holds it for this share of all the time that anybody holds it during that visit:

| | Dish | Lip | Crown | Kiln | Throat |
|---|---|---|---|---|---|
| 2 runners | 70% | 64% | 66% | 57% | 59% |
| 4 runners | 38% | 39% | 40% | 38% | 30% |
| 6 runners | 26% | 36% | 32% | 36% | 22% |
| 8 runners | 26% | 32% | 34% | 33% | 19% |

Kills grow faster than light time when more runners join. These rules were tried with earlier bots, as the share of points that comes from holding with 4, 6, and 8 runners:

| Points besides one per second | Hard bots | Regular bots |
|---|---|---|
| 3 for a kill in or from the light, 1 for any other | 56, 40, 30% | 54, 38, 28% |
| 3 for a kill in or from the light | 66, 54, 46% | 62, 49, 41% |
| 4 for a kill on anybody in the light | 69, 58, 50% | 62, 49, 40% |
| **5 for the holder, chosen** | **66, 55, 48%** | **65, 53, 47%** |

The first three rows are recorded rounds that were counted again, 40 per number of runners with hard bots and 14 with regular ones. The last row was played, 40 and 30 rounds. Only the chosen rule gives the same game at both levels of skill.

With 8 runners the stations share the visits as follows: Dish 25%, Lip 22%, Crown 24%, Kiln 18%, and Throat 12%. A Plumbline is picked up 27 times per round and makes 9% of the kills. Bots never visit 2% of the ground that one can reach on foot.

| Seconds on foot, plain jumps | Dish | Lip | Crown | Kiln | Throat |
|---|---|---|---|---|---|
| From the Dish | | 4.9 | 6.9 | 3.9 | 2.7 |
| From the Lip | 5.0 | | 5.1 | 6.2 | 3.4 |
| From the Crown | 6.5 | 3.3 | | 5.5 | 4.0 |
| From the Kiln | 3.9 | 6.1 | 7.5 | | 2.7 |
| From the Throat | 2.7 | 3.4 | 5.5 | 2.7 | |

The light needs 2.9 to 9.1 s for the same ways, so a runner who leaves with it arrives first. Half of the kills happen within 7 m and 90% within 16 m. Of all pairs of places 22% see each other, and 22% of these views are longer than 30 m.

The opening in 40 rounds each with hard bots, before and with the light that comes down. Seconds after Go show the median:

| | 2 runners | 4 runners | 6 runners | 8 runners |
|---|---|---|---|---|
| First damage | 7.2, now 10.6 | 4.6, now 7.7 | 2.9, now 7.3 | 2.1, now 7.2 |
| First death | 11.8, now 15.0 | 7.7, now 11.5 | 5.9, now 10.4 | 5.7, now 9.6 |
| Somebody in the light | 4.9, now 8.5 | 4.3, now 7.0 | 3.7, now 7.0 | 3.1, now 8.5 |
| The nearest start is the first to hold it | 73%, now 48% | 68%, now 25% | 55%, now 10% | 44%, now 20% |
| Deaths in the first 12 s | 0.6, now 0.2 | 2.1, now 0.7 | 3.1, now 1.3 | 4.4, now 2.1 |

There are 16 starts, 5.2 s away from a station on average and 10.1 s at most. Every start looks at least 12 m far along a way out, with the tower, the mirror, or the light in view. No start of an opening sees another one, neither body nor head. Whoever returns starts out of sight, at a good distance to the nearest enemy, and nearer to the light if there is a choice. `node tools/play/returns.ts --map heliostat` counts how that goes, here in 24 rounds each with hard bots.

| Of all returns | 2 runners | 4 runners | 8 runners |
|---|---|---|---|
| Trade damage within 5 s | 46% | 50% | 67% |
| Hit within 3 s | 7% | 7% | 12% |
| Start within 12 m of an enemy | 0% | 0% | 1% |
| Down within 4 s | 0.5% | 1.6% | 0.9% |
| Metres to the nearest enemy, median | 33 | 32 | 26 |
