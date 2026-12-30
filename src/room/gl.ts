import { CONCRETE, ENLARGE, FRAME, FULL, GRADE, METER, RAIN_FS, RAIN_VS, RIPPLE, ROOM_FS, ROOM_VS, SETTLE, SMALL, variant, VEIL } from './shaders'

export const POOL = 512
export const FRAME_W = 1024
export const FRAME_H = 512

export type Program = { p: WebGLProgram; sent: WebGLSync | null; u: (name: string) => WebGLUniformLocation | null }

// createShader returns null on a lost context; the contextlost/restored handlers deal with it
export function link(gl: WebGL2RenderingContext, vs: string, fs: string): Program {
  const p = gl.createProgram()
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)
    if (!s) break
    gl.shaderSource(s, src)
    gl.compileShader(s)
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  const sent = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  gl.flush()
  const seen = new Map<string, WebGLUniformLocation | null>()
  return {
    p,
    sent,
    u(name) {
      if (!seen.has(name)) seen.set(name, gl.getUniformLocation(p, name))
      return seen.get(name) ?? null
    },
  }
}

export function linked(gl: WebGL2RenderingContext, list: Program[]) {
  if (gl.isContextLost()) return false
  // COMPLETION_STATUS itself blocks behind queued compiles, so check the fence first
  const last = list[list.length - 1].sent
  if (last && gl.getSyncParameter(last, gl.SYNC_STATUS) !== gl.SIGNALED) return false
  const ext = gl.getExtension('KHR_parallel_shader_compile')
  return !ext || list.every(({ p }) => gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR) as boolean)
}

export function check(gl: WebGL2RenderingContext, { p }: Program) {
  const log = gl.getProgramInfoLog(p)
  if (gl.getProgramParameter(p, gl.LINK_STATUS) || gl.isContextLost()) {
    // ANGLE can report success and still fail on first draw; only the log shows it
    if (log?.includes('error')) console.warn('[room] shader', log)
    return
  }
  const logs = (gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s))
  throw new Error(`${log} ${logs.join(' ')}`)
}

export const compile = (gl: WebGL2RenderingContext) => ({
  frame: link(gl, FULL, FRAME),
  meter: link(gl, FULL, METER),
  concrete: link(gl, FULL, CONCRETE),
  ripple: link(gl, FULL, RIPPLE),
  light: link(gl, ROOM_VS, variant(ROOM_FS, 'LIGHT_PASS')),
  lite: link(gl, ROOM_VS, variant(ROOM_FS, 'LITE')),
  rain: link(gl, RAIN_VS, RAIN_FS),
  mist: link(gl, ROOM_VS, variant(ROOM_FS, 'MIST_PASS 8')),
  settle: link(gl, FULL, SETTLE),
  small: link(gl, FULL, SMALL),
  veil: link(gl, FULL, VEIL),
  grade: link(gl, FULL, GRADE),
  enlarge: link(gl, FULL, ENLARGE),
})

export type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer; rb: WebGLRenderbuffer | null; w: number; h: number }

export function build(gl: WebGL2RenderingContext, programs: ReturnType<typeof compile>) {
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float'))
    throw new Error('no float targets')

  const texture = (filter: number, wrap: number = gl.CLAMP_TO_EDGE) => {
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
    return tex
  }

  const target = (w: number, h: number, filter: number, depth = false, wrap?: number, format: number = gl.RGBA16F): Target => {
    const tex = texture(filter, wrap)
    const mips = filter === gl.LINEAR_MIPMAP_LINEAR ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1
    gl.texStorage2D(gl.TEXTURE_2D, mips, format, w, h)
    const fbo = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    const rb = depth ? gl.createRenderbuffer() : null
    if (rb) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb)
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb)
    }
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    return { tex, fbo, rb, w, h }
  }

  const blank = (filter: number) => {
    const tex = texture(filter)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]))
    return tex
  }

  Object.values(programs).forEach((p) => check(gl, p))

  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)

  const concrete = target(512, 512, gl.LINEAR_MIPMAP_LINEAR, false, gl.REPEAT)
  gl.viewport(0, 0, 512, 512)
  gl.useProgram(programs.concrete.p)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  gl.bindTexture(gl.TEXTURE_2D, concrete.tex)
  gl.generateMipmap(gl.TEXTURE_2D)

  return {
    ...programs,
    target,
    concreteTex: concrete.tex,
    film: target(FRAME_W, FRAME_H, gl.LINEAR_MIPMAP_LINEAR),
    meters: [target(9, 1, gl.NEAREST), target(9, 1, gl.NEAREST)],
    pools: [target(POOL, POOL, gl.LINEAR), target(POOL, POOL, gl.LINEAR)],
    video: blank(gl.LINEAR),
    mark: blank(gl.LINEAR),
    wall: blank(gl.LINEAR_MIPMAP_LINEAR),
    floor: blank(gl.LINEAR_MIPMAP_LINEAR),
    hdr: null as Target | null,
    small2: null as Target | null,
    mistRaw: null as Target | null,
    mistMap: null as Target | null,
    picture: null as Target | null,
    veilMap: null as Target | null,
    lightMap: target(384, 64, gl.LINEAR),
    full: null as Program | null,
    fullState: 'pending' as 'pending' | 'ready' | 'broken',
  }
}
