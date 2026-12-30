// metres; water surface y = 0, screen towards -z
export const WORLD = {
  WALL_X: 15,
  CEIL: 17.5,
  Z_FAR: -26,
  Z_BACK: 34,
  SCR_W: 27,
  SCR_H: 15.1875,
  SCR_Y: 1.9,
  SCR_Z: -23,
  SCR_R: 34,
  MARK_W: 9.2,
  LEDGE_D: 1.6,
  DEPTH: 0.22,
}

const glsl = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n))

export const WORLD_GLSL = Object.entries(WORLD)
  .map(([k, v]) => `const float ${k} = ${glsl(v)};`)
  .join('\n')
