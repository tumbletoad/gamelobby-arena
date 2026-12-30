import type { Fighter, Weapon } from '../types.ts'

export const accents = { pulse: '#49e8ff', rocket: '#ff9740', rail: '#c78dff', dash: '#66ffbc' }
type Point = [number, number]
const steel = ['#94a9bb','#61788b','#344759','#1d2b37','#233340']
const dark = ['#415262','#2b3b4b','#192532','#111923','#101922']
const shell = ['#f7f5e9','#d3dbd8','#92a6ae','#586976','#526674']
const hazard = ['#ffe169','#ffc32a','#e1940e','#90490c','#a86811']

// Project each machined section from the same vanishing point. Cache the painted model.
function model(weapon: Weapon) {
  const tile = document.createElement('canvas')
  tile.width = 1240
  tile.height = 1000
  const c = tile.getContext('2d')!
  c.scale(2, 2)
  const glow = accents[weapon]
  const light = ['#dcffff', glow, glow, glow, glow]
  function face(color: string, ...points: Point[]) {
    c.beginPath()
    for (const [x, y] of points) c.lineTo(x, y)
    c.closePath()
    c.strokeStyle = c.fillStyle = color
    c.lineWidth = .7
    c.stroke()
    c.fill()
  }
  function section(x: number, y: number, w: number, h: number, bevel: number,
                   far: number, near: number, paint: string[]) {
    const l = 112 + x - w/2, t = 122 + y - h/2, r = l+w, b = t+h
    const cut = (z: number): Point[] => [
      [(r-bevel)*z,t*z], [(l+bevel)*z,t*z], [l*z,(t+bevel)*z],
      [l*z,(b-bevel)*z], [(l+bevel)*z,b*z], [(r-bevel)*z,b*z],
      [r*z,(b-bevel)*z], [r*z,(t+bevel)*z],
    ]
    const a = cut(far), d = cut(near)
    for (let i=0; i<4; i++) face(paint[i], a[i], a[i+1], d[i+1], d[i])
    face(paint[4], ...d)
  }
  const rocket = weapon === 'rocket', rail = weapon === 'rail'
  const width = rocket ? 84 : rail ? 50 : 64
  // Supporting gauntlet and ribbed cuff
  face('#131f2e',[64,500],[92,265],[144,215],[206,228],[271,306],[230,500])
  for (let i=0; i<4; i++) section(-44, 58, 40, 31, 8, 1.53+i*.13, 1.64+i*.13, steel)
  section(-52, 65, 50, 37, 8, 2.03, 2.12, hazard)
  section(-53, 65, 54, 38, 9, 2.12, 2.62, dark)
  section(-53, 65, 48, 34, 8, 2.14, 2.49, steel)
  section(-52, 48, 18, 3, 1, 2.19, 2.43, dark)
  for (let i=0; i<3; i++) section(-56+i*4,46,2,2,.5,2.24,2.37,light)
  // Barrel and cooling jacket
  for (const x of rail ? [14,-14] : [0]) {
    const w = rocket ? 67 : rail ? 20 : 37
    section(x,0,w,w,w*.28, rail ? .79 : .99,1.66,dark)
    section(x,0,w+4,w+4,w*.3,1,1.1,steel)
    section(x,0,w+2,w+2,w*.3,1.11,1.16,light)
    for (let i=0; i<4; i++) section(x,0,w+6,w+6,w*.34,1.17+i*.1,1.24+i*.1,rocket ? hazard : steel)
  }
  section(0,0,width-4,width,12,1.46,3.8,dark)
  section(0,0,width,width+4,13,1.5,2.1,shell)
  section(0,0,width+2,width+6,14,1.55,1.66,hazard)
  for (let i=0; i<3; i++) section(-width/2-1,-1+i*6,2,3,1,1.55,1.65,dark)
  for (let i=0; i<5; i++) section(-width/2,-6,3,14,1,1.73+i*.065,1.766+i*.065,dark)
  // Raised sight, illuminated channel and receiver
  const top = -width/2
  section(0,top,12,27,3,1.62,1.72,dark)
  section(0,top-9,3,5,1,1.71,1.73,light)
  section(0,0,width+8,width+3,12,2.17,2.32,steel)
  section(0,1,width+5,width+5,10,2.34,3.58,shell)
  section(0,top,33,12,4,2.15,3.6,dark)
  section(0,top-6,9,2,1,2.19,3.4,light)
  for (const x of [-14,14]) {
    section(x,top-5,6,6,2,2.26,3.4,steel)
    section(x,top-8,8,17,2,2.79,2.94,dark)
    section(x,top-11,4,5,1,2.93,2.95,light)
  }
  section(-width/2-2,0,9,31,4,2.41,3.58,steel)
  section(-width/2-6,0,4,26,2,2.48,3.57,dark)
  section(-width/2-8,-5,2,4,1,2.55,3.2,light)
  for (let i=0; i<3; i++) section(-width/2-8,4,2,5,1,2.56+i*.095,2.61+i*.095,hazard)
  // Bolts on the left chamfer and the model stencil on the receiver.
  for (const z of [2.41,3.29]) {
    const x = (114-width/2)*z, y = (126-width/2)*z
    for (const [radius,fill] of [[2.3,'#ecf6f7'],[1.9,'#3b4955'],[1,'#192634']] as const) {
      c.fillStyle = fill
      c.beginPath()
      c.ellipse(x,y,radius*z,radius*z*.68,.78,0,Math.PI*2)
      c.fill()
    }
  }
  c.save()
  c.translate((112-width/2)*2.81,(129-width/2)*2.81)
  c.transform(.72,.77,-.32,.42,0,0)
  c.fillStyle = '#263340'
  c.font = 'bold 18px monospace'
  c.fillText(rail ? 'R-8' : rocket ? 'M-5' : 'P-01',0,0)
  c.restore()
  section(0,0,width+10,width+10,13,3.43,3.51,hazard)
  section(0,0,width+12,width+12,14,3.53,4.8,dark)
  section(0,0,width+14,width+14,14,3.65,4.68,steel)
  section(0,top-7,37,8,4,3.73,4.49,dark)
  for (let i=0; i<4; i++) section(0,top-11,23,2,1,3.82+i*.14,3.88+i*.14,light)
  return tile
}

export function weaponView(c: CanvasRenderingContext2D) {
  const tiles = { pulse: model('pulse'), rocket: model('rocket'), rail: model('rail') }
  let phase = 0, sway = 0, yaw = 0
  return (self: Fighter, dt: number, recoil: number, equip: number, weapon: Weapon) => {
    const speed = Math.min(1, Math.hypot(self.vx,self.vz)/9)
    phase += dt * (self.grounded ? 2+speed*10 : 2)
    sway = Math.max(-14, Math.min(14, (sway+Math.sin(self.yaw-yaw)*55)*Math.exp(-dt*10)))
    yaw = self.yaw
    c.save()
    c.translate(sway + Math.sin(phase)*(1+speed*4)+recoil*8,
      Math.cos(phase*2)*(1+speed*3) + Math.max(-12,Math.min(self.vy*1.6,14)) + equip*100 + recoil*22)
    c.rotate(-.07*recoil)
    if (recoil > .44) {
      const color = accents[weapon]
      const flash = c.createRadialGradient(91,99,4,91,99,72)
      flash.addColorStop(0,'white')
      flash.addColorStop(.28,color)
      flash.addColorStop(1,color+'00')
      c.fillStyle = flash
      c.fillRect(19,27,144,144)
      c.fillStyle = '#faffff'
      c.beginPath()
      c.moveTo(48,52)
      for (const [x,y] of [[92,89],[131,70],[104,99],[117,131],[86,109],[54,126],[79,98]]) c.lineTo(x,y)
      c.fill()
    }
    c.drawImage(tiles[weapon],0,0,620,500)
    c.restore()
  }
}
