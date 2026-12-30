import type { Effect, Fighter } from '../types.ts'

// All transients are synthesized locally. A common compressor catches simultaneous blasts.
function synth(ctx: AudioContext) {
  const output = ctx.createDynamicsCompressor()
  output.connect(ctx.destination)
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i=0; i<samples.length; i++) samples[i] = Math.random()*2-1

  return (e: Effect, me: Fighter) => {
    const own = e.actor === me.id, hurt = e.target === me.id
    const global = e.kind === 'explosion' || e.kind === 'shot' || e.kind === 'dash' || e.kind === 'jump' || e.kind === 'step'
    if (!global && !own && !hurt) return
    const dx = e.at.x-me.x, dz = e.at.z-me.z
    const range = Math.hypot(dx,dz)
    const spatial = global && (!own || e.kind === 'explosion')
    const level = spatial ? 4/(6+range) : 1
    const pan = spatial ? (dx*Math.cos(me.yaw)-dz*Math.sin(me.yaw))/Math.max(3,range) : 0
    const t = ctx.currentTime

    function sweep(start: number, end: number, duration: number, volume: number, hiss = false) {
      const gain = ctx.createGain()
      const stereo = ctx.createStereoPanner()
      stereo.pan.value = pan
      gain.connect(stereo).connect(output)
      gain.gain.setValueAtTime(0,t)
      gain.gain.linearRampToValueAtTime(level*volume,t+.004)
      gain.gain.exponentialRampToValueAtTime(.0001,t+duration)
      let frequency: AudioParam
      if (hiss) {
        const source = ctx.createBufferSource(), tone = ctx.createBiquadFilter()
        source.buffer = noise
        tone.type = 'bandpass'
        frequency = tone.frequency
        source.connect(tone).connect(gain)
        source.start(t, Math.random()*.2)
        source.stop(t+duration)
      } else {
        const tone = ctx.createOscillator()
        frequency = tone.frequency
        tone.connect(gain)
        tone.start(t)
        tone.stop(t+duration)
      }
      frequency.setValueAtTime(start,t)
      frequency.exponentialRampToValueAtTime(end,t+duration)
    }

    switch (e.kind) {
      case 'shot':
        if (e.weapon === 'rocket') {
          sweep(158,32,.34,.45)
          sweep(1600,220,.49,.64,true)
        } else if (e.weapon === 'rail') {
          sweep(1940,75,.39,.2)
          sweep(6700,190,.33,.62,true)
        } else {
          sweep(440,64,.125,.23)
          sweep(3800,760,.083,.32,true)
        }
        break
      case 'explosion':
        sweep(102,29,.65,.76)
        sweep(2500,120,.79,.95,true)
        break
      case 'hit':
        if (hurt) sweep(440 + me.shield*12,65,.21,.65,true)
        else sweep(e.head ? 2310 : 1320,870,.093,.13)
        if (e.shieldBreak) sweep(8900,1210,.38,.45,true)
        break
      case 'kill': hurt ? sweep(330,40,.55,.32) : sweep(650,1680,.25,.17); break
      case 'dash': sweep(400,3700,.44,.54,true); break
      case 'step':
        sweep(138,48,.072,own ? .08 : .35)
        sweep(1850,440,.085,own ? .11 : .48,true)
        break
      case 'charge':
        sweep(170,1050,.48,.085)
        sweep(480,3800,.52,.11,true)
        break
      case 'jump': sweep(310,650,.16,.28,true); break
      case 'pickup': sweep(350,1370,.23,.17); break
      case 'spawn': sweep(170,480,.31,.16); break
    }
  }
}

export function audio() {
  let context: AudioContext | undefined, play: ReturnType<typeof synth> | undefined
  return {
    unlock() {
      if (!window.AudioContext) return
      try {
        if (!context) {
          context = new AudioContext()
          play = synth(context)
        }
        void context.resume().catch(() => {})
      } catch {
        // Audio can be disabled by the embedding browser. Keep mouse capture working.
      }
    },
    emit(event: Effect, self: Fighter) {
      if (context?.state === 'running') play?.(event, self)
    },
  }
}
