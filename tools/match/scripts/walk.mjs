// Runs, jumps, slides, uses the Ram and fires. A first look at any map.
export default async ({ seat, shot, wait }) => {
  const me = seat(0)
  await wait(800); await shot('countdown')
  await wait(4200); await shot('start')
  await me.key('KeyW', true); await wait(900); await shot('run')
  await me.tap('Space'); await wait(250); await me.turn(60, 0, 300); await wait(400); await shot('jump')
  await me.key('Mouse0', true); await wait(500); await shot('fire'); await me.key('Mouse0', false)
  await me.turn(0, -70, 150); await wait(180); await me.tap('KeyE'); await wait(260); await shot('ram')
  await me.turn(0, 70, 200); await wait(1500); await shot('later')
  await me.key('Tab', true); await wait(200); await shot('scores'); await me.key('Tab', false)
  await me.key('KeyW', false)
}
