# Arena

An arena shooter for 2–8 friends in [GameLobby](https://github.com/tumbletoad/gamelobby). Play free-for-all or split into two teams. The first player or team to 12 eliminations wins. A round lasts at most five minutes.

## Run locally

Use Node.js 22.19 or later, npm, and a desktop browser with WebGL 2. Check out `gamelobby` and `gamelobby-arena` as sibling directories. Start in `gamelobby-arena`.

```sh
npm ci
npm test
npm run build
cd ../gamelobby
npm ci
npm run build
npm start
```

Open the address printed by GameLobby. Create a party and open the invitation in a second browser window. Join under a different name. The host can then launch Arena. A localhost invitation works only on the same machine.

After changing game code, rebuild Arena first. Then rebuild and restart GameLobby. It copies `dist/index.html` and `dist/game.js` into its own build. Arena needs the lobby to start a match.

## Play on Summit

Click inside the arena to capture the mouse. You can aim during the three-second countdown. Keep the host tab active during play. Background tabs can slow the simulation.

| Control | Action |
| --- | --- |
| Mouse | Aim |
| Left button | Fire. Hold for repeated shots. |
| W, A, S, D | Move |
| Space | Jump. Hold to jump again on landing. |
| Shift | Spend a dash in the direction of travel, or forward while standing still. |
| Tab | Hold to see scores. |
| Minus, Plus | Adjust mouse sensitivity for this round. |
| M | Toggle sound for this round. |
| Esc | Release the mouse. |

Everyone starts with a pulse rifle, 100 health, and 100 shield. Use the three-second countdown to aim. You get 1.2 seconds of protection at the start and on each respawn. Firing ends it early. The shield starts recharging after three seconds without damage. Aim for the head once the shield breaks. Health resets on respawn.

Jump onto the low platform in the middle to pick up rockets. Lead moving targets. A blast at your feet can launch you upward at the cost of some shield or health. Use the yellow-edged steps to reach the side galleries. The rail rifle is on the gallery by wall 03. Look for green chevrons to collect a dash.

| Pickup | Supply | Time to return |
| --- | --- | --- |
| Rocket launcher | 5 shots | 23 seconds |
| Rail rifle | 8 shots | 18 seconds |
| Dash | 1 charge | 12 seconds |

A weapon pickup replaces your current weapon. When the last shot is gone, the pulse rifle returns. Shots pass through teammates.

## Check multiplayer

After building both projects, run `npm run test:browser` in `gamelobby` with Chrome installed. To check a duel manually, launch with two players on opposing teams. Click to capture the mouse. Without moving the mouse, hold fire until the opponent falls. Check that the same point appears on both screens. Wait for the opponent to respawn. Return to the room and launch a free-for-all.

The host simulates movement, hits, and pickups. Other players send controls through the GameLobby SDK. Arena predicts local movement and reconciles it with host snapshots. The host can influence match outcomes. Choose someone you trust.

## Credits

The map, robots, weapons, textures, and synthesized sound effects are original to Arena. The build bundles [Three.js](https://threejs.org/) and the GameLobby SDK. Both use the MIT license. See [LICENSE](LICENSE) and the [design vision](VISION.md).
