// The first choice for quality `auto`, from the name of the card and the size of the picture. A short measurement at the start would be wrong
// whenever something else uses the card, for example a second player on the same computer.
import type { QualityLevel } from './quality.ts'

/** Speed of a card compared to a GeForce RTX 3090, roughly. Null when the browser does not tell enough. */
export function speedOf(card: string): number | null {
  const found = (pattern: RegExp) => pattern.exec(card)
  if (found(/swiftshader|llvmpipe|basic render/i)) return 0.004
  const slower = found(/laptop|mobile|max-q/i) ? 0.75 : 1, faster = found(/\b(ti|super|xtx?)\b/i) ? 1.15 : 1
  const nvidia = found(/\b[RG]TX? ?A?(\d\d)([5-9]0)\b/i)
  if (nvidia) return (({ 50: 1.8, 40: 1.4, 30: 1.1, 20: 0.7, 16: 0.6, 10: 0.45 } as Record<string, number>)[nvidia[1]!] ?? 0.3) * ({ 90: 1, 80: 0.8, 70: 0.62, 60: 0.45 }[nvidia[2]!] ?? 0.27) * slower * faster
  const radeon = found(/\bRX ?(\d)(\d)\d\d(M|S)?\b/i)
  if (radeon) {
    const [, generation, tier, small] = radeon
    // The names changed with the 9000 series: 9070 stands where 7800 stood.
    if (generation === '9') return 0.9 * slower * faster
    return (({ 7: 1.2, 6: 0.9, 5: 0.75 } as Record<string, number>)[generation!] ?? 0.4) * ({ 9: 1, 8: 0.75, 7: 0.55, 6: 0.36, 5: 0.25 }[tier!] ?? 0.2) * (small ? 0.7 : 1) * faster
  }
  const apple = found(/\bApple M(\d+)(?: (Pro|Max|Ultra))?/i)
  if (apple) return (0.06 + 0.03 * Number(apple[1])) * ({ pro: 1.9, max: 3.7, ultra: 7 }[apple[2]?.toLowerCase() ?? ''] ?? 1)
  if (found(/\bArc\b.*\b[AB]\d{3}\b/i)) return 0.35
  if (found(/\bArc\b/i)) return 0.1
  if (found(/iris/i)) return 0.05
  if (found(/intel/i)) return 0.022
  // Graphics inside a processor.
  if (found(/radeon.*\b\d{3}M\b/i)) return 0.07
  if (found(/radeon.*graphics/i)) return 0.04
  // WebGPU names only the family.
  const family = ({ blackwell: 0.7, lovelace: 0.55, ampere: 0.4, turing: 0.3, pascal: 0.2 } as Record<string, number>)[found(/\b(blackwell|lovelace|ampere|turing|pascal)\b/i)?.[1]?.toLowerCase() ?? '']
  return family ? family * slower : null
}

/** Milliseconds of a frame in a fight on that RTX 3090: a fixed part and a part per million pixels. */
const cost = (level: QualityLevel, millions: number) => level === 'low' ? 0.2 + millions * 0.33 : 0.6 + millions * { medium: 0.6, high: 0.8, ultra: 0.9 }[level]
/** The smallest part of the width and height that is drawn. With less, nobody in the distance can be made out. */
const LEAST = 0.5

export function guess(card: string, pixels: number): { level: QualityLevel; scale: number } {
  const speed = speedOf(card) ?? 0.2, millions = pixels / 1e6
  for (const [level, limit] of [['ultra', 6], ['high', 8.3], ['medium', 10]] as const) if (cost(level, millions) / speed <= limit) return { level, scale: 1 }
  // The slowest cards draw fewer pixels.
  const room = (13 * speed - cost('low', 0)) / (cost('low', millions) - cost('low', 0))
  return { level: 'low', scale: Math.round(Math.min(1, Math.max(LEAST, Math.sqrt(Math.max(room, 0)))) * 20) / 20 }
}

/** Milliseconds of play in a round, and those at its beginning for which the card is timed. */
const ROUND = 15_000, LOOK = 2000
/** So many answers tell enough. */
const ENOUGH = 60

/**
 * Watches what the card needs for a frame of play. Other programs can only make a frame slower, so the fast quarter tells what the game itself costs.
 * For every question to the card the browser runs a shader of its own there, so `picture()` lets the engine ask only at the beginning of each round.
 */
export class Judge {
  /** Milliseconds of the card for each picture of this round, and since the picture before. An answer that was asked for in another round tells of another picture. */
  round: { time: number; pace: number }[] = []
  /** The last round with enough answers. It counts until the next one has them too, because somebody may be fighting all the while. */
  private known: { time: number; pace: number }[] | null = null
  private lowered = false
  /** Milliseconds of play in this round. */
  private now = 0

  /** Call it once for every picture, with the milliseconds since the one before. Answers whether to ask the card how long this one takes. */
  picture(pace: number): boolean {
    // Nobody draws while the tab is hidden.
    this.now += Math.min(pace, 1000)
    // A card that is far too slow gives its answers late, and they count all the same.
    if (this.now >= ROUND && this.round.length >= ENOUGH) this.anew()
    return this.now < LOOK || this.round.length < ENOUGH
  }
  private anew(): void { this.now = 0; this.round = [] }
  /** Milliseconds of the card for a picture, and since the picture before. */
  add(time: number, pace: number): void {
    this.round.push({ time, pace })
    if (this.round.length > 240) this.round.shift()
    if (this.round.length >= ENOUGH) this.known = this.round
  }
  /** What fits better, or null. Ask only while nobody fights. */
  advise(level: QualityLevel, scale: number): { level: QualityLevel; scale: number } | null {
    const { known } = this
    if (!known) return null
    const quarter = (key: 'time' | 'pace') => known.map(one => one[key]).sort((a, b) => a - b)[known.length >> 2]!, typical = quarter('time'), order: QualityLevel[] = ['low', 'medium', 'high', 'ultra'], at = order.indexOf(level)
    let next: { level: QualityLevel; scale: number } | null = null
    // A card with little to do runs slowly to save power, and then looks busy. It only limits the game when it needs most of the time between two pictures.
    const limits = typical > quarter('pace') * 0.75
    if (limits && typical > (at > 1 ? 9 : 14)) {
      this.lowered = true
      // `low` has shaders of its own, which take seconds. Nothing goes there or leaves it during play.
      if (at > 1) next = { level: order[at - 1]!, scale }
      else if (scale > LEAST) next = { level, scale: Math.max(LEAST, scale - 0.15) }
    } else if (typical < 3.5 && !this.lowered) {
      // A step up, once the smaller one turned out to be easy. It never swings back up after a step down.
      if (scale < 1) next = { level, scale: Math.min(1, scale + 0.15) }
      else if (at > 0 && at < 3) next = { level: order[at + 1]!, scale }
    }
    if (next) { this.known = null; this.anew() }
    return next
  }
}
