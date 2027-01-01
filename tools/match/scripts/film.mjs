// Films a match that bots play, seen by the first seat. Use with --query "pilots=hard&body=bot&...". FILM=20 sets the length in seconds.
export default async ({ film, shot, wait }) => {
  await wait(4300)
  await film('film', Number(process.env.FILM ?? 20))
  await shot('end')
}
