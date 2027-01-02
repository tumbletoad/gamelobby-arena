// The lobby's side of the page: gives every seat its scripts, files and messages, and offers `window.match` to scripts.
import { defaults, resolveMode, type GameDefinition, type Match, type Settings } from 'gamelobby-sdk'
import type { Skill } from '../../src/bots/index.ts'
import type { Hand } from './pilot.ts'
import type { FromWorker, ToWorker } from './worker.ts'

export type Turn = { scripts: string[] } | { capture: boolean } | { turn: [number, number]; ms: number } | { code: string; down: boolean } | { hand: Hand }

const query = new URLSearchParams(location.search)
const number = (name: string, otherwise: number) => Number(query.get(name) ?? otherwise)
/** For a person: the mouse is really captured, and the page starts again when the map changes. */
const play = query.has('play')
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
/** `name:value,name:value`, typed after the defaults. */
function change(settings: Settings, name: string): Settings {
  for (const pair of query.get(name)?.split(',') ?? []) {
    const [id, value] = pair.split(':')
    if (!(id in settings)) throw new Error('Unknown setting ' + id)
    const now = settings[id]
    settings[id] = typeof now === 'number' ? Number(value) : typeof now === 'boolean' ? value === 'true' : value
  }
  return settings
}

class Seat {
  readonly id: string
  ready: Promise<void>
  port?: MessagePort
  loader?: MessagePort
  received = 0
  sent = 0
  constructor(id: string, match: Match, local: Settings, scripts: string[], assets: unknown, input: (payload: Uint8Array) => void, failed: (why: string) => void, spectator = false) {
    this.id = id
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts', 'allow-pointer-lock')
    frame.src = '/frame' + (play ? '?play' : '')
    this.ready = new Promise((done, stop) => {
      addEventListener('message', event => {
        if (event.source !== frame.contentWindow) return
        if (event.data === 'gamelobby:load:2') {
          this.loader = event.ports[0]
          this.loader.onmessage = ({ data }) => { failed(id + ': ' + data.failed); stop(new Error(data.failed)) }
          this.loader.postMessage({ scripts })
        } else {
          this.port = event.ports[0]
          this.port.onmessage = ({ data }) => {
            if (data.type === 'ready') done()
            else if (data.type === 'failed') { failed(id + ' failed'); stop(new Error('The game reported failure')) }
            else if (data.type === 'data') { this.sent += data.payload.byteLength; input(data.payload) }
          }
          this.port.postMessage({ type: 'init', selfId: id, match, localSettings: local, assets, ...spectator && { spectator: true } })
        }
      })
    })
    document.body.append(frame)
  }
  send(turn: Turn) { this.loader!.postMessage(turn) }
  key(code: string, down: boolean) { this.send({ code, down }) }
  async tap(code: string, ms = 60) { this.key(code, true); await wait(ms); this.key(code, false) }
  /** Degrees to the left and up, for sensitivity 1. */
  turn(left: number, up: number, ms = 200) { this.send({ turn: [-left / 0.022, -up / 0.022], ms }) }
  settings(settings: Settings) { this.port!.postMessage({ type: 'settings', settings }) }
}

const problems: string[] = []
const failed = (why: string) => { problems.push(why); console.error(why) }

/** A file of this page, or an error with what the server says about it. */
async function read(path: string) {
  const answer = await fetch(path)
  if (!answer.ok) throw new Error(`${path}: ${await answer.text() || answer.status}`)
  return answer
}

async function open() {
  const [game, scripts, list] = await Promise.all(['game.json', 'scripts.json', 'assets.json'].map(path => read(path).then(r => r.json()))) as [GameDefinition, string[], Record<'core' | 'map', string[]>]
  const modeId = query.get('mode') ?? undefined
  const map = resolveMode(game.maps.find(m => m.id === (query.get('map') ?? document.documentElement.dataset.map))!, modeId)
  if (!map) throw new Error('Unknown mode ' + modeId)
  const packages = await Promise.all((['core', 'map'] as const).map(async pkg =>
    [pkg, new Map(await Promise.all(list[pkg].map(async path => [path, await (await read(`/${pkg}/${path}`)).blob()] as const)))] as const))
  const assets = Object.fromEntries(packages)
  const names = ['Mika', 'Jonas', 'Aya', 'Bram', 'Lena', 'Omar', 'Ines', 'Tove']
  const count = number('seats', 1)
  const match: Match = {
    id: query.get('id') ?? 'match-1', hostId: 'p0', gameId: game.id, mapId: map.id, ...modeId && { modeId },
    gameSettings: { ...defaults(game.settings), bots: number('bots', 6), botSkill: query.get('skill') ?? 'regular' },
    mapSettings: change(defaults(map.settings), 'rules'),
    players: Array.from({ length: count }, (_, i) => ({ id: 'p' + i, name: names[i], team: map.teams.length ? map.teams[i % 2].id : null, settings: defaults(game.playerSettings) })),
  }
  const local = change({ ...defaults(game.localSettings), sensitivity: 1 }, 'set')
  const worker = new Worker('/worker.js')
  const tell = (message: ToWorker) => worker.postMessage(message)
  const seats = match.players.map(({ id }) => new Seat(id, match, local, scripts, assets, payload => tell({ type: 'input', id, payload }), failed))
  const viewers = Array.from({ length: number('viewers', 0) }, (_, i) => new Seat('v' + i, match, local, scripts, assets, () => failed('A viewer sent something'), failed, true))
  let result: unknown = null, late = 0
  worker.onerror = event => failed('authority: ' + event.message)
  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    if (data.type === 'finish') result = data.result
    else if (data.type === 'public') for (const seat of viewers) { seat.received += data.payload.byteLength; seat.port!.postMessage({ type: 'data', sender: 'server', payload: data.payload }) }
    else if (data.type === 'late') late += data.ticks
    else if (data.type === 'hand') seats.find(seat => seat.id === data.id)?.send({ hand: data.hand })
    else for (const seat of seats) if (data.id === null || data.id === seat.id) {
      seat.received += data.payload.byteLength
      seat.port!.postMessage({ type: 'data', sender: 'server', payload: data.payload })
    }
  }
  tell({ type: 'open', match, pilots: query.get('pilots') as Skill | null, body: query.get('body') === 'bot', network: { delay: number('delay', 0), jitter: number('jitter', 0), loss: number('loss', 0) } })
  const began = performance.now()
  await Promise.all([...seats, ...viewers].map(seat => seat.ready))
  const loaded = performance.now() - began
  return {
    seats, viewers, problems, loaded, wait, get result() { return result }, get late() { return late },
    /** Whether anybody watches, as the simulation hears it. */
    watch(on: boolean) { tell({ type: 'watch', on }) },
    start() {
      tell({ type: 'start' })
      if (viewers.length) tell({ type: 'watch', on: true })
      for (const seat of [...seats, ...viewers]) { seat.port!.postMessage({ type: 'start' }); if (!play) seat.send({ capture: true }) }
    },
  }
}

declare global { interface Window { match: ReturnType<typeof open> } }
window.match = open()
if (query.get('auto') !== 'false') void window.match.then(match => match.start())
if (play) {
  let known = false
  new EventSource('/alive').onopen = () => { if (known) location.reload(); known = true }
}
