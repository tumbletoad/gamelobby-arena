/** Little-endian bit fields. The same layout routine writes values and reads them back. */
export class Bits {
  readonly reading: boolean
  readonly data: Uint8Array
  pos = 0

  /** `size` is the room in bytes for writing. */
  constructor(data?: Uint8Array, size = 2048) {
    this.reading = data !== undefined
    this.data = data ?? new Uint8Array(size)
  }

  uint(n: number, value = 0): number {
    const byte = this.pos >>> 3, shift = this.pos & 7
    this.pos += n
    if (this.pos > this.data.length * 8) throw new RangeError('Short packet')
    const data = this.data
    if (this.reading) {
      let word = data[byte] >>> shift
      for (let i = 8 - shift, j = byte + 1; i < n; i += 8) word |= data[j++] << i
      return n === 32 ? word >>> 0 : word & (0xffffffff >>> (32 - n))
    }
    if (!Number.isInteger(value) || value < 0 || value >= 2 ** n) throw new RangeError('Invalid field ' + value)
    data[byte] = (data[byte] & ((1 << shift) - 1)) | (value << shift)
    for (let i = 8 - shift, j = byte + 1; i < n; i += 8) data[j++] = value >>> i
    return value
  }

  flag(value = false) { return !!this.uint(1, +value) }

  /** Zero takes one bit. Signed differences use a short prefix to select their width. */
  delta(value = 0, base = 0, scale = 1): number {
    const diff = Math.round(value * scale) - Math.round(base * scale)
    if (!this.flag(diff !== 0)) return base
    const code = diff < 0 ? -2 * diff - 1 : diff * 2 - 2
    const prefix = this.uint(2, code < 16 ? 0 : code < 1024 ? 1 : code < 262144 ? 2 : 3)
    const v = this.uint(prefix === 0 ? 4 : prefix === 1 ? 10 : prefix === 2 ? 18 : 32, code)
    return (Math.round(base * scale) + (v & 1 ? -(v + 1) / 2 : (v + 2) / 2)) / scale
  }

  end(): void {
    const left = this.data.length * 8 - this.pos
    if (left > 7 || (left && this.uint(left))) throw new RangeError('Trailing data')
  }

  packet(): Uint8Array { return this.data.slice(0, Math.ceil(this.pos / 8)) }
}
