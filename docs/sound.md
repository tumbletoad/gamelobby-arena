# Hearing Arena

A runner crosses a grate above you. The studs touch twice. The hollow bars keep ringing after the foot leaves. You can follow the runner by the next footfall even when a wall takes the treble away.

## The works

Everything has weight. Concrete crumbles, tile squeaks, stone chips and iron rings. A boot on sand pushes grains ahead of the toe. Water traps bubbles that rise in pitch as they shrink. The same pressure cylinders drive the tools, armour and machines.

Sluice has three pumps. Their pilot pipes sound at 734, 842 and 961 Hz. One stroke means idle. Ember adds a quick second stroke. Tide answers with two late strokes. A closing valve rings out across the map. A chamber fills with spray or drains with a low gulp. Three blasts warn of a flood.

In Heliostat, follow the slow beat between 426 and 427.25 Hz. It travels with the light. The hum rises under a single holder and drops when contested. Frame ratchets follow the moving mirrors. Rising air marks the vents. Small ticks of hot metal carry through the kiln.

## The first 50 milliseconds

| Tool | First contact | Second action |
| --- | --- | --- |
| Riveter | Piston crack, then a smaller catch about 19 ms later | Lower strike with a hot, sustained hiss |
| Breaker | Nine staggered fractures over one heavy pressure front | A single ringing puck |
| Arc | Bright rising discharge that feeds the beam | Downward sweep and a ratchet as the tether bites |
| Piledriver | Deep cylinder stroke followed by exhaust | Short firing pin as the slug bursts |
| Plumbline | Tight treble crack with a delayed low report | Two quiet lens stops |
| Ram | Air first, contact about 22 ms later | Stone fractures, a chest plate buckles, a returned projectile climbs, a wheel spins |

## Danger and relief

At 30 shield or less the seal gasps twice per breath. A rupture drops through the register and scatters glass. The gasps stop. Four quiet seconds let you listen for pursuit. Refill draws air for 1.6 seconds and latches shut. Damage cuts it short.

The attacker hears one confirmation for a volley. Pitch steps up at 25 and 60 damage. A head hit has a second bright tap. An elimination opens with a heavy catch and two higher strikes. A pickup closes downward. Its return opens upward.

The countdown is a single brass strike. Two strokes release the runners. Three mark the last minute. Short rising and falling pairs report a lead change. At the end, the same castings ring longer. A win opens upward, a loss settles into the floor, and a draw returns to its starting pitch.

## What survives a fight

| Priority, highest first | Audible detail | Voice caps |
| --- | --- | --- |
| Shield, confirmation, machine change | 1.2–1.46 kHz seal, short bright confirmations, 760–920 Hz centre valve | 4, 3, 4 |
| Movement, flight, injury | 3.1–4.2 kHz stud over a low heel, Doppler, armour | 8, 5, 5 |
| Score, items, body | Brass intervals and close mechanical detail | 2, 4, 3 |
| Tools, blast | Weight below 500 Hz and a short broadband attack | 9, 4 |
| Machinery, impacts, handling, background | Rhythm and place between shots | 7, 6, 4, 4 |

The [mixer](../src/audio/mix.ts) ranks up to 32 voices by priority, distance and proximity to the listener. A nearby footfall opens a 74 ms gap around 3.57 kHz in competing sounds. Threats duck gunfire and ambience. Aim for −18 to −15 LUFS integrated in the fight drill, below −2 dB true peak. Keep at least 3 dB of separation in the stronger ear across the marked contacts.

Use headphones for HRTF. Speakers use equal-power panning. A wall filters the direct path. The hall and culvert share two stereo reverbs with early reflections from modelled path lengths. Native nodes work without a worklet script or a network request.

## Production and checks

All recordings are original synthesis. [The recipes](../tools/sound/build.mjs) use seeded noise, resonant modes, grains and pressure envelopes. Each package carries mono 48 kHz Opus banks with a time index. The [event adapter](../src/audio/events.ts) handles runners and projectiles. Each map handles its own machine.

Run from the root with Node 22.19 or later, FFmpeg with libopus and the project dependencies. The browser check uses installed Chrome, Edge and Playwright Firefox. Set `ARENA_FIREFOX` for another compatible Firefox executable. Select one browser by appending `chrome`, `msedge` or `firefox`.

```sh
node tools/heavy.mjs --light 2 -- node tools/sound/build.mjs
node --test "tests/audio/*.test.ts"
node tools/heavy.mjs 3 -- node tests/audio/check.mjs
```

Chrome writes the eight-runner render, spectrograms and measurements under `.audit/sound/`. Muted repeats preserve source timing and ducking. Subtracting each from the full mix estimates that cue's contribution. These are band-energy checks. A listener still has to judge timbre and front-to-back localisation.

## Design references

The sound language draws on [O'Donnell and Weinland's Halo postmortem](https://www.gdcvault.com/play/350/Audio-Post-Mortem-HALO), [material interactions](https://www.gdcvault.com/play/1012708/Materials-vs-Audio-Object-Interaction), [Quake III footfalls](https://github.com/id-Software/Quake-III-Arena/blob/master/code/cgame/cg_event.c), [Quake Live feedback](https://www.plusforward.net/multipage/?page=5&pid=103685) and [Unreal Tournament's mechanical palette](https://designingsound.org/2010/11/30/jamey-scott-special-unreal-tournament-exclusive-interview/).

[Overwatch's threat mix](https://media.gdcvault.com/gdc2016/Presentations/Lawlor_Neumann_Overwatch_Play_by_Sound.pdf), [Valorant's separation of HRTF and occlusion](https://playvalorant.com/en-us/news/dev/ask-valorant-apr-12/), [Counter-Strike's headphone mode](https://blog.counter-strike.net/2016/12/17260/) and [Web Audio processing costs](https://padenot.github.io/web-audio-perf/) informed the mixer.
