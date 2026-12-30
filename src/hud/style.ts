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
.rim.held { box-shadow: inset 0 0 11vh 0 rgba(116,214,240,.55) }
.hud .vitals { left: 3em; bottom: 2.4em; display: grid; gap: .8em; --shield: #8fe3f5; --health: #f6f2ea }
.hud .gauge { display: grid; grid-template-columns: 2.5em auto 1fr; column-gap: .55em; align-items: end; width: 14em; color: var(--shield) }
.hud .gauge.health { color: var(--health); width: 11.4em }
.hud .gauge svg { grid-row: 1 / 3; width: 2.5em; height: 2.5em; fill: currentColor; filter: drop-shadow(0 0 .18em rgba(8,12,14,.8)) }
.hud .gauge.health svg { width: 2em; height: 2em; justify-self: center }
.hud .gauge .crack { fill: none; stroke: #10181b; stroke-width: 1.8; opacity: 0 }
.hud .gauge.down svg path:first-child { fill: rgba(10,14,16,.35); stroke: #ff7a5c; stroke-width: 1.6 }
.hud .gauge.down .crack { opacity: 1; stroke: #ff7a5c }
.hud .gauge b { font-size: 2.2em; font-weight: 600; line-height: .9; letter-spacing: -.01em; min-width: 1.7em }
.hud .gauge.health b { font-size: 1.75em; min-width: 2.14em }
.hud .gauge span { font-size: .92em; opacity: .85; padding-bottom: .12em; white-space: nowrap }
.hud .gauge .bar { grid-column: 2 / 4 }
.hud .shield .bar { height: .62em; transform: skewX(-24deg) }
.hud .bar { position: relative; height: .42em; margin-top: .28em; background: rgba(10,14,16,.45); box-shadow: 0 0 0 1px rgba(10,14,16,.35) }
.hud .bar i { position: absolute; inset: 0; background: currentColor; transform-origin: 0 50% }
.hud .bar i.late { background: #ff5038; opacity: .85; transition: transform .45s cubic-bezier(.3,0,.2,1) .18s }
.hud .bar i.extra { background: #fff }
.hud .shield .bar::after { content: ""; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent 0 calc(20% - 1.5px), rgba(10,14,16,.6) calc(20% - 1.5px) 20%) }
.hud .gauge.danger, .hud .gauge.down { color: #ff7a5c }
.hud .gauge.filling { color: #d3f7ff }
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
.hud .score { left: 50%; top: 1.2em; transform: translateX(-50%); display: grid; grid-template-columns: 11em auto 11em; gap: 1.1em; align-items: start; padding: .45em .9em .6em; background: rgba(12,16,18,.56); text-shadow: none }
.hud .side { display: grid; grid-template-columns: 1fr auto; align-items: baseline; gap: .1em .5em }
.hud .side span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right }
.hud .side b { font-size: 1.9em; font-weight: 600; line-height: .95; min-width: 1.05em; text-align: right }
.hud .side.other { grid-template-columns: auto 1fr }
.hud .side.other b { order: -1; text-align: left }
.hud .side.other span { text-align: left }
.hud .side .bar { grid-column: 1 / 3; height: .3em; margin: 0 }
.hud .side.own .bar i { transform-origin: 100% 50% }
.hud .side .bar.pips { display: flex; gap: .3em; background: none; box-shadow: none }
.hud .side.own .bar.pips { flex-direction: row-reverse }
.hud .side .bar, .hud .side .bar u { background: rgba(246,242,234,.2); box-shadow: none }
.hud .side .bar u { flex: 0 1 1.5em; height: 100% }
.hud .side .bar u.on { background: currentColor }
.hud .clock { min-width: 3.2em; text-align: center; font-size: 1.15em; padding-top: .3em; opacity: .9 }
.hud .clock.hurry { color: #ff9a80; opacity: 1 }
.hud .panel { left: 50%; top: 5.6em; transform: translateX(-50%); min-width: 10em; text-align: center }
.hud .feed { right: 2em; top: 1.6em; text-align: right; display: flex; flex-direction: column; gap: .3em; align-items: flex-end }
.hud .feed div { padding: .24em .55em; background: rgba(12,16,18,.62); text-shadow: none; white-space: nowrap }
.hud .feed .own { box-shadow: inset 0 0 0 1px rgba(246,242,234,.55) }
.hud .feed em { font-style: normal; opacity: .72; margin: 0 .5em; font-size: .9em }
.hud .notice { left: 50%; bottom: 25%; transform: translateX(-50%); text-align: center; font-size: 1.25em; white-space: nowrap }
.hud .notice b { display: block; font-size: 1.3em }
.hud .taken { left: 50%; bottom: 12.5%; transform: translateX(-50%); text-align: center; opacity: 0 }
.hud .count { left: 0; right: 0; top: 24%; text-align: center; font-size: 6.5em; font-weight: 600; line-height: 1 }
.hud .count small { display: block; font-size: .24em; font-weight: 500; margin-top: .5em }
.hud .prompt { left: 50%; top: 59%; transform: translateX(-50%); display: flex; align-items: center; gap: .6em; white-space: nowrap; font-size: 1.15em; opacity: .6; transition: opacity .12s }
.hud .prompt.ready { opacity: 1 }
.hud .prompt.hidden { opacity: 0 }
.hud .prompt kbd { font: inherit; font-weight: 600; min-width: 1.7em; padding: .12em .45em .06em; text-align: center; color: #15181a; background: #ffd02e; border-radius: .22em; text-shadow: none }
.hud .grab { left: 50%; top: 63%; transform: translateX(-50%); padding: .7em 1.4em .75em; text-align: center; background: rgba(12,16,18,.72); text-shadow: none }
.hud .grab b { display: block; font-size: 1.25em; font-weight: 600 }
.hud .grab span { display: block; margin-top: .25em }
.hud .grab span:empty { display: none }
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
