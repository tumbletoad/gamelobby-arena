# Playing across a network

The host runs the map and all eight possible runners at 120 Hz. The lobby identifies each sender and supplies round-trip time (RTT). Guests send controls only. The authority decides movement, equipment, collisions, damage, points and results. A guest can automate aim, delay packets or exploit information already delivered. A modified host can see everything, alter the simulation and falsify results.

## Input and recovery

Each step takes the aim and buttons recorded up to that instant. Up to 60 datagrams per second carry consecutive commands, repeating recent input within a 12-command, 120-byte limit. The receiver checks the whole packet, including length, padding, pitch, tool, movement and acknowledged history. A burst allowance of 12 refills at 90 packets/s.

Commands have one use and at most one runs per world step. The queue accepts at most 24 steps ahead. Its cushion grows with jitter up to six steps. The authority nudges the sender’s command clock between −6% and +4.5% to refill or drain it, following the pacing approach in [Overwatch](https://www.youtube.com/watch?v=W3aieHjyNvw) and [Rocket League](https://media.gdcvault.com/gdc2018/presentations/Cone_Jared_It_Is_Rocket.pdf). Lost actions get three steps to arrive. Weapons release immediately on gaps. Movement can coast for 50 ms.

Half a second without fresh input, a reconnect or a stalled event backlog starts a fresh stream with a full snapshot. Old effects expire together. Disconnect drops controls and leaves the body vulnerable until death. Returning grants no healing.

## What arrives

The host updates even and odd seats on alternate steps. Each gets 60 snapshots/s, bit-packed against its latest acknowledged snapshot, as in [Quake III](https://github.com/id-Software/Quake-III-Arena/blob/master/code/server/sv_snapshot.c). The local runner retains simulation precision. Others have public poses only. Snapshots include rules, phase, points, tallies, item timers and projectiles. Above the 1,376-byte budget, local and nearby projectiles take priority. Event serials repeat until a snapshot acknowledgement or its 32-bit history confirms delivery. Clients suppress repeats even when they arrive out of order.

Following [Riot’s visibility work](https://www.riotgames.com/en/news/demolishing-wallhacks-valorants-fog-war), the host tests the head, feet, chest and sides in all directions, then projects both players along their velocities up to RTT plus 50 ms, capped at 250 ms and clipped by walls. Footsteps reach 28 m, equipment sounds 34–36 m and weapon sounds 62 m. A rivet attached to a hidden opponent disappears too. A scripted corner crossing at 120 ms RTT gave 27 steps of warning and zero late samples. Sudden turns can still defeat the forecast.

## Drawing and shooting

The client restores the acknowledged state, replays pending commands through shared rules and physics, then samples a disposable partial step. Sequence, kind and fragment index connect predicted shots to confirmations. Hits require confirmation. Picture corrections fade over 80 ms. Large corrections and restarts snap. Aim stays local.

Other runners interpolate with a jitter allowance. Near the rewind cap the client spends that allowance first and can extrapolate up to 25 ms against walls. The last displayed time travels in 1/256 steps. Unlike [CS2’s sub-tick model](https://www.counter-strike.net/cs2), actions still execute at 120 Hz. The host constrains the requested time by measured RTT, bounded queue delay and a two-step tolerance. Time cannot reverse. Hitscan and Ram sample historical runners up to 150 ms back, against present cover.

[Bernier’s paper](https://www.gamedevs.org/uploads/latency-compensation-in-client-server-protocols.pdf) and [Halo Reach](https://slidetodoc.com/i-shot-you-first-gameplay-networking-in-halo/) illustrate the timing tradeoff. Projectiles launch on the authority’s current step. Both local and received flights advance through the local prediction interval so dodges and returns use the local movement clock. The host never advances a new shot through a defender’s reaction time to compensate the shooter.

## Measurements

Run `node --test "tests/net/*.test.ts"`. Seeded 2–8 player matches include 0–250 ms RTT, ±14 ms jitter, 10% loss, duplication, reordering, one-second stalls, clock drift and a 20 fps display. Ten-second payload averages per client exclude transport headers.

| Map | Players | Mean / peak bytes | Down / up kB/s | Biggest correction |
|---|---:|---:|---:|---:|
| Sluice | 7 | 64 / 162 | 3.84 / 2.32 | 0.15 m |
| Heliostat | 8 | 94 / 605 | 5.62 / 3.79 | 0.26 m |

Uninterrupted movement at 0 and 100 ms RTT produced zero corrections per minute. A forced 0.75 m displacement cleared in 83 ms. A tracking drill aimed at the last displayed torso. A separate corner shot measured death after cover on the host and a 50 ms RTT defender’s screen.

| Shooter RTT, ms | Tracking hits | Host / screen delay, ms |
|---:|---:|---:|
| 0 | 53/53 | 0 / 67 |
| 50 | 53/53 | 50 / 117 |
| 100 | 53/53 | 92 / 167 |
| 150 | 53/53 | 117 / 183 |
| 250 | 3/53 | Miss |

`node tests/net/benchmark.ts 5 --check` times eight human slots and about 33 projectiles, including snapshot output. Five alternating trials per map each measured 1,200 steps after 720 warmup steps on a shared Windows PC with Node 22.19. All trials met the 0.6 ms mean target. The **2 ms maximum failed**.

| Map | Median mean (range), ms | Median p99, ms | Worst, ms |
|---|---:|---:|---:|
| Sluice | 0.366 (0.358–0.439) | 1.398 | 3.025 |
| Heliostat | 0.492 (0.442–0.527) | 1.641 | 3.866 |
