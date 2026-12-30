// Plays a match to its end with bots in every seat, and changes the size of the window along the way.
// Use with --minutes 8 --query "seats=1&bots=6&pilots=hard&rules=target:20". LIMIT=300 sets the longest wait in seconds.
import { spawnSync } from 'node:child_process'

const sizes = [[1280, 720], [900, 1100], [2560, 1080], [640, 400], [1720, 1440], [1281, 721]]

export default async ({ page, shot, wait, info }) => {
  const light = async () => {
    const { stdout } = spawnSync('ffmpeg', ['-loglevel', 'error', '-i', '-', '-vf', 'scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { input: await page.screenshot(), windowsHide: true })
    return stdout[0]
  }
  await wait(4500)
  const seen = []
  for (let i = 0; i < 18; i++) {
    const [width, height] = sizes[i % sizes.length]
    await page.setViewportSize({ width, height })
    await wait(i % 3 ? 60 : 500)
    if (i % 3 === 0) seen.push(await light())
  }
  console.log('Brightness after changes of size', seen.join(' '))
  if (Math.min(...seen) < 12) throw new Error('The picture went black after a change of size')
  await page.setViewportSize({ width: 1280, height: 720 })
  const limit = Number(process.env.LIMIT ?? 300) * 1000, start = Date.now()
  for (let n = 0; !(await info()).result; n++) {
    if (Date.now() - start > limit) throw new Error('No result in time')
    if (n % 15 === 0) await shot('play-' + n)
    await wait(1000)
  }
  await wait(1500)
  await shot('result')
  console.log(JSON.stringify((await info()).result))
}
