// The screen of a machine room: thin rules, engraved numerals, nothing in the middle.
export const style = `
.hud { position: absolute; inset: 0; margin: 0 auto; max-width: 190vh; font: 500 clamp(12px, 1.55vh, 26px)/1.15 Bahnschrift, "DIN Alternate", "Roboto Condensed", "Arial Narrow", system-ui, sans-serif;
  font-stretch: 88%; font-variant-numeric: tabular-nums; color: #f6f2ea; text-shadow: 0 0 .22em rgba(8,12,14,.85), 0 .06em .08em rgba(8,12,14,.7); }
.hud > * { position: absolute; }
.hud .hidden { visibility: hidden; opacity: 0 }
.hud .aim { left: 50%; top: 50%; width: 9em; height: 9em; margin: -4.5em; overflow: visible }
.hud .aim * { fill: none; vector-effect: non-scaling-stroke }
.hud .cross { stroke: var(--cross); stroke-width: 2; }
.hud .cross .dot { fill: var(--cross); stroke: none }
.hud .edge { stroke: rgba(6,9,10,.75); stroke-width: 4 }
.hud .mark { stroke: #fff; stroke-width: 2.5; opacity: 0 }
.hud .ramming { stroke: #ffd02e; stroke-width: 3; opacity: 0; transition: opacity .25s }
.hud .ramming.wait { opacity: .9; transition: none }
.hud .hurt { left: 50%; top: 50%; width: 0; height: 0 }
.hud .hurt i { position: absolute; left: -11em; top: -11em; width: 22em; height: 22em; border-radius: 50%;
  background: conic-gradient(from -17deg, transparent 0, #ff5038 9deg, #ff8466 17deg, #ff5038 25deg, transparent 34deg);
  -webkit-mask: radial-gradient(closest-side, transparent 88%, #000 90%, #000 96%, transparent 98%); mask: radial-gradient(closest-side, transparent 88%, #000 90%, #000 96%, transparent 98%); }
.rim { position: absolute; inset: 0; opacity: 0; box-shadow: inset 0 0 14vh 1vh rgba(190,24,8,.6) }
.hud .vitals { left: 3.2em; bottom: 2.6em; display: flex; gap: 1.5em; align-items: flex-end }
.hud .gauge { width: 9.4em }
.hud .gauge b { display: block; font-size: 2.9em; font-weight: 600; line-height: .95; letter-spacing: -.01em }
.hud .gauge.health b { font-size: 2.1em; opacity: .92 }
.hud .gauge.health { width: 6.8em }
.hud .bar { position: relative; height: .42em; margin-top: .32em; background: rgba(10,14,16,.45); box-shadow: 0 0 0 1px rgba(10,14,16,.35) }
.hud .bar i { position: absolute; inset: 0; background: #dff3f7; transform-origin: 0 50% }
.hud .bar i.late { background: #ff5038; opacity: .85; transition: transform .45s cubic-bezier(.3,0,.2,1) .18s }
.hud .bar i.extra { background: #ffd02e }
.hud .bar::after { content: ""; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent 0 calc(20% - 1.5px), rgba(10,14,16,.6) calc(20% - 1.5px) 20%) }
.hud .health .bar i:not(.late) { background: #f6f2ea }
.hud .danger b { color: #ff7a5c }
.hud .gauge.filling .bar i:not(.late):not(.extra) { background: #9fe8f5 }
.hud .carry { right: 3.2em; bottom: 2.6em; text-align: right }
.hud .carry .ammo { font-size: 2.9em; font-weight: 600; line-height: .95 }
.hud .carry .name { font-size: 1.1em; opacity: .85; margin-bottom: .2em }
.hud .rack { display: flex; justify-content: flex-end; gap: .55em; margin-top: .5em }
.hud .rack span { min-width: 2.1em; padding: .18em .2em .1em; text-align: center; opacity: .38; border-top: 2px solid currentColor; font-size: .92em }
.hud .rack span.on { opacity: 1 }
.hud .rack span.none { display: none }
.hud .charges { display: inline-flex; gap: .3em; margin-left: .9em; vertical-align: .45em; font-size: .36em }
.hud .charges i { width: .95em; height: .95em; border-radius: 50%; border: 2px solid #f6f2ea; background: transparent }
.hud .charges i.on { background: #f6f2ea }
.hud .panel { left: 50%; top: 1.4em; transform: translateX(-50%); min-width: 10em; text-align: center }
.hud .feed { right: 2em; top: 1.6em; text-align: right; display: flex; flex-direction: column; gap: .3em; align-items: flex-end }
.hud .feed div { padding: .24em .55em; background: rgba(12,16,18,.62); text-shadow: none; white-space: nowrap }
.hud .feed .own { box-shadow: inset 0 0 0 1px rgba(246,242,234,.55) }
.hud .feed em { font-style: normal; opacity: .72; margin: 0 .5em; font-size: .9em }
.hud .notice { left: 50%; bottom: 25%; transform: translateX(-50%); text-align: center; font-size: 1.25em; white-space: nowrap }
.hud .taken { left: 50%; bottom: 12.5%; transform: translateX(-50%); text-align: center; opacity: 0 }
.hud .count { left: 0; right: 0; top: 24%; text-align: center; font-size: 6.5em; font-weight: 600; line-height: 1 }
.hud .count small { display: block; font-size: .24em; font-weight: 500; margin-top: .5em }
.hud .death { left: 50%; bottom: 20%; transform: translateX(-50%); text-align: center; padding: .7em 1.5em .8em; background: rgba(12,16,18,.5) }
.hud .death b { display: block; font-size: 1.7em; font-weight: 600 }
.hud .death .line { height: .28em; margin-top: .55em; background: rgba(246,242,234,.22) }
.hud .death .line i { display: block; height: 100%; background: #f6f2ea; transform-origin: 0 50% }
.hud .net { left: 1.6em; top: 1.3em; opacity: .85; font-size: .92em; white-space: pre }
.hud .trouble { left: 50%; top: 8.5em; transform: translateX(-50%); padding: .3em .8em; background: rgba(150,30,14,.72) }
.hud .table { left: 50%; top: 50%; transform: translate(-50%, -52%); min-width: 44em; background: rgba(13,17,19,.8); padding: 1.1em 1.4em 1.3em; text-shadow: none }
.hud .table h2 { margin: 0 0 .7em; font-size: 1.8em; font-weight: 600; display: flex; justify-content: space-between; gap: 1em }
.hud .table table { border-collapse: collapse; width: 100% }
.hud .table th { font-weight: 500; opacity: .6; text-align: right; padding: .2em .8em; font-size: .92em }
.hud .table td { text-align: right; padding: .34em .8em; border-top: 1px solid rgba(246,242,234,.13); font-size: 1.12em }
.hud .table th:first-child, .hud .table td:first-child { text-align: left; min-width: 15em }
.hud .table td:first-child i { display: inline-block; width: .7em; height: .7em; margin-right: .6em }
.hud .table .own td { background: rgba(246,242,234,.1) }
.hud .table .dead { opacity: .55 }
.hud .table small { opacity: .6; margin-left: .5em }
.hud .total td { font-weight: 600; font-size: 1.25em; border-top: 2px solid currentColor }
`
