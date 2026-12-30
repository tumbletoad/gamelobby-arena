import type { Match } from 'gamelobby-sdk'
import type { Frame, Fighter, Effect, Weapon } from '../types.ts'
import { AMMO, CADENCE, COLORS, GOAL, LIMIT, STEP, paint } from '../types.ts'
import { accents, weaponView } from './weapon.ts'
import { audio } from './audio.ts'

const ink = '#0b1520', glass = '#0b1520e6', gold = '#ffcb36', white = '#f7fbff'
const shield = '#6bdfff', red = '#ff614d'
const weaponNames = { pulse: 'PULSE', rail: 'RAIL', rocket: 'ROCKET', dash: 'DASH' }
type Notice = { text: string; color: string; left: number }

export function createHud(canvas: HTMLCanvasElement, match: Match, selfId: string) {
  const c = canvas.getContext('2d')!
  const weapon = weaponView(c), sound = audio()
  const teams = match.mode === 'teams'
  const guest = selfId !== match.hostId
  let muted = false
  let sensitivity = 10
  const player = (id: string) => match.players.find(p => p.id === id)!
  const color = (id: string) => paint(player(id), match)
  const name = (id: string) => player(id).name
  const shortName = (id: string) => {
    const letters = Array.from(name(id))
    return letters.length > 11 ? letters.slice(0,10).join('')+'…' : name(id)
  }
  const feed: (Effect & { left: number })[] = []
  let fired: Weapon = 'pulse'
  let damage = 0, direction = 0, recoil = 0, equip = 0, hit = 0
  let marker = white, amount = '', killer = '', notice: Notice | undefined

  // Guests feel the trigger locally. The host still supplies the tracer, damage and kill.
  let nextShot = 0
  function trigger(self: Fighter, held: boolean, time: number) {
    if (!self.hp) {
      nextShot = 0
      return
    }
    if (!held || time < nextShot) return
    fired = self.weapon
    nextShot = time + Math.ceil(CADENCE[fired] / STEP) * STEP
    recoil = fired === 'pulse' ? .74 : 1
    if (!muted) sound.emit({ kind: 'shot', actor: selfId, weapon: fired, at: self }, self)
  }

  function adjust(key: string) {
    if (key === 'KeyM') {
      muted = !muted
      notice = { text: muted ? 'SOUND OFF' : 'SOUND ON', color: gold, left: 1.2 }
    } else if (key === 'Minus' || key === 'Equal') {
      sensitivity = Math.max(1, Math.min(30, sensitivity + (key === 'Minus' ? -1 : 1)))
      notice = { text: 'MOUSE ' + sensitivity * 10 + '%', color: gold, left: 1.2 }
    }
  }

  function box(x: number, y: number, w: number, h: number, fill = glass) {
    c.fillStyle = fill
    c.fillRect(x,y,w,h)
  }
  function text(value: string | number, x: number, y: number, size: number,
                fill = white, align: CanvasTextAlign = 'center', width = 400) {
    c.fillStyle = fill
    c.font = 'bold ' + size + 'px "Segoe UI", Arial, sans-serif'
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillText(String(value),x,y,width)
  }

  function scoreBar(players: Fighter[], self: Fighter, time: number) {
    const total = (team: string) => players.reduce((s,p) => s+(player(p.id).team === team ? p.score : 0),0)
    const seconds = Math.max(0, Math.ceil(LIMIT-time))
    box(-135,16,270,42)
    box(-44,16,88,42,ink)
    text(Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'),0,36,23,seconds <= 30 ? gold : white)
    const own = teams ? COLORS[0] : color(selfId)
    box(-135,16,4,42,own)
    box(131,16,4,42,teams ? COLORS[1] : white)
    if (teams) box(player(selfId).team === 'red' ? -135 : 65,58,70,3,color(selfId))
    text(teams ? '▲' : 'YOU',-106,37,teams ? 18 : 13,own)
    text(teams ? total('red') : self.score,-67,36,25)
    text(teams ? total('blue') : Math.max(...players.map(p=>p.score)),67,36,25)
    text(teams ? '■' : 'BEST',106,37,teams ? 19 : 13,teams ? COLORS[1] : white)
    box(-65,58,130,22,ink)
    text('FIRST TO '+GOAL,0,68,12,gold)
  }

  function controls(y: number, started: boolean) {
    box(-112,y-39,224,39,gold)
    text(!started ? 'WAITING FOR PLAYERS' : 'CLICK TO PLAY',0,y-20,17,ink)
    box(-249,y,498,36,glass)
    const key = (x: number, w: number, code: string, label: string) => {
      box(x,y+8,w,20,'#3b4b5c')
      text(code,x+w/2,y+18,11)
      text(label,x+w+6,y+18,13,white,'left')
    }
    key(-239,44,'WASD','Move')
    key(-146,48,'SPACE','Hold to hop')
    key(-9,33,'LMB','Fire')
    key(64,31,'TAB','Scores')
    key(153,31,'ESC','Release')
    box(-155,y+38,310,26,glass)
    text('− / +   Mouse ' + sensitivity * 10 + '%       M   ' + (muted ? 'Unmute' : 'Mute'),0,y+51,13,white)
  }

  function scoreboard(players: Fighter[]) {
    const top = -55 - players.length*19
    box(-227,top,454,100+players.length*38,'#0b1520f7')
    box(-227,top,454,3,gold)
    text(teams ? 'TEAM ARENA' : 'FREE FOR ALL',-206,top+29,20,white,'left')
    text('PLAYER',-206,top+66,12,gold,'left')
    text('KILLS',105,top+66,12,gold)
    text('DEATHS',178,top+66,12,gold)
    const ranking = players.slice().sort((a,b) => b.score-a.score || a.deaths-b.deaths)
    ranking.forEach((p,i) => {
      const y = top+99+i*38, local = p.id === selfId
      box(-211,y-17,422,34,local ? '#ffffff25' : '#ffffff09')
      box(-211,y-17,4,34,color(p.id))
      text(teams ? (player(p.id).team === 'red' ? '▲' : '■') : i+1,-188,y,16,color(p.id))
      text(name(p.id),-165,y,16,white,'left',182)
      if (local) text('YOU',45,y,12,gold)
      text(p.score,105,y,18)
      text(p.deaths,178,y,18)
    })
  }

  function vitals(me: Fighter, edge: number, floor: number) {
    const hp = me.hp <= 30 ? red : white
    box(-edge,floor-72,225,72)
    box(-edge,floor-72,4,72,hp)
    const x = -edge+24
    c.beginPath()
    c.moveTo(x-8,floor-60)
    c.lineTo(x+8,floor-60)
    c.quadraticCurveTo(x+8,floor-47,x,floor-43)
    c.quadraticCurveTo(x-8,floor-47,x-8,floor-60)
    c.fillStyle = shield
    c.fill()
    box(x-3,floor-30,6,18,hp)
    box(x-9,floor-24,18,6,hp)
    text(Math.ceil(me.shield),x+56,floor-52,21,shield,'right')
    text(Math.ceil(me.hp),x+56,floor-22,27,hp,'right')
    for (let i=0; i<10; i++) {
      const bx = x+66+i*12
      box(bx,floor-57,10,10,'#384552')
      box(bx,floor-29,10,14,'#384552')
      box(bx,floor-57,Math.min(10,Math.max(0,me.shield-i*10)),10,shield)
      box(bx,floor-29,Math.min(10,Math.max(0,me.hp-i*10)),14,hp)
    }
    const tint = accents[me.weapon], cap = AMMO[me.weapon]
    box(edge-182,floor-72,182,72)
    box(edge-4,floor-72,4,72,tint)
    text(weaponNames[me.weapon],edge-166,floor-44,18,tint,'left')
    text(cap ? me.ammo : '∞',edge-42,floor-46,cap ? 32 : 40)
    const n = cap || 1
    for (let i=0; i<n; i++) box(edge-166+i*148/n,floor-21,148/n-2,6,!cap || i<me.ammo ? tint : '#384552')
    if (me.dash) {
      box(edge-153,floor-109,153,31)
      box(edge-147,floor-104,49,21,accents.dash)
      text('SHIFT',edge-123,floor-94,12,ink)
      text('DASH   »',edge-50,floor-94,15,accents.dash)
    }
  }

  function events(frame: Frame, dt: number) {
    damage = Math.max(0,damage-dt*2)
    hit = Math.max(0,hit-dt*4)
    recoil = Math.max(0,recoil-dt*7)
    equip = Math.max(0,equip-dt*4)
    if (notice && (notice.left-=dt)<=0) notice = undefined
    for (const entry of feed) entry.left-=dt
    while (feed.length && feed[0].left<=0) feed.shift()
    const me = frame.self
    for (const e of frame.events) {
      const own = e.actor === selfId
      if (guest && own && e.kind === 'shot') continue
      if (!muted) sound.emit(e,me)
      if (e.kind === 'shot' && own) {
        fired = e.weapon!
        recoil = fired === 'pulse' ? .74 : 1
      }
      if (e.kind === 'pickup' && own && e.pickup) {
        notice = { text: weaponNames[e.pickup]+' READY', color: accents[e.pickup], left: 1.2 }
        if (e.pickup !== 'dash') equip = .75
      }
      if (e.kind === 'spawn' && own) { equip = 1; killer = '' }
      if (e.kind === 'hit') {
        if (e.target === selfId) {
          const enemy = frame.state.players.find(p => p.id === e.actor)
          damage = 1
          direction = !enemy || own ? NaN : Math.atan2(enemy.x-me.x,me.z-enemy.z)
        } else if (own) {
          hit = 1
          marker = e.head ? gold : e.shieldBreak ? shield : white
          amount = e.shieldBreak ? 'BREAK' : String(Math.ceil(e.amount ?? 0))
        }
      }
      if (e.kind === 'kill' && e.target) {
        feed.push({ ...e, left: 3.4 })
        if (feed.length>3) feed.shift()
        if (e.target === selfId) killer = own ? 'SELF DESTRUCT' : 'TAKEN OUT BY  '+name(e.actor)
        else if (own) {
          marker = red
          notice = { text: (e.head ? 'HEADSHOT   ' : 'ELIMINATED   ')+name(e.target), color: gold, left: 1.55 }
        }
      }
    }
  }

  function reticle() {
    c.save()
    c.shadowColor = '#000'
    c.shadowBlur = 3
    box(-1.5,-1.5,3,3)
    box(-1,-1,2,2,white)
    for (let i=0; i<4; i++) {
      c.rotate(Math.PI/2)
      box(4+recoil*4,-2,9,4,glass)
      box(5+recoil*4,-1,7,2,white)
      if (hit>0) {
        c.save()
        c.rotate(Math.PI/4)
        box(10+hit*4,-1.5,10,3,marker)
        c.restore()
      }
    }
    if (hit>0) text(amount,29,-24,16,marker,'left')
    c.restore()
  }

  function draw(frame: Frame, dt: number) {
    const { self, state, locked, scoresOpen, started } = frame
    events(frame,dt)
    const dpr = Math.min(2,window.devicePixelRatio || 1)
    const w = Math.round(canvas.clientWidth*dpr), h = Math.round(canvas.clientHeight*dpr)
    if (!w || !h) return
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    const scale = Math.min(h/600,w/560,Math.max(dpr,h/780))
    const edge = w/scale/2-24, floor = h/scale/2-22
    c.setTransform(1,0,0,1,0,0)
    c.clearRect(0,0,w,h)
    c.setTransform(h/880,0,0,h/880,w/2,h*.57)
    if (self.hp>0) weapon(self,dt,recoil,equip,recoil>0 ? fired : self.weapon)
    if (damage>0) {
      c.setTransform(h/740,0,0,h/740,w/2,h/2)
      const shade = c.createRadialGradient(0,0,165,0,0,485)
      shade.addColorStop(0,'#e63f2200')
      shade.addColorStop(1,'#e63f22ab')
      c.globalAlpha = damage
      c.fillStyle = shade
      c.fillRect(-w/h*370,-370,w/h*740,740)
      if (Number.isFinite(direction)) {
        c.rotate(direction+self.yaw)
        c.strokeStyle = red
        c.lineWidth = 6
        c.beginPath()
        c.arc(0,0,92,-1.99,-1.15)
        c.stroke()
      }
      c.globalAlpha = 1
    }
    c.setTransform(scale,0,0,scale,w/2,0)
    scoreBar(state.players,self,state.time)
    if (edge>405 && !scoresOpen) feed.forEach((e,i) => {
      const y = 31+i*30
      c.globalAlpha = Math.min(1,e.left*3)
      box(edge-242,y-13,242,26)
      text(shortName(e.actor),edge-150,y,14,color(e.actor),'right',86)
      text(weaponNames[e.weapon!],edge-121,y,11)
      text(shortName(e.target!),edge-92,y,14,color(e.target!),'left',86)
      c.globalAlpha = 1
    })
    c.setTransform(scale,0,0,scale,w/2,h/2)
    if (scoresOpen) { scoreboard(state.players); return }
    vitals(self,edge,floor)
    if (self.hp>0) {
      reticle()
      if (notice || self.invuln>0) {
        box(-129,54,258,30)
        text(notice?.text ?? 'SPAWN PROTECTION',0,69,15,notice?.color ?? shield,'center',236)
      }
    } else {
      box(-163,-49,326,86)
      text(killer || 'ELIMINATED',0,-24,16,red,'center',300)
      text('RESPAWN IN '+Math.ceil(self.respawn),0,8,22)
    }
    if (frame.countdown > 0) {
      box(-77,-140,154,70)
      box(-77,-73,154 * frame.countdown / 3,3,gold)
      text('STARTING IN',0,-123,13,gold)
      text(Math.ceil(frame.countdown),0,-95,32)
    }
    if (!started || !locked) controls(floor-150,started)
  }
  return { draw, trigger, adjust, turnRate: () => sensitivity * .00024, unlock: sound.unlock }
}
