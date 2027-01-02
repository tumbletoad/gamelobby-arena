# Playing across a network

The host simulates eight runners at 120 Hz. The lobby identifies senders and measures round-trip time (RTT). Guests send controls. They cannot assign positions, hits, equipment or scores. They can automate aim, delay packets or exploit delivered information. A modified host can see everything, change the rules and falsify results.

## Input and recovery

Clients send up to 60 packets/s carrying 1–12 steps of aim and buttons including repeats. The host validates length, padding, controls and acknowledgements. A 12-packet allowance refills at 90/s.

One command runs per step, once. Following [Overwatch](https://www.youtube.com/watch?v=W3aieHjyNvw) and [Rocket League](https://media.gdcvault.com/gdc2018/presentations/Cone_Jared_It_Is_Rocket.pdf), the host cushions up to six steps of jitter and adjusts the input clock by −6% to +4.5%. A missing command cannot start firing a weapon. Movement and an existing Arc pull continue for up to 50 ms at the usual cost. A gap cannot turn a held button into a second charge. If the Arc finished drawing or the 50 ms ran out mid-pull, a continued hold gets one attempt to grab with the next real aim.

The queue spans 24 steps. After stalls the host accepts up to 60 outstanding commands and keeps the newest eight. Half a second of silence, stalled events or reconnection starts a fresh stream with a full snapshot and rearms the timeout. Disconnected bodies remain vulnerable. Returning grants no healing.

After 200 ms without a picture or an acknowledgement, the client waits for the host to confirm the first new command before predicting new shots, throws or grabs. It drops taps made while the picture was frozen. A trigger held across a hidden death needs a release. The screen says "Catching up" meanwhile, or "Connection problem" when the line itself is at fault.

A fresh Ram press up to ten steps (83 ms) early waits for the cooldown to end. Tapping and holding each request one use. The Ram uses the aim and view of the step when it fires. If that command is missing, the host uses the last aim and the current step. A gap cannot rearm a hold. Death, a new round or a change of connection clears the request.

## What arrives

Use the same game build for the authority and its players. Snapshot version `0xd2` tells the local runner the energy for their next jump, the time since their last takeoff, and two waits: how long a landing keeps their speed and when they can go low again. Other players receive none of these four. Readers refuse every other version. The input format stays the same.

Since version `0xc4`, the snapshot tells in four bits how fast a charge or a disc came straight into its wall, and in thirteen more which way the disc flies on. By the time the news arrives, the picture shows it well past that wall. It also tells of the pellets of the Breaker at each of their two walls. Those of one shot that arrive within 3 m and 60 ms share one event, with nine bits for which of them they are. The own prediction tells of them at once, by the same rule of sight. Their shooter also gets the step of the shot, which is its name, so what the host sends later is news only for the pellets that were not foreseen there, or that the picture showed stopped at somebody. Nobody gets word of pellets that meet a wall out of sight or beyond 28 m, as it is when the news is put together, up to one step later, and whoever sees the wall but not the shooter hears the contact without a name. In a full packet they wait for the next one, after all other events.

Since version `0xbe`, the snapshot tells how strained the shield of every visible rival is, in three bits: off, one of six parts, or whole. Their numbers and timers stay private. A hit says at which of these levels the shield still holds, or how much of the hit that broke it went on to the body. Somebody who hits a hidden runner learns neither. The amount of a hit that breaks a shield and the score stay exact, also for a hidden runner, as they only tell what the shield was before. No other hit depends on how full the shield is, so nobody ever learns that beyond those three bits, and of somebody hidden neither a number nor a level. What can be heard and felt stays open on purpose: whoever is within 36 m hears a shield break and return, also behind a wall, and one's own hit tells whether it met a shield, broke it or met the body.

Since version `0xba`, each hit carries a flag. On a lethal hit with damage to spare, the flag is followed by `spare`, the amount beyond the target’s remaining health. The HUD subtracts it from `amount` before adding the damage to the total. One more flag, `rest`, marks the later pieces of the blow that broke a shield within a tenth of a second, so their wounds stay out of the picture of the break in whatever order the packets come. Since `0xb5`, the snapshot includes one private bit when the local runner is alive and has one to ten steps of Ram cooldown left. Every other snapshot omits it.

A shot can start inside a rival standing behind the thrower. Until it clears that rival, the host and that player both let it pass. In the four-bit attachment field, 0 means a surface, 1 means flight, 2–9 name the eight runners and 10 means flight through the recipient. Each player learns only their own exemption. This code adds no bytes.

Alternating seats receive 60 snapshots/s against acknowledged history, following [Quake III](https://github.com/id-Software/Quake-III-Arena/blob/master/code/server/sv_snapshot.c). Each contains complete local state, public poses, rules, phase, points, tallies and visible items. Local and nearby projectiles take priority within 1,376 bytes. Events repeat until acknowledged and play once.

Following [Riot’s visibility work](https://www.riotgames.com/en/news/demolishing-wallhacks-valorants-fog-war), the host tests the top and sides of the helmet, feet, chest and shoulders. It projects both players for RTT plus 50 ms, capped at 250 ms, stopping at walls. At 250 ms RTT a modified client could detect a crossing 117 ms early, or 100 ms early after losing one packet.

A fallen team player with more than 3 s to wait watches friends, so the host adds what living friends see, and those who fell in the last 1.5 s. With a shorter wait, in a new life and in games without teams only the own eyes count. Hidden sounds are then measured from the nearest of these runners and name them.

Hidden sounds carry anonymous cues with 16 bearings, 8 m distance bands and coarse height. Footsteps reach 28 m. Hidden pickups cannot be predicted. Hidden combat totals except kills and deaths wait for visibility or round end. Each listener gets independent projectile IDs.

## Watching

Somebody who only watches has no slot and sends nothing. The host sends one message for all viewers through `sendSpectators`, 20 times a second, and only while somebody watches. Its format has a version of its own, `0xd3`, so neither side can mistake it for a snapshot. It was `0xc0` before hits told more of a shield, `0xc5` before the anchor of a tether stopped building on a picture without one, `0xc6` before a rebound told how hard it was, and `0xd0` before it told the energy for a jump. See [broadcast.ts](../src/net/broadcast.ts) and [viewer.ts](../src/net/viewer.ts).

Nobody confirms anything, so each message stands alone. It holds the last twelve steps as six whole pictures, each written as the difference from the one before, and every event of the last half second. One lost message leaves no gap in the movement, and nine in a row lose no shot, death or sound. Only a message that is full leaves out the oldest of them. Whoever comes in the middle sees the round as it is with the first message.

The picture runs 150 ms behind the newest step. Its clock goes up to 20% faster or slower to stay there. Further off than half a second, as in a page that was out of sight, it jumps, and nobody hears or reads what it skipped. Each event comes with the first picture that holds what it did, so a map can ask its state whether a word is still true. The height of a stair waits for its event too, so the eyes that somebody looks through climb as softly as for the player. While the host is silent the picture stands still and says so.

A viewer gets the whole world, without the tests of sight that a player gets. A viewer in a team game could therefore tell a friend where everybody is. Whether somebody may watch is the choice of the host.

The broadcast only reads the world. [viewer.test.ts](../tests/net/viewer.test.ts) plays the same round with and without viewers and compares the whole world after every step and every byte that the players get. A world too full for a message, at most 16,384 bytes, or a line that fails stops no round either. The viewers then wait for the next message.

`node tests/net/viewer-benchmark.ts` plays eight expert bots. In 120 s on each map the mean message had 1,157 to 1,533 bytes and the largest 2,636, which is about 30 kB/s for each viewer. Each viewer adds that to the upload of the host. The host needs 0.015 ms more in a step, and reading a message takes less than 0.1 ms on an M4.

## Drawing and shooting

The client replays pending commands and previews the fractional step through shared physics. Local corrections fade over 80–150 ms on screen. Aim stays local.

Remote poses interpolate with a jitter allowance, then project up to **100 ms** using acceleration, gravity and wall contacts. Hidden torsos cannot forecast peeks. New snapshots correct remote poses immediately. Smoothing large corrections over 60 ms cost 30 centered hits in 2,052 trials.

Pictures show time in 1/256 steps, and commands carry the same number, so rounding cannot put a landing on the other side. Actions resolve at 120 Hz, unlike [CS2’s sub-tick model](https://www.counter-strike.net/cs2). The host bounds views to first arrival minus measured RTT and 0–4 steps. Acknowledged snapshot age plus two steps limits the RTT estimate. Hitscan and Ram sample runners up to **150 ms** back against current cover. The acknowledgements tell which snapshots had arrived, so the host mixes the two between which a guest saw them. A rival whom the later one hides stands still in the earlier one, here and there. When the earlier one is older than the 150 ms, the host puts its own step from that moment in its place, so no lost or withheld snapshot lets a shot meet a body from further back. One that arrives after a picture went past its place counts as lost on both sides, and only its events are used. A body that changes within one step is then equally far on both sides. Nobody can take an acknowledgement back. The two sides can still differ where the guest drew beyond the newest snapshot, where a picture still shows something from before the limit, or where the host moved the time of a picture into the bounds above.

[Bernier](https://www.gamedevs.org/uploads/latency-compensation-in-client-server-protocols.pdf) and [Halo Reach](https://slidetodoc.com/i-shot-you-first-gameplay-networking-in-halo/) illustrate the tradeoff. Projectiles launch on the current authority step. Prediction matches commands and fragment indices, checking each step before wall contact. Slugs and pucks pause at visible bodies until confirmation or denial. Only confirmed hits count. Shield breaks identify the attacker.

Respawning takes at least 19 steps and clears pose history. Held attacks need a release and fresh press. Protected runners take no contact or impulse.

## Measurements

`tests/net/mix.ts` aims at displayed torsos at 20 and 60 fps across three seeds. Trials mix strafing, turns every 250–600 ms, peeks, jumps and Rams, with a shield that is always full and no push from the rifle. False pictures count torso rays missing the body at displayed time. Excess measures maximum frame displacement beyond real motion.

| Forecast | Hit rate at 100 / 150 / 180 / 210 / 250 ms RTT | False pictures | Excess |
|---|---|---:|---:|
| 0 ms | 91.5 / 42.8 / 25.9 / 18.1 / 14.7% | 0% | 0 m |
| 50 ms | 99.1 / 82.7 / 65.3 / 32.5 / 20.5% | 0.5% | 0.77 m |
| 100 ms | 99.1 / 94.7 / 87.9 / 66.9 / 37.0% | 5.0% | 1.71 m |
| 150 ms | 99.1 / 94.7 / 87.4 / 80.7 / 58.7% | 8.8% | 2.61 m |

The table was measured with the faster movement of 2026. With the movement of January 2027, 100 ms hit 99.4 / 97.3 / 93.1 / 77.0 / 51.8%.

At **250 ms RTT**, shortening forecasts from 150 to 100 ms cut false pictures from **21.8% to 9.6%**. Mixed hits fell from **58.7% to 37.0%** and tracking from **49 to 5 of 53**. With the previous speed limit, hits fell from 45.9% to 31.8% and tracking from 49 to 3 of 53.

Through 150 ms RTT tracking scored 53/53. At 150 ms a corner death followed cover by 100 ms on the host and 167 ms on screen.

`node --test "tests/net/*.test.ts"` covers 2–8 players, jitter, 10% loss, duplication, reordering and drift. After paired 200–2,000 ms uplink stalls, fresh controls resumed within 217 ms at 20 and 60 fps. Uninterrupted movement at 0 and 100 ms needed zero corrections per minute. Ten-second averages exclude transport headers.

| Map | Players | Mean / peak bytes | Down / up kB/s per seat | Biggest correction |
|---|---:|---:|---:|---:|
| Sluice | 7 | 62 / 152 | 3.69 / 2.28 | 0.15 m |
| Heliostat | 8 | 65 / 306 | 3.87 / 3.40 | 0.58 m |

Three yard trials with eight runners and 60 projectiles averaged 0.168–0.174 ms per authority step and peaked at 1.056 ms.
