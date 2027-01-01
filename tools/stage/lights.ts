// Three kinds of daylight to judge models in. Maps bring their own.
import type { Environment } from '../../src/render/engine.ts'

export const lights: Record<string, Environment> = {
  coast: {
    sun: { azimuth: 215, elevation: 46, color: '#fff3e2', power: 1.5, softness: 2.2 },
    sky: { brightness: 1, haze: 3, clouds: 1, cloudColor: '#c3ced2', streaks: 0, ground: '#3c4240' },
    air: { density: 0.004, height: 24, glow: 0.35 },
    picture: { exposure: 1.15, contrast: 1.04, saturation: 1.02, shadows: '#f2fbff', highlights: '#fffdf8', bloom: 0.05 }
  },
  desert: {
    sun: { azimuth: 235, elevation: 21, color: '#ffc894', power: 7, softness: 1 },
    sky: { brightness: 1, haze: 2.2, clouds: 0, streaks: 0.7, ground: '#8f7052' },
    air: { density: 0.002, height: 18, glow: 0.8 },
    picture: { exposure: 0.95, contrast: 1.04, saturation: 1.04, shadows: '#f4f7ff', highlights: '#fffaf2', bloom: 0.06 }
  },
  studio: {
    sun: { azimuth: 220, elevation: 52, color: '#ffffff', power: 2.8, softness: 2.5 },
    sky: { brightness: 0.8, haze: 1, clouds: 1, cloudColor: '#b4b4b4', streaks: 0, ground: '#565656' },
    air: { density: 0 },
    picture: { exposure: 1, bloom: 0.02 }
  }
}
