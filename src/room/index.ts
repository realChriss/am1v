import { build, check, compile, FRAME_H, FRAME_W, link, linked, POOL, type Program, type Target } from './gl'
import { createQuality, TIERS } from './quality'
import { type Pose, follow, steer } from './route'
import { fontState, itemRects, markField, markShape, rasterPanel } from './raster'
import { ROOM_FS, ROOM_VS } from './shaders'
import { WORLD } from './world'

const TRIAL_PIXELS = 520_000
const TRIAL_FRAMES = 5
const POOL_SPAN = 22
const POOL_STEP = 1 / 60
const DROPS = 12
const STREAKS = 700
const RESCUE_MS = 3000
const LETTER_Z = 0.4
const LETTER_D = 0.4
const LEDGE_Z = 0.8
const BAR = 60

type Vec3 = [number, number, number]
type Surface = { el: HTMLElement; o: Vec3; ax: Vec3; ay: Vec3; k: number; w?: number; h?: number; css?: string }

export type RoomOptions = {
  root: HTMLElement
  canvas: HTMLCanvasElement
  video: HTMLVideoElement
  calm: boolean
  bass: () => number
  onReady: () => void
  onFail: (reason: unknown) => void
}

export type Room = ReturnType<typeof startRoom>

const fit = (el: HTMLElement, w: number, h: number) => Math.min(1, w / el.offsetWidth, h / el.offsetHeight)
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau)

export function startRoom({ root, canvas, video, calm, bass, onReady, onFail }: RoomOptions) {
  const pin = Number.parseInt(new URLSearchParams(window.location.search).get('q') ?? '', 10)
  const fixed = TIERS[pin] ? pin : null
  const context = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: fixed === null,
  })
  if (!context) throw new Error('no webgl2')
  const gl = context
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float'))
    throw new Error('no float targets')
  let programs = compile(gl)
  let g: ReturnType<typeof build> | null = null

  const quality = createQuality(fixed)
  const idle: number[] = []
  let trials = 0
  let trialMs = Infinity
  let live = false
  const events = new AbortController()
  const { signal } = events

  let raf = 0
  let last = 0
  let clock = 0
  let resized = true
  let measureId = 0
  let released = false

  let place = 0
  let entered = false
  let struckAt = -1
  let fade = 1
  let snap = true
  let trembling = 0
  const show = [0, 0]

  let shots: Pose[] = []
  let gateShot: Pose | null = null
  const cam: Pose = { x: 0, y: 2, z: 20, yaw: 0, pitch: 0, tan: 0.45 }
  const vel: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, tan: 0 }
  const lean = { x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0, reach: 0.9 }

  let surfaces: Surface[] = []
  let hotEls: { el: HTMLElement; slot: number; on?: boolean }[] = []
  let hotDue = true
  let field: ReturnType<typeof markField> = null
  let shape: HTMLCanvasElement | null = null
  let fonts = ''
  let panelKey = ''
  let panels: HTMLCanvasElement[] = []
  let frameDue = true
  let framedAt = -1
  let framedLit = -1
  const heat = new Float32Array(13)
  const items = new Float32Array(13 * 4)
  let markBox = [-6.5, 0, 13, 6]
  const letters = new Float32Array(16)
  let plinthH = 1
  let plinthW = 5
  let wallBox = [0, 0, 1, 1]
  let floorBox = [0, 0, 1, 1]

  const pool = { x: 0, z: 3 }
  let poolDue = 0
  let queue: number[][] = []
  const drops = new Float32Array(DROPS * 4)

  const find = (name: string) => root.querySelector<HTMLElement>(`[data-surface="${name}"]`)

  const uploadField = () => {
    if (!g || !field) return
    gl.bindTexture(gl.TEXTURE_2D, g.mark)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, field.w, field.h, 0, gl.RED, gl.FLOAT, field.data)
  }
  const stand = () => {
    if (field) markBox = [field.box[0], field.box[1] + plinthH, field.box[2], field.box[3]]
  }
  const carve = () => {
    field ??= markField(WORLD.MARK_W)
    if (!field) throw new Error('no 2d canvas')
    field.spans.forEach(([l, r], i) => letters.set([l, r, LETTER_Z - LETTER_D, LETTER_D], i * 4))
    stand()
    uploadField()
  }
  const uploadPanels = () => {
    if (!g || !panels.length) return
    upload(g.wall, panels[0])
    upload(g.floor, panels[1])
  }

  const upload = (tex: WebGLTexture, src: HTMLCanvasElement) => {
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  const measure = () => {
    const mark = find('mark')
    const plaque = find('plaque')
    const work = find('work')
    const skills = find('skills')
    if (!mark || !plaque || !work || !skills) return
    const id = ++measureId
    const W = window.innerWidth
    const H = window.innerHeight
    const tall = W / H < 0.8
    surfaces = []

    if (fonts !== fontState()) {
      fonts = fontState()
      field = null
      if (!live) {
        shape?.remove()
        shape = null
      }
      if (g) carve()
    }

    const tan = Math.tan((tall ? 1.08 : 0.84) / 2)
    const k = WORLD.MARK_W / mark.offsetWidth
    const d = (H * k) / (2 * tan)
    const hero: Pose = { x: 0, y: tall ? 8 : 2.4, z: LETTER_Z + d, yaw: 0, pitch: tall ? -0.17 : 0.025, tan }
    gateShot = { ...hero, y: hero.y - 0.6, z: hero.z + (tall ? 5 : 3.5) }

    const lk = (k * (d + LETTER_Z - LEDGE_Z)) / d
    const pw = plaque.offsetWidth * lk
    plinthH = plaque.offsetHeight * lk
    plinthW = Math.max(pw, WORLD.MARK_W) / 2 + 0.35
    stand()
    if (!live && !shape) {
      shape = markShape(WORLD.MARK_W, '#232321')
      shape.style.cssText = `width:${shape.width}px;height:${shape.height}px;inset:0 auto auto 0;transform-origin:0 0`
      canvas.after(shape)
    }
    if (shape) {
      const sk = WORLD.MARK_W / shape.width
      surfaces.push({ el: shape, o: [-WORLD.MARK_W / 2, plinthH + shape.height * sk, LETTER_Z], ax: [1, 0, 0], ay: [0, -1, 0], k: sk })
    }
    // Outfit baseline: 0.87em at line-height 1
    surfaces.push({
      el: mark,
      o: [-WORLD.MARK_W / 2, plinthH + mark.offsetHeight * 0.87 * k, LETTER_Z],
      ax: [1, 0, 0],
      ay: [0, -1, 0],
      k,
    })
    const P = LEDGE_Z
    surfaces.push({ el: plaque, o: [-pw / 2, plinthH, P], ax: [1, 0, 0], ay: [0, -1, 0], k: lk })
    const gate = find('gate')
    if (gate)
      surfaces.push({
        el: gate,
        o: [(-gate.offsetWidth * lk) / 2, plinthH / 2 + (gate.offsetHeight * lk) / 2, P],
        ax: [1, 0, 0],
        ay: [0, -1, 0],
        k: lk,
      })

    const turn = tall ? 0.05 : 0.4
    const D = tall ? 9 : 7.4
    const px = (2 * (D / Math.cos(turn)) * tan) / H // metres per screen pixel
    const lift = tall ? H * 0.03 : Math.max(H * 0.06, BAR / 2)
    const wk = px * fit(work, W * 0.94, tall ? H - 2 * BAR : (H - 80) / 1.2)
    const camZ = tall ? -9 : -13
    const ww = work.offsetWidth * wk
    const wh = work.offsetHeight * wk
    const near = camZ - D * Math.tan(turn) + ww / 2
    const top = 0.45 + wh
    const camY = top - wh / 2 - lift * px
    wallBox = [near, top, ww, wh]
    surfaces.push({ el: work, o: [-WORLD.WALL_X, top, near], ax: [0, 0, -1], ay: [0, -1, 0], k: wk })
    const workShot: Pose = { x: D - WORLD.WALL_X, y: camY, z: camZ, yaw: turn - Math.PI / 2, pitch: 0, tan }

    const tilt = tall ? 0.98 : 0.8
    const R = 8
    const fpx = ((2 * R * tan) / H) * (tall ? 0.8 : 1)
    const fk = fpx * fit(skills, W * 0.94, (H - 2 * BAR) / 0.8)
    const fw = skills.offsetWidth * fk
    const fh = skills.offsetHeight * fk
    const fz = -9.5
    floorBox = [-fw / 2, fz - fh / 2, fw, fh]
    surfaces.push({ el: skills, o: [-fw / 2, 0, floorBox[1]], ax: [1, 0, 0], ay: [0, 0, 1], k: fk })
    const skillShot: Pose = {
      x: 0,
      y: R * Math.sin(tilt),
      z: fz + R * Math.cos(tilt) + H * (tall ? 0.05 : 0.02) * fpx,
      yaw: 0,
      pitch: -tilt,
      tan,
    }

    shots = [hero, workShot, skillShot]

    hotEls = []
    for (const [panel, from] of [[work, 0], [skills, 7]] as const) {
      itemRects(panel).forEach(({ el, rect }, i) => {
        const at = (from + i) * 4
        items[at] = rect.x / panel.offsetWidth
        items[at + 1] = rect.y / panel.offsetHeight
        items[at + 2] = rect.w / panel.offsetWidth
        items[at + 3] = rect.h / panel.offsetHeight
        hotEls.push({ el, slot: from + i, on: false })
        hotDue = true
      })
    }

    const key = [fonts, work.offsetWidth, work.offsetHeight, skills.offsetWidth, skills.offsetHeight].join()
    if (key === panelKey) return
    const max = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)
    void Promise.all([rasterPanel(work, max), rasterPanel(skills, max)]).then(([wall, floor]) => {
      if (id !== measureId || released || gl.isContextLost()) return
      panelKey = key
      panels = [wall, floor]
      uploadPanels()
    })
  }

  const discard = (t: Target) => {
    gl.deleteTexture(t.tex)
    gl.deleteFramebuffer(t.fbo)
    gl.deleteRenderbuffer(t.rb)
  }

  const resize = () => {
    if (!g) return
    const W = window.innerWidth
    const H = window.innerHeight
    const tier = TIERS[quality.tier()]
    const s = Math.min(window.devicePixelRatio || 1, 2)
    const trial = !live && trials < TRIAL_FRAMES
    const fit = trial ? Math.sqrt(TRIAL_PIXELS / (W * H)) : Math.min(1, Math.sqrt(tier.pixels / (W * H * s * s))) * s
    const w = Math.max(2, Math.round(W * fit))
    const h = Math.max(2, Math.round(H * fit))
    // assigning a canvas size clears it, even the same value
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    const cells = tier.lite ? POOL / 2 : POOL
    if (g.pools[0].w !== cells) {
      g.pools.forEach(discard)
      g.pools = [g.target(cells, cells, gl.LINEAR), g.target(cells, cells, gl.LINEAR)]
    }
    const scale = trial ? 1 : tier.scale
    const hw = Math.max(2, Math.round(w * scale))
    const hh = Math.max(2, Math.round(h * scale))
    if (g.hdr?.w === hw && g.hdr.h === hh && (g.picture === null) === (hw === w)) return
    for (const t of [g.hdr, g.small2, g.mistRaw, g.mistMap, g.veilMap, g.picture]) if (t) discard(t)
    g.hdr = g.target(hw, hh, gl.LINEAR, true)
    g.small2 = g.target(Math.ceil(hw / 4), Math.ceil(hh / 4), gl.LINEAR_MIPMAP_LINEAR)
    g.picture = hw < w ? g.target(hw, hh, gl.LINEAR, false, undefined, gl.RGBA8) : null
    g.mistRaw = g.target(g.small2.w, g.small2.h, gl.NEAREST)
    g.mistMap = g.target(g.small2.w, g.small2.h, gl.NEAREST)
    g.veilMap = g.target(Math.ceil(hw / 8), Math.ceil(hh / 8), gl.LINEAR)
  }

  const bind = (prog: Program, inputs: Record<string, WebGLTexture>) => {
    gl.useProgram(prog.p)
    Object.entries(inputs).forEach(([name, tex], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.uniform1i(prog.u(name), unit)
    })
    gl.activeTexture(gl.TEXTURE0)
  }

  const into = (t: Target | null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null)
    gl.viewport(0, 0, t ? t.w : canvas.width, t ? t.h : canvas.height)
  }

  const lamp = () => {
    if (struckAt < 0) return 0
    const t = clock - struckAt
    if (calm) return Math.min(1, t / 1.6)
    if (t < 0.1) return 0
    if (t < 0.34) return 0.3 * Math.exp(-(t - 0.1) * 9)
    return Math.min(1, 0.05 + ((t - 0.34) / 0.22) ** 2)
  }

  const basis = (p: Pose): [Vec3, Vec3, Vec3] => {
    const cy = Math.cos(p.yaw)
    const sy = Math.sin(p.yaw)
    const cp = Math.cos(p.pitch)
    const sp = Math.sin(p.pitch)
    return [[cy, 0, sy], [-sy * sp, cp, cy * sp], [sy * cp, sp, -cy * cp]]
  }

  const drop = (x: number, z: number, r: number, a: number) => {
    if (queue.length > 60) return
    queue.push([(x - pool.x) / POOL_SPAN + 0.5, (z - pool.z) / POOL_SPAN + 0.5, r, a])
  }

  const lookAt = (n: number) => {
    if (!g) return
    const [x, z] = n === 1 ? [-8, -14] : n === 2 ? [0, -10] : [0, 4]
    if (x === pool.x && z === pool.z) return
    pool.x = x
    pool.z = z
    queue = []
    for (const t of g.pools) {
      into(t)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
  }

  const stepCamera = (dt: number) => {
    const to = entered || !gateShot ? shots[place] : gateShot
    if (!to) return
    const time = struckAt >= 0 && clock - struckAt < 3 && place === 0 ? 1.15 : 0.62
    if (snap || calm) {
      Object.assign(cam, to)
      for (const key of Object.keys(vel) as (keyof Pose)[]) vel[key] = 0
    } else {
      const letters = WORLD.MARK_W / 2
      const top = plinthH + (field?.height ?? 3)
      const side = Math.max(Math.abs(shots[1]?.x ?? 0), letters + 1)
      steer(cam, vel, to, { letters, top, block: plinthW, base: plinthH, side }, time, dt)
    }
    snap = false
    ;[lean.x, lean.vx] = follow(lean.x, lean.tx, lean.vx, 0.7, dt)
    ;[lean.y, lean.vy] = follow(lean.y, lean.ty, lean.vy, 0.7, dt)
    lean.reach += ((place === 0 ? 0.9 : 0.35) - lean.reach) * ease(dt, 0.35)
  }

  const pinSurfaces = (eye: Vec3, b: [Vec3, Vec3, Vec3], tan: number) => {
    const W = window.innerWidth
    const H = window.innerHeight
    const f = H / 2 / tan
    const project = (v: Vec3) => {
      const z = dot(v, b[2])
      return [(W / 2) * z + f * dot(v, b[0]), (H / 2) * z - f * dot(v, b[1]), z]
    }
    for (const s of surfaces) {
      const o = project([s.o[0] - eye[0], s.o[1] - eye[1], s.o[2] - eye[2]])
      const x = project(mul(s.ax, s.k))
      const y = project(mul(s.ay, s.k))
      const w = o[2]
      s.w ??= s.el.offsetWidth
      s.h ??= s.el.offsetHeight
      const mid = w + (x[2] * s.w + y[2] * s.h) / 2
      const seen = w > 0.1 && mid > 0.1
      const css = !seen
        ? ''
        : `matrix3d(${[x[0], x[1], 0, x[2], y[0], y[1], 0, y[2], 0, 0, w, 0, o[0], o[1], 0, w].map((n) => (n / w).toFixed(9)).join()})`
      if (css === s.css) continue
      s.css = css
      s.el.style.visibility = seen ? '' : 'hidden'
      if (seen) s.el.style.transform = css
    }
  }

  const tri = () => gl.drawArrays(gl.TRIANGLES, 0, 3)

  const look = (): [Vec3, [Vec3, Vec3, Vec3]] => {
    const lx = calm ? 0 : lean.x
    const ly = calm ? 0 : lean.y
    const { reach } = lean
    const b = basis({ ...cam, yaw: cam.yaw - lx * 0.018, pitch: cam.pitch - ly * 0.012 })
    const eye: Vec3 = [
      cam.x + b[0][0] * lx * reach,
      Math.max(0.5, cam.y - ly * reach * 0.35),
      cam.z + b[0][2] * lx * reach,
    ]
    return [eye, b]
  }

  const draw = (dt: number) => {
    if (!g) return
    const lit = lamp()
    const lite = TIERS[quality.tier()].lite

    // fallback clock for browsers without requestVideoFrameCallback
    if (clock - framedAt > 0.1) frameDue = true
    const fresh = frameDue && video.readyState >= 2 && lit > 0
    if (fresh) {
      frameDue = false
      framedAt = clock
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, g.video)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video)
    }
    if (fresh || calm || lit !== framedLit) {
      framedLit = lit
      into(g.film)
      bind(g.frame, { uVideo: g.video })
      gl.uniform2f(g.frame.u('uSize'), FRAME_W, FRAME_H)
      gl.uniform1f(g.frame.u('uLamp'), lit)
      gl.uniform1f(g.frame.u('uMix'), calm ? ease(dt, 1.4) : 1)
      if (calm) {
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
      }
      tri()
      gl.disable(gl.BLEND)
      gl.bindTexture(gl.TEXTURE_2D, g.film.tex)
      gl.generateMipmap(gl.TEXTURE_2D)
    }

    g.meters.reverse()
    into(g.meters[0])
    bind(g.meter, { uFrame: g.film.tex, uPrev: g.meters[1].tex })
    gl.uniform3f(g.meter.u('uRate'), ease(dt, calm ? 1 : 0.045), ease(dt, calm ? 1.5 : 0.5), ease(dt, calm ? 1.5 : 0.55))
    tri()

    poolDue = Math.min(poolDue + dt, POOL_STEP * 3)
    while (poolDue >= POOL_STEP) {
      poolDue -= POOL_STEP
      if (Math.random() < (calm ? 0.12 : entered ? 0.55 : 0.3))
        drop((Math.random() * 2 - 1) * 7, Math.random() * 10 - 3.5, 0.12 + Math.random() * 0.06, 0.012 + Math.random() * 0.014)
      if (place === 2 && Math.random() < 0.1) drop((Math.random() * 2 - 1) * 8, Math.random() * -14 - 3, 0.14, 0.03)
      if (place === 1 && Math.random() < 0.1)
        drop(Math.random() ** 2 * 5 - 14.6, -20 + Math.random() * 14, 0.13, 0.02)
      drops.fill(0)
      const falling = queue.splice(0, DROPS)
      falling.forEach((d, i) => drops.set(d, i * 4))
      g.pools.reverse()
      into(g.pools[0])
      bind(g.ripple, { uPrev: g.pools[1].tex })
      gl.uniform4fv(g.ripple.u('uDrop'), drops)
      gl.uniform1i(g.ripple.u('uDrops'), falling.length)
      gl.uniform1f(g.ripple.u('uSpan'), POOL_SPAN)
      gl.uniform1f(g.ripple.u('uSpeed'), g.pools[0].w < POOL ? 0.05 : 0.2)
      tri()
    }

    const [eye, b] = look()
    const cam9 = new Float32Array([...b[0], ...b[1], ...b[2]])
    pinSurfaces(eye, b, cam.tan)

    if (!g.hdr || !g.small2 || !g.mistRaw || !g.mistMap || !g.veilMap) return
    into(g.lightMap)
    bind(g.light, { uMeter: g.meters[0].tex })
    tri()

    into(g.hdr)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.ALWAYS)
    const r = !lite && g.full && g.fullState === 'ready' ? g.full : g.lite
    bind(r, {
      uMeter: g.meters[0].tex,
      uVideo: g.video,
      uFrame: g.film.tex,
      uMark: g.mark,
      uConcrete: g.concreteTex,
      uRipple: g.pools[0].tex,
      uWall: g.wall,
      uFloor: g.floor,
      uLight: g.lightMap.tex,
    })
    gl.uniform2f(r.u('uRes'), g.hdr.w, g.hdr.h)
    gl.uniform1f(r.u('uTime'), clock)
    gl.uniform1f(r.u('uLamp'), lit)
    gl.uniform1f(r.u('uSoft'), g.picture ? 1 + 1.2 * (1 - g.hdr.w / canvas.width) : 1)
    gl.uniform1f(r.u('uCalm'), calm ? 1 : 0)
    gl.uniform1f(r.u('uTan'), cam.tan)
    gl.uniform1f(r.u('uBass'), trembling)
    gl.uniform1f(r.u('uPlinthH'), plinthH)
    gl.uniform1f(r.u('uPlinthW'), plinthW)
    gl.uniform1f(r.u('uLedgeZ'), LEDGE_Z)
    gl.uniform3f(r.u('uPos'), ...eye)
    gl.uniformMatrix3fv(r.u('uCam'), false, cam9)
    gl.uniform4fv(r.u('uMarkBox'), markBox)
    gl.uniform4fv(r.u('uLetter'), letters)
    gl.uniform3f(r.u('uPool'), pool.x, pool.z, POOL_SPAN)
    gl.uniform4fv(r.u('uWallBox'), wallBox)
    gl.uniform4fv(r.u('uFloorBox'), floorBox)
    gl.uniform4fv(r.u('uItem'), items)
    gl.uniform1fv(r.u('uHeat'), heat)
    gl.uniform2f(r.u('uShow'), show[0], show[1] < 0.01 ? 0 : show[1])
    tri()

    if (!calm) {
      gl.depthFunc(gl.LESS)
      gl.depthMask(false)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE)
      bind(g.rain, { uMeter: g.meters[0].tex })
      gl.uniform3f(g.rain.u('uPos'), ...eye)
      gl.uniformMatrix3fv(g.rain.u('uCam'), false, cam9)
      gl.uniform2f(g.rain.u('uRes'), g.hdr.w, g.hdr.h)
      gl.uniform1f(g.rain.u('uTan'), cam.tan)
      gl.uniform1f(g.rain.u('uTime'), clock)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, STREAKS)
      gl.depthMask(true)
      gl.disable(gl.BLEND)
    }
    gl.disable(gl.DEPTH_TEST)

    into(g.mistRaw)
    const m = g.mist
    bind(m, { uMeter: g.meters[0].tex, uHdr: g.hdr.tex, uMark: g.mark, uConcrete: g.concreteTex })
    gl.uniform2f(m.u('uRes'), g.hdr.w, g.hdr.h)
    gl.uniform1f(m.u('uTime'), clock)
    gl.uniform1f(m.u('uTan'), cam.tan)
    gl.uniform3f(m.u('uPos'), ...eye)
    gl.uniformMatrix3fv(m.u('uCam'), false, cam9)
    gl.uniform4fv(m.u('uMarkBox'), markBox)
    gl.uniform1f(m.u('uPlinthH'), plinthH)
    gl.uniform1f(m.u('uPlinthW'), plinthW)
    tri()

    into(g.mistMap)
    bind(g.settle, { uMist: g.mistRaw.tex })
    tri()

    into(g.small2)
    bind(g.small, { uHdr: g.hdr.tex, uMist: g.mistMap.tex })
    gl.uniform2f(g.small.u('uSize'), g.small2.w, g.small2.h)
    tri()
    gl.bindTexture(gl.TEXTURE_2D, g.small2.tex)
    gl.generateMipmap(gl.TEXTURE_2D)

    into(g.veilMap)
    bind(g.veil, { uSmall: g.small2.tex })
    gl.uniform2f(g.veil.u('uSize'), g.veilMap.w, g.veilMap.h)
    tri()

    into(g.picture)
    bind(g.grade, { uHdr: g.hdr.tex, uMist: g.mistMap.tex, uVeil: g.veilMap.tex, uMeter: g.meters[0].tex })
    gl.uniform2f(g.grade.u('uSize'), g.hdr.w, g.hdr.h)
    gl.uniform1f(g.grade.u('uFade'), fade)
    gl.uniform1f(g.grade.u('uTime'), clock)
    tri()
    if (!g.picture) return

    into(null)
    bind(g.enlarge, { uPic: g.picture.tex })
    gl.uniform2f(g.enlarge.u('uSize'), canvas.width, canvas.height)
    tri()
  }

  const fail = (reason: unknown) => {
    stop()
    onFail(reason)
  }

  const prepare = (ms: number) => {
    if (!g) {
      idle.push(ms)
      if (!field && idle.length > 2) carve()
      if (!field || !linked(gl, Object.values(programs))) return
      g = build(gl, programs)
      uploadField()
      uploadPanels()
      if (live) return
      fade = 0
      resize()
    }
    const pixel = new Uint8Array(4)
    const from = performance.now()
    draw(0)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    trialMs = Math.min(trialMs, performance.now() - from)
    trials += 1
    if (trialMs > 500) trials = TRIAL_FRAMES
    if (trials < TRIAL_FRAMES) return
    const s = Math.min(window.devicePixelRatio || 1, 2) ** 2
    quality.start(idle, trialMs, TRIAL_PIXELS, Math.min(TIERS[0].pixels, window.innerWidth * window.innerHeight * s))
    if (quality.hopeless()) return fail('too slow')
    live = true
    resized = true
    if (entered) struckAt = clock
    shape?.animate({ opacity: [1, 0] }, { duration: calm ? 0 : 500, fill: 'forwards' }).addEventListener('finish', () => {
      shape?.remove()
      shape = null
    })
    onReady()
  }

  const refine = () => {
    if (!g || g.fullState !== 'pending' || TIERS[quality.tier()].lite) return
    if (!g.full) g.full = link(gl, ROOM_VS, ROOM_FS)
    else if (linked(gl, [g.full])) {
      try {
        check(gl, g.full)
        g.fullState = 'ready'
      } catch (error) {
        console.warn('[room] staying with the lite shader', error)
        g.fullState = 'broken'
      }
    }
  }

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop)
    const ms = last ? now - last : 16
    if (live && last && ms < quality.interval()) return
    last = now
    const dt = Math.min(ms / 1000, 0.05)
    if (!live || !g) {
      stepCamera(dt)
      const [eye, b] = look()
      pinSurfaces(eye, b, cam.tan)
      try {
        prepare(ms)
      } catch (error) {
        fail(error)
      }
      return
    }
    clock += dt
    if (quality.record(ms)) resized = true
    if (quality.hopeless()) return fail('too slow')
    if (resized) {
      resized = false
      resize()
    }

    trembling = calm ? 0 : Math.max(bass(), trembling * Math.exp(-dt * 5))
    fade = Math.min(1, fade + dt / 0.5)
    for (const item of hotEls) {
      const { el, slot } = item
      if (hotDue) item.on = el.matches(':hover') || el.querySelector(':focus-visible') !== null
      const { on } = item
      heat[slot] += ((on ? 1 : 0) - heat[slot]) * ease(dt, on ? 0.09 : 0.3)
    }
    hotDue = false
    for (const i of [0, 1]) show[i] += ((place === i + 1 ? 1 : 0) - show[i]) * ease(dt, 0.35)
    stepCamera(dt)
    try {
      refine()
      draw(dt)
    } catch (error) {
      fail(error)
    }
  }

  const stop = () => {
    cancelAnimationFrame(raf)
    raf = 0
    last = 0
  }
  const run = () => {
    if (!raf && !released && !document.hidden && !gl.isContextLost()) raf = requestAnimationFrame(loop)
  }

  let settle = 0
  window.addEventListener(
    'resize',
    () => {
      resized = true
      window.clearTimeout(settle)
      settle = window.setTimeout(() => {
        measure()
        snap = true
      }, 80)
    },
    { signal },
  )
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) stop()
      else run()
      patience()
    },
    { signal },
  )

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return
      lean.tx = (e.clientX / window.innerWidth) * 2 - 1
      lean.ty = (e.clientY / window.innerHeight) * 2 - 1
    },
    { signal, passive: true },
  )

  for (const type of ['pointerover', 'pointerout', 'focusin', 'focusout'])
    root.addEventListener(type, () => (hotDue = true), { signal, passive: true })

  const announced = () => {
    frameDue = true
    if (!released) video.requestVideoFrameCallback(announced)
  }
  if ('requestVideoFrameCallback' in video) announced()

  let rescue = 0
  const patience = () => {
    window.clearTimeout(rescue)
    if (gl.isContextLost() && !document.hidden) rescue = window.setTimeout(() => fail('context lost'), RESCUE_MS)
  }
  canvas.addEventListener(
    'webglcontextlost',
    (e) => {
      e.preventDefault()
      stop()
      patience()
    },
    { signal },
  )
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      window.clearTimeout(rescue)
      g = null
      programs = compile(gl)
      resized = true
      run()
    },
    { signal },
  )

  const release = () => {
    released = true
    stop()
    shape?.remove()
    window.clearTimeout(settle)
    window.clearTimeout(rescue)
    events.abort()
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }

  try {
    measure()
  } catch (error) {
    release()
    throw error
  }
  run()

  return {
    measure,
    strike() {
      entered = true
      if (live) struckAt = clock
    },
    goTo(n: number) {
      if (n === place) return
      place = n
      lookAt(n)
      if (quality.climb()) resized = true
      if (calm) fade = 0
    },
    release,
  }
}
