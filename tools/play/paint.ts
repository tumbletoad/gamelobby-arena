import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

// A small picture with lines, blends and capital letters, written as PNG.

export type Colour = [number, number, number]
export const hex = (text: string): Colour => [1, 3, 5].map(i => parseInt(text.slice(i, i + 2), 16)) as Colour

export const paper = hex('#ffffff'), ink = hex('#191919'), soft = hex('#666666'), hair = hex('#c2c2c2'), ground = hex('#e7e7e7'), edge = hex('#9c9c9c')
/** One hue from light to dark, for amounts. */
const ramp = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'].map(hex)
export function amount(part: number): Colour {
  const at = Math.max(0, Math.min(1, part)) * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(at)), f = at - i
  return ramp[i].map((v, k) => v + (ramp[i + 1][k] - v) * f) as Colour
}

// Five by seven dots per sign, one number per row.
const signs: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 27, 17], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 6, 8, 16, 31], 3: [30, 1, 1, 14, 1, 1, 30],
  4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12],
  '.': [0, 0, 0, 0, 0, 12, 12], ',': [0, 0, 0, 0, 12, 4, 8], '-': [0, 0, 0, 31, 0, 0, 0], '+': [0, 4, 4, 31, 4, 4, 0], '%': [24, 25, 2, 4, 8, 19, 3],
  '/': [1, 1, 2, 4, 8, 16, 16], ':': [0, 12, 12, 0, 12, 12, 0], '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8],
}

export class Picture {
  readonly width: number
  readonly height: number
  private readonly dots: Uint8Array

  constructor(width: number, height: number, fill: Colour = paper) {
    this.width = width; this.height = height
    this.dots = new Uint8Array(width * height * 3)
    for (let i = 0; i < width * height; i++) this.dots.set(fill, i * 3)
  }

  dot(x: number, y: number, colour: Colour, cover = 1): void {
    x = Math.floor(x); y = Math.floor(y)
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || cover <= 0) return
    const i = (y * this.width + x) * 3
    for (let k = 0; k < 3; k++) this.dots[i + k] += Math.round((colour[k] - this.dots[i + k]) * Math.min(1, cover))
  }

  box(x: number, y: number, w: number, h: number, colour: Colour, cover = 1): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.dot(x + i, y + j, colour, cover)
  }

  line(x0: number, y0: number, x1: number, y1: number, colour: Colour, cover = 1): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
    for (let i = 0; i <= n; i++) this.dot(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, colour, cover)
  }

  /** A filled circle with a ring of paper around it. */
  spot(x: number, y: number, radius: number, colour: Colour): void {
    for (let j = -radius - 2; j <= radius + 2; j++) for (let i = -radius - 2; i <= radius + 2; i++) {
      const far = Math.sqrt(i * i + j * j)
      this.dot(x + i, y + j, far <= radius ? colour : paper, far <= radius ? 1 : Math.max(0, Math.min(1, radius + 2 - far)))
    }
  }

  text(x: number, y: number, words: string, colour: Colour = ink, size = 2): number {
    for (const letter of words.toUpperCase()) {
      signs[letter]?.forEach((row, j) => { for (let i = 0; i < 5; i++) if (row & 16 >> i) this.box(x + i * size, y + j * size, size, size, colour) })
      x += 6 * size
    }
    return x
  }

  /** Text in lines of at most `width` dots. Returns the height it took. */
  words(x: number, y: number, text: string, width: number, colour: Colour = ink, size = 2): number {
    const most = Math.floor(width / (6 * size)), rows = ['']
    for (const word of text.split(' ')) {
      const last = rows.length - 1
      if (rows[last] && rows[last].length + word.length + 1 > most) rows.push(word)
      else rows[last] += (rows[last] ? ' ' : '') + word
    }
    rows.forEach((row, i) => this.text(x, y + i * 9 * size, row, colour, size))
    return rows.length * 9 * size
  }

  save(file: string): void {
    const { width, height } = this, raw = Buffer.alloc(height * (width * 3 + 1))
    for (let y = 0; y < height; y++) Buffer.from(this.dots.buffer, y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1)
    const chunk = (name: string, data: Buffer) => {
      const head = Buffer.alloc(8), tail = Buffer.alloc(4)
      head.writeUInt32BE(data.length); head.write(name, 4)
      tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])))
      return Buffer.concat([head, data, tail])
    }
    const header = Buffer.alloc(13)
    header.writeUInt32BE(width); header.writeUInt32BE(height, 4)
    header[8] = 8; header[9] = 2
    writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
  }
}
