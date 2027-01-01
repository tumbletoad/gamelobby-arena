import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import type { Skill } from '../../src/bots/index.ts'
import { skillNames } from '../../src/bots/skill.ts'
import { change } from './arms.ts'
import { ensureNav, loadMap, plain, readNav } from './maps.ts'
import { playBack, playRound, type Replay, type RoundRecord } from './round.ts'
import { draw, summary } from './report.ts'

const help = `node tools/play/match.ts --map <id> [options]
  An id like sluice@deathmatch or sluice@team-deathmatch plays another way
  --bots 6           runners, two teams on a team map
  --skill hard       easy, regular, hard or expert. A list deals them out: hard,easy
  --rounds 20
  --seed 1           first seed. Round n uses seed + n
  --set minutes=5    a setting of the map, may be repeated
  --tools a.b=1,...  tries other numbers for the tools, see src/sim/tuning.ts. Times in steps
  --threads 6
  --out <folder>     default .audit/play/<map>
  --trace            keeps every round as a replay
  --replay <file>    plays a replay again and checks that it ends the same
  --check            stops with an error when bots are stuck too often`

if (isMainThread) await main()
else {
  const { id, options, tools } = workerData as { id: string; tools: string; options: Omit<Parameters<typeof playRound>[0], 'map' | 'nav' | 'seed'> }
  change(tools)
  const map = await loadMap(id), nav = readNav(id)
  parentPort!.on('message', (seed: number) => parentPort!.postMessage(playRound({ ...options, map, nav, seed })))
  parentPort!.postMessage('ready')
}

async function main() {
  const { values } = parseArgs({ options: {
    map: { type: 'string' }, bots: { type: 'string', default: '6' }, skill: { type: 'string', default: 'hard' }, rounds: { type: 'string', default: '20' },
    seed: { type: 'string', default: '1' }, set: { type: 'string', multiple: true, default: [] }, tools: { type: 'string', default: '' }, threads: { type: 'string' }, out: { type: 'string' },
    trace: { type: 'boolean', default: false }, replay: { type: 'string' }, check: { type: 'boolean', default: false }, help: { type: 'boolean', default: false },
  } })
  if (values.replay) {
    const replay = JSON.parse(readFileSync(values.replay, 'utf8')) as Replay
    const world = playBack(await loadMap(replay.map), replay)
    console.log(`${replay.map}, seed ${replay.seed}, ${replay.ticks} steps. It ended the same. Winner ${world.outcome?.winner ?? 'nobody'}.`)
    return
  }
  if (!values.map || values.help) { console.log(help); process.exitCode = values.help ? 0 : 2; return }
  const id = values.map, count = Number(values.bots), rounds = Number(values.rounds), first = Number(values.seed)
  const skills = values.skill.split(',') as Skill[]
  if (skills.some(s => !skillNames.includes(s)) || !(count >= 2 && count <= 8) || !(rounds > 0)) { console.log(help); process.exitCode = 2; return }
  const settings = Object.fromEntries(values.set.map(s => { const [k, v] = s.split('='); return [k, v === 'true' ? true : v === 'false' ? false : v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v] }))
  const about = resolve(fileURLToPath(import.meta.url), '../../../maps', plain(id), 'map.json')
  if (existsSync(about)) {
    // A trial of a rule may use a name that players do not get. A slip looks the same, so say it.
    const known = id !== plain(id) ? ['kills', 'minutes'] : (JSON.parse(readFileSync(about, 'utf8')).settings as { id: string }[]).map(s => s.id)
    for (const name of Object.keys(settings)) if (!known.includes(name)) console.error(`map.json has no setting "${name}". ${known.length ? `It has ${known.join(', ')}. ` : ''}The rules get it anyway.`)
  }
  change(values.tools)()
  const map = await loadMap(id)
  const nav = await ensureNav(id, Number(values.threads) || 6, text => console.error(text))
  const threads = Math.max(1, Math.min(rounds, 10, values.threads ? Number(values.threads) : Math.min(6, Math.floor(availableParallelism() / 3))))

  const began = performance.now()
  const records: RoundRecord[] = Array(rounds)
  let next = 0
  await Promise.all(Array.from({ length: threads }, () => new Promise<void>((done, fail) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { id, tools: values.tools, options: { bots: count, skills, settings, trace: values.trace } } })
    let mine = -1
    worker.on('error', fail)
    worker.on('message', (result: 'ready' | RoundRecord) => {
      if (result !== 'ready') records[mine] = result
      if (next >= rounds) { void worker.terminate(); done(); return }
      mine = next++
      worker.postMessage(first + mine)
    })
  })))
  const wall = (performance.now() - began) / 1000

  const out = resolve(values.out ?? `.audit/play/${id}`)
  mkdirSync(out, { recursive: true })
  const replays = resolve(out, 'replays')
  rmSync(replays, { recursive: true, force: true })
  if (values.trace) {
    mkdirSync(replays)
    for (const r of records) { writeFileSync(resolve(replays, `${id}-${r.seed}.json`), JSON.stringify({ ...r.replay, map: id })); delete r.replay }
  }
  const { text, numbers, failed } = summary(map, nav, records, wall)
  writeFileSync(resolve(out, 'report.txt'), text)
  writeFileSync(resolve(out, 'report.json'), JSON.stringify(numbers, null, 1))
  writeFileSync(resolve(out, 'rounds.json'), JSON.stringify(records.map(r => ({ ...r, places: undefined, sights: undefined }))))
  draw(out, map, nav, records)
  if (values.tools) console.log('With ' + values.tools)
  console.log(text + `\nWritten to ${out}`)
  if (values.check && failed.length) process.exitCode = 1
}
