import type { Settings } from 'gamelobby-sdk'

/** Settings of this device, in the units the game uses. The lobby validates them against game.json. */
export interface Preferences {
  sensitivity: number
  /** 1 is the default of Counter-Strike: slower by as much as the angle of the picture gets smaller. */
  zoomSensitivity: number
  invertY: boolean
  /** Horizontal degrees at 16:9. */
  fov: number
  volume: number
  headphones: boolean
  quality: 'auto' | 'low' | 'medium' | 'high' | 'ultra'
  crosshair: 'dot' | 'cross' | 'dot-cross' | 'circle'
  crosshairColor: string
  /** Numbers beside whoever one hits. */
  damageNumbers: boolean
  motion: boolean
  autoSwitch: boolean
  frameRate: boolean
  /** Key code to action. */
  actions: Map<string, string>
}

const colors: Record<string, string> = { white: '#ffffff', green: '#5dff7a', cyan: '#5cf4ff', yellow: '#ffe95c', magenta: '#ff7af0' }
const keys = [
  'forward', 'back', 'left', 'right', 'jump', 'slide', 'fire', 'alt', 'ram', 'charge',
  'nextTool', 'previousTool', 'lastTool', 'scores', 'tool1', 'tool2', 'tool3', 'tool4', 'tool5',
]

/** Whether a key is free for a viewer, who has no tools to take in hand. */
export function spare({ actions }: Preferences, code: string): boolean {
  const action = actions.get(code)
  return !action || action.startsWith('tool')
}

export function readPreferences(settings: Settings): Preferences {
  const actions = new Map<string, string>()
  for (const id of keys) if (typeof settings[id] === 'string') actions.set(settings[id], id)
  return {
    sensitivity: Number(settings.sensitivity),
    zoomSensitivity: Number(settings.zoomSensitivity),
    invertY: settings.invertY === true,
    fov: Number(settings.fov),
    volume: Number(settings.volume) / 100,
    headphones: settings.headphones === true,
    quality: settings.quality as Preferences['quality'],
    crosshair: settings.crosshair as Preferences['crosshair'],
    crosshairColor: colors[String(settings.crosshairColor)] ?? colors.white,
    damageNumbers: settings.damageNumbers === true,
    motion: settings.motion === true,
    autoSwitch: settings.autoSwitch === true,
    frameRate: settings.frameRate === true,
    actions,
  }
}
