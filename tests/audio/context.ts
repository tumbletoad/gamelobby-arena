// An audio context that plays nothing and writes down what was started and stopped. Its clock goes where the test puts it.
import { readdirSync, readFileSync } from 'node:fs'

interface Played { at: number; offset: number; stopped: number }

class Param { value = 0; setTargetAtTime() {} cancelScheduledValues() {} }
class Node {
  [name: string]: unknown
  constructor(channels = 2) { this.channelCount = channels; for (const name of ['gain', 'frequency', 'Q', 'playbackRate', 'positionX', 'positionY', 'positionZ']) this[name] = new Param() }
  connect<T>(next: T): T { return next }
  disconnect() {}
}

export class Context {
  currentTime = 0
  sampleRate = 48000
  destination = new Node()
  played: Played[] = []
  /** Every context that something else made. */
  static all: Context[] = []
  constructor() { Context.all.push(this) }
  createGain() { return new Node() }
  createWaveShaper() { return new Node() }
  createBiquadFilter() { return new Node() }
  createConvolver() { return new Node() }
  createPanner() { return new Node() }
  createChannelMerger() { return new Node() }
  createChannelSplitter() { return new Node() }
  createBuffer(channels: number, length: number) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { length, getChannelData: (n: number) => data[n] } }
  createBufferSource() {
    const one: Played = { at: -1, offset: -1, stopped: Infinity }, { played } = this
    return Object.assign(new Node(), { start(at: number, offset: number) { Object.assign(one, { at, offset }); played.push(one) }, stop(at: number) { one.stopped = at } })
  }
  async decodeAudioData() { return { duration: 1000, numberOfChannels: 1 } }
  // An offline one stops at each suspend and goes on with the next.
  async startRendering() { return this.createBuffer(2, 1) }
  async suspend(at: number) { this.currentTime = at }
  async resume() {}
  /** What was played of one cue of the core bank. */
  of(id: string) { const { starts } = bank[id]!; return this.played.filter(one => starts.includes(one.offset)) }
}

const root = new URL('../../', import.meta.url)
export const bank = JSON.parse(readFileSync(new URL('assets/sound/bank.json', root), 'utf8')) as Record<string, { starts: number[]; length: number }>
export const core = async (path: string) => Uint8Array.from(readFileSync(new URL('assets/' + path, root))).buffer
/** The files of a bank as the replay takes them. */
export const packed = (name: string, folder: string) => Object.fromEntries(readdirSync(new URL(folder, root)).filter(file => /\.(ogg|json)$/.test(file))
  .map(file => [`${name}/sound/${file}`, file.endsWith('.json') ? readFileSync(new URL(folder + '/' + file, root), 'base64') : '']))
