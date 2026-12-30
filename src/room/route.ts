export type Pose = { x: number; y: number; z: number; yaw: number; pitch: number; tan: number }

export function follow(cur: number, to: number, vel: number, time: number, dt: number): [number, number] {
  const w = 2 / time
  const x = w * dt
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  const off = cur - to
  if (Math.abs(off) < 2e-4 && Math.abs(vel) < 2e-4) return [to, 0]
  const tmp = (vel + w * off) * dt
  return [to + (off + tmp) * e, (vel - w * tmp) * e]
}

export type Monument = { letters: number; top: number; block: number; base: number; side: number }

const EDGE = 1.6
const TIME = 0.62

export function steer(cam: Pose, vel: Pose, to: Pose, m: Monument, time: number, dt: number) {
  const back = to.z < 0
  const crossing = back ? cam.z > -EDGE : to.z > 0 && cam.z < EDGE
  const clear = () => {
    const x = Math.abs(cam.x)
    return cam.y > m.top + 0.2 || (x > m.letters + 0.3 && (x > m.block + 0.3 || cam.y > m.base + 0.3))
  }
  const blocked = crossing && !clear()
  const goal = { ...to }
  if (crossing) {
    if (Math.max(Math.abs(cam.x), Math.abs(to.x)) < m.letters || Math.max(to.y, cam.y) > m.top + 0.4) {
      goal.y = Math.max(to.y, m.top + 0.6)
      if (cam.y < m.top + 0.2) goal.x = cam.x
    }
    else {
      goal.x = -m.side
      goal.y = Math.max(to.y, m.base + 0.6)
    }
  }
  const z = cam.z
  for (const key of Object.keys(cam) as (keyof Pose)[]) {
    const t = blocked ? (key === 'z' ? (back ? 0.8 : 1.15) : key === 'x' || key === 'y' ? 0.34 : TIME) : time
    ;[cam[key], vel[key]] = follow(cam[key], goal[key], vel[key], t, dt)
  }
  if (blocked && !clear() && (back ? z >= EDGE && cam.z < EDGE : z <= -EDGE && cam.z > -EDGE)) {
    cam.z = back ? EDGE : -EDGE
    vel.z = 0
  }
}
