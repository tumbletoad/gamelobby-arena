# Playing across a network

The host simulates eight runners at 120 Hz. The lobby identifies senders and measures round-trip time (RTT). Guests send controls. They cannot assign positions, hits, equipment or scores. They can automate aim, delay packets or exploit delivered information. A modified host can see everything, change the rules and falsify results.

## Input and recovery

Clients send up to 60 packets/s, each carrying aim and buttons for up to 12 steps including repeats. The host checks length, padding, controls and snapshot acknowledgements. A 12-packet burst allowance refills at 90/s.

One command runs per step, once. Following [Overwatch](https://www.youtube.com/watch?v=W3aieHjyNvw) and [Rocket League](https://media.gdcvault.com/gdc2018/presentations/Cone_Jared_It_Is_Rocket.pdf), the host cushions up to six steps of jitter and adjusts the input clock by −6% to +4.5%. Gaps release weapons immediately. Movement coasts for up to 50 ms.

The normal queue spans 24 steps. After a stall the authority accepts up to 60 outstanding commands, retaining the newest eight from the returning burst. Half a second of silence, stalled events or reconnection starts a fresh stream with a full snapshot. Every reset rearms that timeout. Disconnect leaves the body vulnerable. Returning grants no healing.

## What arrives

Alternating seats receive 60 snapshots/s against acknowledged history, following [Quake III](https://github.com/id-Software/Quake-III-Arena/blob/master/code/server/sv_snapshot.c). Each contains complete local state, public poses, rules, phase, points, tallies and visible items. Local and nearby projectiles take priority within 1,376 bytes. Events repeat until acknowledged and play once.

Following [Riot’s visibility work](https://www.riotgames.com/en/news/demolishing-wallhacks-valorants-fog-war), the host tests head, feet, chest and sides. It projects both players for RTT plus 50 ms, capped at 250 ms, stopping at walls. At 250 ms RTT a modified client could detect a crossing 117 ms early, or 100 ms early after losing one packet.

Hidden sounds carry anonymous cues with 16 bearings, 8 m distance bands and coarse height. Footsteps reach 28 m. Hidden pickups cannot be predicted. Hidden combat totals except kills and deaths wait for visibility or round end. Each listener gets independent projectile IDs.

## Drawing and shooting

The client replays pending commands through shared physics. A scratch simulation draws the fractional step. Corrections fade over 80–150 ms on screen. Aim stays local.

Remote poses interpolate with a jitter allowance. Under latency pressure, playback spends that allowance, then projects up to **100 ms** using acceleration, gravity and wall contacts. A hidden torso cannot forecast a peek. Corrections follow measured speed with bounded catch-up.

Commands carry displayed time in 1/256 steps. Actions resolve at 120 Hz, distinct from [CS2’s sub-tick model](https://www.counter-strike.net/cs2). The host bounds each view to first arrival minus measured RTT and zero to four steps. The acknowledged snapshot’s age plus two steps limits that RTT estimate. Hitscan and Ram sample runners up to **150 ms** back against current cover.

[Bernier](https://www.gamedevs.org/uploads/latency-compensation-in-client-server-protocols.pdf) and [Halo Reach](https://slidetodoc.com/i-shot-you-first-gameplay-networking-in-halo/) illustrate the timing tradeoff. Projectiles start on the current authority step. Prediction matches flights by command and fragment index. A shooter’s slug or puck waits visually at a visible body until confirmation or denial. Only confirmed hits count. The shield-breaking hit identifies its attacker.

Respawning takes at least 19 steps and clears pose history. Held attacks need a release and fresh press. Protected runners take no contact or impulse.

## Measurements

`tests/net/mix.ts` aims at displayed torsos at 20 and 60 fps across three seeds. Trials mix steady strafing, turns every 250–600 ms, peeks, jumps and Rams. Rifle damage and push are disabled. False pictures count torso rays missing the body at displayed time. Excess measures maximum frame displacement beyond real motion.

| Forecast | Hit rate at 100 / 150 / 180 / 210 / 250 ms RTT | False pictures | Excess |
|---|---|---:|---:|
| 0 ms | 91.5 / 42.8 / 25.9 / 18.1 / 14.7% | 0% | 0 m |
| 50 ms | 96.8 / 76.0 / 61.3 / 31.4 / 20.4% | 5.2% | 0.55 m |
| 100 ms | 96.8 / 85.9 / 79.4 / 59.4 / 31.8% | 11.4% | 0.69 m |
| 150 ms | 96.8 / 85.9 / 79.3 / 68.2 / 45.9% | 17.6% | 0.70 m |

At **250 ms RTT**, shortening the forecast to 100 ms cut false pictures from **40.6% to 18.7%**. Mixed hits fell from **45.9% to 31.8%**. The tracking drill fell from **49 to 3 hits out of 53**. Through 150 ms RTT tracking still scored 53/53. A corner death there followed cover by 100 ms on the host and 167 ms on the defender’s screen.

`node --test "tests/net/*.test.ts"` covers 2–8 players, jitter, 10% loss, duplication, reordering and drift. After paired 200–2,000 ms uplink stalls, fresh controls resumed within 217 ms at 20 and 60 fps. Uninterrupted movement at 0 and 100 ms needed zero corrections per minute. Ten-second averages exclude transport headers.

| Map | Players | Mean / peak bytes | Down / up kB/s per seat | Biggest correction |
|---|---:|---:|---:|---:|
| Sluice | 7 | 62 / 152 | 3.69 / 2.28 | 0.15 m |
| Heliostat | 8 | 67 / 294 | 4.02 / 3.38 | 0.59 m |

Three yard trials with eight runners and 60 projectiles averaged 0.168–0.174 ms per authority step and peaked at 1.056 ms.
