# Playing across a network

The host runs the map and up to eight runners at 120 Hz. The lobby identifies each sender and supplies round-trip time (RTT). Guests send controls. The authority decides movement, equipment, collisions, damage, points and results. Guests can automate aim, delay packets or exploit information already delivered. A modified host can see everything, alter the simulation and falsify results.

## Input and recovery

At most 60 datagrams per second carry step-specific aim, buttons and redundant input within 12 commands and 120 bytes. The host checks length, padding, pitch, tool, movement and acknowledged history. A burst allowance of 12 refills at 90 packets/s.

One command runs per step, once. The queue accepts 24 steps ahead and cushions jitter by up to six steps. The host adjusts the sender’s command clock between −6% and +4.5% to refill or drain it, following [Overwatch](https://www.youtube.com/watch?v=W3aieHjyNvw) and [Rocket League](https://media.gdcvault.com/gdc2018/presentations/Cone_Jared_It_Is_Rocket.pdf). Lost actions get three steps to arrive. Weapons release immediately on gaps. Movement can coast for 50 ms.

Half a second without input, a reconnect or stalled events restart the stream with a full snapshot. Disconnect drops controls and leaves the body vulnerable. Returning grants no healing.

## What arrives

Even and odd seats update on alternate steps. Each gets 60 snapshots/s, bit-packed against its latest acknowledged snapshot, as in [Quake III](https://github.com/id-Software/Quake-III-Arena/blob/master/code/server/sv_snapshot.c). The local runner retains simulation precision. Others have public poses only. Snapshots include rules, phase, points, tallies, visible items and visible projectiles. Within 1,376 bytes, local and nearby projectiles take priority. Event serials repeat until a snapshot acknowledgement or its 32-bit history confirms delivery. Clients suppress repeats even out of order.

Both ends check map limits on load. Up to 256 announcement names travel by index. Undeclared names stay local. Timers and rule fields share 88 slots.

Following [Riot’s visibility work](https://www.riotgames.com/en/news/demolishing-wallhacks-valorants-fog-war), the host tests the head, feet, chest and sides, then projects both players for RTT plus 50 ms, capped at 250 ms and clipped by walls. At 250 ms RTT the test crossing became eligible 242 ms before its first visible edge. After transit a modified client could see 117 ms ahead. Losing the first packet left 100 ms. Sudden turns can defeat this forecast.

Hidden sounds carry an anonymous sound ID, one of 16 bearings, an 8 m distance band and a height band. Footsteps reach 28 m. Seeing a runner resets their hidden stride. Hidden item waits use −1 and cannot trigger predicted pickups.

## Drawing and shooting

On a fresh snapshot the client restores the acknowledged state and replays pending commands through shared rules and physics. Between arrivals it keeps that prediction. A scratch simulation supplies the fractional step. Command sequence, kind and fragment index connect launches to confirmations. Visible Ram contacts predict recoil. Damage needs confirmation. Corrections fade over 80–150 ms on screen. Shots use simulation positions. Aim stays local.

Other runners interpolate with a jitter allowance. As latency or frame duration rises, playback spends that allowance, then projects up to 150 ms using recent acceleration, gravity and wall contacts. A reversal can fool it. Commands carry the last displayed time in 1/256 steps. Actions still execute at 120 Hz, distinct from [CS2’s sub-tick model](https://www.counter-strike.net/cs2). The host bounds each view to its first arrival time minus measured RTT and zero to four steps. Duplicates and later commands cannot extend it. Time cannot reverse. Hitscan and Ram sample historical runners up to 150 ms back, against present cover.

[Bernier](https://www.gamedevs.org/uploads/latency-compensation-in-client-server-protocols.pdf) and [Halo Reach](https://slidetodoc.com/i-shot-you-first-gameplay-networking-in-halo/) illustrate the timing tradeoff. Projectiles launch on the current authority step without retroactive travel. Local and received flights advance alongside predicted movement, keeping dodges and returns on one clock.

## Measurements

`node --test "tests/net/*.test.ts"` covers 2–8 players, 0–250 ms RTT, ±14 ms jitter, 10% loss, duplication, reordering, one-second stalls, clock drift and a 20 fps display. Ten-second averages exclude transport headers.

| Map | Players | Mean / peak bytes | Down / up kB/s per seat | Biggest correction |
|---|---:|---:|---:|---:|
| Sluice | 7 | 63 / 163 | 3.80 / 2.32 | 0.15 m |
| Heliostat | 8 | 72 / 254 | 4.29 / 3.88 | 0.57 m |

Uninterrupted movement at 0 and 100 ms RTT produced zero corrections per minute. A 0.75 m displacement cleared in 83 ms. Tracking aimed at the last displayed torso at 60 fps. Cover deaths include the host delay and what a 50 ms RTT defender saw. Prediction and delivery can push the latter beyond 150 ms.

| Shooter RTT, ms | Tracking hits | Host / screen delay, ms |
|---:|---:|---:|
| 0 | 53/53 | 0 / 67 |
| 50 | 53/53 | 50 / 117 |
| 100 | 53/53 | 92 / 167 |
| 150 | 53/53 | 100 / 167 |
| 250 | 49/53 | 100 / 167 |

`tests/net/benchmark.ts` used eight human slots and about 33 projectiles. Five quiet trials per map each measured 1,200 steps after 720 warmup steps on Windows with Node 22.19, before the final shoulder clearance fix. Allocations and scheduling still affect peaks.

| Map | Median mean (range), ms | Median p99, ms | Worst, ms |
|---|---:|---:|---:|
| Sluice | 0.226 (0.215–0.279) | 0.470 | 0.998 |
| Heliostat | 0.472 (0.464–0.496) | 0.794 | 1.238 |
