import { type Pose, steer } from './route'

const pose = (x: number, y: number, z: number): Pose => ({ x, y, z, yaw: 0, pitch: 0, tan: 0.4 })
// measured in the page at these window sizes
const HALLS = {
  '1440x900': { m: { letters: 4.6, top: 3.32, block: 4.95, base: 0.56, side: 7.6 }, shots: [pose(0, 2.4, 10.27), pose(-7.6, 2.29, -13), pose(0, 5.74, -3.78)] },
  '390x844': { m: { letters: 4.6, top: 5.88, block: 4.96, base: 3.12, side: 6 }, shots: [pose(0, 8, 19.71), pose(-6, 3.89, -9), pose(0, 6.64, -4.66)] },
  '320x568': { m: { letters: 4.6, top: 7.26, block: 4.95, base: 4.5, side: 6 }, shots: [pose(0, 8, 16.22), pose(-6, 4.09, -9), pose(0, 6.64, -4.66)] },
  '844x390': { m: { letters: 4.6, top: 4.22, block: 7.48, base: 1.46, side: 7.6 }, shots: [pose(0, 2.4, 10.27), pose(-7.6, 2.62, -13), pose(0, 5.74, -3.78)] },
  '1100x1000': { m: { letters: 4.6, top: 3.53, block: 4.95, base: 0.77, side: 7.6 }, shots: [pose(0, 2.4, 14.73), pose(-7.6, 2.27, -13), pose(0, 5.74, -3.78)] },
}
let bad = 0
for (const [name, { m, shots }] of Object.entries(HALLS))
  for (const fps of [30, 60, 165])
    for (const [a, b, c, turn] of [[0, 1], [1, 0], [0, 2], [2, 0], [1, 2], [2, 1], [0, 1, 2, 0.3], [1, 0, 2, 0.5], [2, 1, 0, 0.3], [0, 2, 0, 0.6]]) {
      const cam = { ...shots[a] }
      const vel = pose(0, 0, 0)
      vel.tan = 0
      let hit = false
      let peak = cam.y
      let jolt = 0
      for (let i = 0; i < fps * 5; i++) {
        const goal = shots[c !== undefined && i / fps > turn! ? c : b]
        const was = { ...vel }
        steer(cam, vel, goal, m, 0.62, 1 / fps)
        const x = Math.abs(cam.x)
        hit ||= Math.abs(cam.z) < 0.85 && ((x < m.letters && cam.y < m.top) || (x < m.block && cam.y < m.base))
        peak = Math.max(peak, cam.y)
        if (c === undefined) jolt = Math.max(jolt, Math.abs(vel.z - was.z) * fps)
      }
      const end = shots[c ?? b]
      const lost = Math.hypot(cam.x - end.x, cam.y - end.y, cam.z - end.z) > 0.1
      const hump = c === undefined && name !== '320x568' ? peak - Math.max(shots[a].y, end.y) : 0
      if (hit || lost || hump > 0.05 || jolt > 11.5 * Math.abs(shots[a].z - end.z)) {
        bad++
        console.error(name, fps, [a, b, c].join('>'), { hit, lost, hump, jolt })
      }
    }
if (bad) throw new Error(`${bad} bad walks`)
console.log('route: ok')
