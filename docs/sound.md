# Hearing Arena

A runner crosses a grate above you. The studs touch twice. The hollow bars keep ringing after the foot leaves. You can follow the runner by the next footfall even when a wall takes the treble away.

## The works

Everything has weight. Concrete crumbles, tile squeaks, stone chips and iron rings. A boot on sand pushes grains ahead of the toe. The heel loads the sole before it drags. Your own left and right steps differ slightly in pressure and stride. The first plunge lands with a broad slap. Repeated entries displace less spray. Beneath the surface, bubbles rise in pitch as they shrink. Water runs off steel at the culverts.

Sluice has three pumps. Their pilot pipes sound at 734, 842 and 961 Hz. One stroke means idle. Ember adds a quick second stroke. Tide answers with two late strokes. A closing valve rings out across the map. Each surge speeds up the pumps and adds a faster drive beneath them until the flood ends. Three blasts warn of a flood at half, three quarters and nine tenths full. Both teams hear the same pressure front as the chamber fills. The winner's horn opens a second reed. The loser's reed chokes and sags. Water runs back through the countdown.

On the flooded side, two catches let go high above the sea. The Storm Gate runs out its chains faster and faster until the first edge strikes stone. The leaf rebounds once. Spray falls back through the guides. The winches draw it up softly during the countdown. On the final flood the gate stays down.

In Heliostat, follow the slow beat between 426 and 427.25 Hz. The hum drops in pitch as the light descends from the dish. One warm pulse tells everyone that scoring has opened. Later arrivals strike three times at the new station. The hum rises under a single holder and drops when contested. A falling holder releases the shutter in one breath. Everyone hears it settle back to the free light's hum. The catch clicks where the holder fell. Frame ratchets follow the moving mirrors. Rising air marks the vents. Small ticks of hot metal carry through the kiln.

In Counterweight, one heavy tooth at 307 Hz means Ember has turned the winch. Two quick teeth at 453 Hz mean Tide. The same castings ring as weights drop away. The rope takes the load a quarter second after the Ram. The climbing chain runs higher than the descending one, then the winch seats as the decks stop.

A strained creak gives up to eight seconds of warning. The wheel lets go overhead. Water rises three seconds later, then quiets as it comes to a stop. Three close blows mark the last stand. Listen for a high click when your crew takes the bridge, a low double knock when the other crew takes it, and one damped tap when neither holds it.

## The first 50 milliseconds

| Tool | First contact | Second action |
| --- | --- | --- |
| Riveter | Piston crack, then a damped catch 13–24 ms later | Lower strike with a hot, sustained hiss |
| Breaker | Nine staggered fractures over one heavy pressure front | A single ringing puck |
| Arc | Dry crackle that feeds a continuous beam | Downward sweep and a ratchet as the tether bites |
| Piledriver | Deep cylinder stroke followed by exhaust | Short firing pin as the slug bursts |
| Plumbline | Tight treble crack with a delayed low report | Two quiet lens stops |
| Ram | Air first, contact about 22 ms later | Stone fractures, a chest plate buckles, a returned projectile climbs, a wheel spins |

## Danger and relief

At 30 shield or less the seal gasps twice per breath. A rupture drops through the register and scatters glass. The gasps stop. Four quiet seconds let you listen for pursuit. Refill draws air for 1.6 seconds and latches shut. Damage cuts it short.

The attacker hears one confirmation for a volley. Pitch steps up at 25 and 60 damage. A head hit has a second bright tap. A low hammer confirms a kill. Each quick follow-up increases its pitch and weight up to the sixth kill. A trick changes what the hammer strikes. Its one short accent stays below the next hit. The held Breaker, Piledriver and Plumbline seat their catches after 0.95, 1.15 and 1.8 seconds. Their last 100 ms of travel follow the runner's ready counter. Switching away or running out of ammunition suppresses the warning.

Repeated hits soften on the same runner. The last impact under a shield rupture gives way to breaking glass. A charge tumbling on the ground loses weight on quick rebounds. Its first bounce and burst keep their full level. Wind and runoff resume partway through their cycles after combat takes their voices.

The starting gate takes up slack each second, then releases with an exhaust rush. Three strokes mark the last minute. Short rising and falling pairs report a lead change. At the end, the same castings ring longer. On a win a high reed opens 79 ms after the gate hits. The three rising blows reach their top note in just over half a second. A loss settles into the floor. A draw returns to its starting pitch.

## What survives a fight

| Priority, highest first | Audible detail | Voice caps |
| --- | --- | --- |
| Shield, confirmation, machine change | 1.2–1.46 kHz seal, short bright confirmations, 760–920 Hz centre valve | 4, 3, 4 |
| Movement, flight, injury | 3.1–4.2 kHz stud over a low heel, Doppler, armour | 8, 5, 5 |
| Score, items, body | Brass intervals and close mechanical detail | 2, 4, 3 |
| Tools, blast | Weight below 500 Hz and a short broadband attack | 9, 4 |
| Machinery, impacts, handling, background | Rhythm and place between shots | 7, 6, 4, 4 |

The [mixer](../src/audio/mix.ts) ranks up to 32 voices by priority, distance and proximity to the listener. A nearby footfall opens a 74 ms gap around 3.57 kHz in competing sounds. Threats duck gunfire and ambience. Aim for −18 to −15 LUFS integrated in the fight drill, below −2 dB true peak. Keep at least 3 dB of separation in the stronger ear across the marked contacts.

Use headphones for HRTF. Speakers use equal-power panning. The hall and culvert share two stereo reverbs with early reflections from modelled path lengths. Native nodes work without a worklet script or a network request.

Behind a wall, the host sends an anonymous sound on one of 16 bearings, in 8 m distance bands. The mixer keeps that cue muffled even when the rounded point falls in the open. Footsteps retain more upper frequencies than gunfire. For 220 ms after nearby fire, a hidden step within 16 m recovers 3 dB and the wall filter opens by 900 Hz, up to 3.44 kHz. The outermost partial band fades without falling silent.

On a reveal the visible stride starts afresh. For 90 ms the mixer rejects an overlapping footfall from the other path within 6 m. That can merge two nearby runners at the same instant. Friendly boots are quieter. Own landings are 2.85 dB quieter than a nearby runner's at the same impact speed.

## Production and checks

All recordings are original synthesis. [The recipes](../tools/sound/build.mjs) use seeded noise, resonant modes, grains and pressure envelopes. Each package carries mono 48 kHz Opus banks with a time index. The [event adapter](../src/audio/events.ts) handles runners and projectiles. Each map handles its own machine.

Run from the root with Node 22.19 or later, FFmpeg with libopus and the project dependencies. The browser check uses installed Chrome, Edge and Playwright Firefox. Set `ARENA_FIREFOX` for another compatible Firefox executable. Select one browser by appending `chrome`, `msedge` or `firefox`.

The game calls `createAudio`. A missing or refused device returns `silent`. GameLobby verifies file digests. The asset tests check the Ogg streams and cue ranges. Missing files, invalid indexes and cues outside a decoded buffer reject `ready` and stop startup. If the browser refuses a valid file, the other files still play. The mouse prompt tells the player when sound is missing. The console names the file and reason. The engine closes its device on disposal or a failed load. A supplied context stays with its caller.

The loader requests every file as soon as its index arrives. Two decoders work on the core bank while the map decodes alongside it. Each file can start decoding as soon as it passes validation. A bank has 30 seconds from the first decode. After a long frame the timer gives queued replies another turn. Late results never enter the mix. In the handoff check, Chrome and Edge replay the same footfall as the runner becomes visible 50 ms later. Firefox lacks offline suspension, so its check sends both reports at the same instant, then a different runner farther away.

```sh
node tools/heavy.mjs --light 2 -- node tools/sound/build.mjs
node --test "tests/audio/*.test.ts" tests/client/silent.test.ts
node tools/heavy.mjs 3 -- node tests/audio/check.mjs
```

Chrome writes the eight-runner render, spectrograms and measurements under `.audit/sound/`. Muted repeats preserve source timing and ducking. Subtracting each from the full mix estimates that cue's contribution. These are band-energy checks. A listener still has to judge timbre and front-to-back localisation.

For the longer check, run [capture.ts](../tests/audio/capture.ts) on the simulation machine with the map's navigation present. The capture follows seat zero through seconds 15–75 of an eight-bot match, with host visibility checks at 60 Hz and pictures at 30 Hz. It omits network jitter, prediction and spectator camera changes.

| Map | Capture arguments | Save stdout to | Render command |
|---|---|---|---|
| Sluice | None | `.audit/sound/match.b64` | `node tools/heavy.mjs 4 -- node tests/audio/compare.mjs` |
| Heliostat | `heliostat` | `.audit/sound/heliostat.b64` | `node tools/heavy.mjs 4 -- node tests/audio/compare.mjs sun . heliostat` |

The test bundle meters each group before the output ceiling through a parallel copy of the same mixer. The report compares each group's attack with everything else in the same frequency band, in the stronger ear. Nearby simultaneous members of one group count together. Heliostat has a separate twelve-second replay with time, score and overtime warnings added over the fight. These scripted warnings leave the measured minute untouched.

For a complete match, pass the map ID and `whole` to the capture. Save the result as `.audit/sound/whole-<map>.b64` and run `node tools/heavy.mjs --light 6 -- node tests/audio/compare.mjs long-<map> . whole-<map>`. Sluice uses fast flow, three floods and five minutes. Heliostat uses 120 points and four minutes. The mixer runs continuously through the results. The report includes 400 ms and three-second loudness windows sampled every 100 ms, true peak, and separate groups for visible enemy contacts, hidden contacts, charge bursts and local shield warnings.

Run `node tools/heavy.mjs --light 3 -- node tests/audio/compare.mjs works . machines` for the Storm Gate and Counterweight clips. The gate plays with four nearby footfalls at each position. The window is a deliberate 40 m obstruction test. The actual hall stands 96 m from the gate.

Run `node tools/heavy.mjs --light 2 -- node tests/audio/compare.mjs dish . whole-heliostat opening` for the first 14 seconds of a full Heliostat capture. The dish measurement compares the first landing with the rest of the fight around 426 Hz.

## Design references

The sound language draws on [O'Donnell and Weinland's Halo postmortem](https://www.gdcvault.com/play/350/Audio-Post-Mortem-HALO), [material interactions](https://www.gdcvault.com/play/1012708/Materials-vs-Audio-Object-Interaction), [Quake III footfalls](https://github.com/id-Software/Quake-III-Arena/blob/master/code/cgame/cg_event.c), [Quake Live feedback](https://www.plusforward.net/multipage/?page=5&pid=103685) and [Unreal Tournament's mechanical palette](https://designingsound.org/2010/11/30/jamey-scott-special-unreal-tournament-exclusive-interview/).

[Overwatch's threat mix](https://media.gdcvault.com/gdc2016/Presentations/Lawlor_Neumann_Overwatch_Play_by_Sound.pdf), [Valorant's separation of HRTF and occlusion](https://playvalorant.com/en-us/news/dev/ask-valorant-apr-12/), [Counter-Strike's headphone mode](https://blog.counter-strike.net/2016/12/17260/) and [Web Audio processing costs](https://padenot.github.io/web-audio-perf/) informed the mixer.
