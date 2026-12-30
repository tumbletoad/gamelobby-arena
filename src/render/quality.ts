// What each quality level costs and shows. Runners, tools and light look the same on all of them.
export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra'
export type Quality = QualityLevel | 'auto'

export interface QualitySettings {
  /** Part of the output width and height that is really drawn. */
  scale: number
  /** Occlusion in corners: directions and steps per direction. 0 turns it off. */
  occlusion: readonly [directions: number, steps: number]
  /** Steps through the haze for sun shafts. 0 turns them off. */
  shafts: number
  /** Steps of a reflection through the picture. 0 leaves reflections to the spots of the map. */
  mirror: number
  bloom: boolean
  /** Water bends what lies below it. Without it water shows a plain colour. */
  refraction: boolean
  /** Side of the two shadow maps. */
  shadows: number
  /** Side of one reflection. */
  reflections: number
  anisotropy: number
  /** How many of their largest pictures the textures leave out. Counts from the next start. */
  skip: number
}
export const qualityLevels: Record<QualityLevel, QualitySettings> = {
  low: { scale: 1, occlusion: [0, 0], shafts: 0, mirror: 0, bloom: false, refraction: false, shadows: 2048, reflections: 128, anisotropy: 4, skip: 1 },
  medium: { scale: 1, occlusion: [2, 3], shafts: 0, mirror: 0, bloom: true, refraction: true, shadows: 2048, reflections: 128, anisotropy: 8, skip: 0 },
  high: { scale: 1, occlusion: [2, 5], shafts: 12, mirror: 14, bloom: true, refraction: true, shadows: 4096, reflections: 256, anisotropy: 8, skip: 0 },
  ultra: { scale: 1, occlusion: [3, 6], shafts: 20, mirror: 24, bloom: true, refraction: true, shadows: 4096, reflections: 256, anisotropy: 16, skip: 0 }
}
