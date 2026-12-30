import { MARK_TEXT } from '../content'


export const FONTS = ['700 100px Outfit', '900 100px Archivo', '700 40px Archivo', '400 16px Sora']
export const fontState = () => FONTS.map((f) => document.fonts.check(f)).join()

function place(el: HTMLElement, root: HTMLElement) {
  let x = 0
  let y = 0
  let node: HTMLElement | null = el
  while (node && node !== root) {
    x += node.offsetLeft
    y += node.offsetTop
    node = node.offsetParent as HTMLElement | null
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight }
}

function setFont(ctx: CanvasRenderingContext2D, el: HTMLElement, px: number) {
  const css = getComputedStyle(el)
  ctx.font = `${css.fontWeight} ${px}px ${css.fontFamily}`
  const stretch = parseFloat(css.fontStretch)
  if ('fontStretch' in ctx)
    ctx.fontStretch =
      stretch >= 120 ? 'expanded' : stretch > 105 ? 'semi-expanded' : stretch < 70 ? 'extra-condensed' : 'normal'
}

const loadSvg = (svg: SVGElement, w: number, h: number, color: string) =>
  new Promise<HTMLImageElement | null>((done) => {
    const copy = svg.cloneNode(true) as SVGElement
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    copy.setAttribute('width', String(w))
    copy.setAttribute('height', String(h))
    copy.setAttribute('style', `color:${color}`)
    const img = new Image()
    img.addEventListener('load', () => done(img))
    img.addEventListener('error', () => done(null))
    img.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`
  })

function baseline(ctx: CanvasRenderingContext2D, el: HTMLElement) {
  setFont(ctx, el, parseFloat(getComputedStyle(el).fontSize))
  const m = ctx.measureText(el.textContent ?? '')
  const box = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent
  return { width: m.width, y: (el.offsetHeight - box) / 2 + m.fontBoundingBoxAscent }
}

// red: drawn by the room (data-gl="room"); green: drawn by the DOM, only mirrored in water
export async function rasterPanel(root: HTMLElement, maxSize: number) {
  const w = root.offsetWidth
  const h = root.offsetHeight
  const scale = Math.min(2.5, maxSize / Math.max(w, h, 1))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(scale, scale)
  ctx.globalCompositeOperation = 'lighter'

  await Promise.all(
    [...root.querySelectorAll<HTMLElement>('[data-gl]')].map(async (el) => {
      const color = el.dataset.gl === 'room' ? '#f00' : '#0f0'
      const r = place(el, root)
      const svg = el.querySelector('svg')
      if (svg) {
        const img = await loadSvg(svg, r.w * scale, r.h * scale, color)
        if (img) ctx.drawImage(img, r.x, r.y, r.w, r.h)
        return
      }
      ctx.save()
      const base = baseline(ctx, el)
      ctx.translate(r.x, r.y + base.y)
      ctx.scale(r.w / Math.max(1, base.width), 1)
      ctx.fillStyle = color
      ctx.fillText(el.textContent ?? '', 0, 0)
      ctx.restore()
    }),
  )
  return canvas
}

export const itemRects = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('[data-item]')].map((el) => ({ el, rect: place(el, root) }))

function edt(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0
  v[0] = 0
  z[0] = -1e20
  z[1] = 1e20
  for (let q = 1; q < n; q++) {
    let s = 0
    do {
      const p = v[k]
      s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p)
    } while (s <= z[k] && --k > -1)
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = 1e20
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++
    out[q] = (q - v[k]) ** 2 + f[v[k]]
  }
}

function distances(grid: Float64Array, w: number, h: number) {
  const n = Math.max(w, h)
  const f = new Float64Array(n)
  const d = new Float64Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x]
    edt(f, h, d, v, z)
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y]
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x]
    edt(f, w, d, v, z)
    for (let x = 0; x < w; x++) grid[y * w + x] = Math.sqrt(d[x])
  }
}

const FIELD_W = 1024
const FIELD_PAD = 48
const FAR = 1e10

const MARK_FONT = "700 100px 'Outfit'"

function layMark(ctx: CanvasRenderingContext2D, metres: number) {
  ctx.font = MARK_FONT
  const all = ctx.measureText(MARK_TEXT)
  const k = metres / (all.actualBoundingBoxLeft + all.actualBoundingBoxRight)
  const spans = [...MARK_TEXT].map((letter, i) => {
    const m = ctx.measureText(letter)
    const x = ctx.measureText(MARK_TEXT.slice(0, i + 1)).width - m.width + all.actualBoundingBoxLeft
    return [(x - m.actualBoundingBoxLeft) * k, (x + m.actualBoundingBoxRight) * k]
  })
  return { k, x: all.actualBoundingBoxLeft, height: all.actualBoundingBoxAscent * k, spans }
}

export function markShape(metres: number, color: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const { k, x, height } = layMark(ctx, metres)
  const px = canvas.width / metres
  canvas.height = Math.ceil(height * px)
  ctx.scale(k * px, k * px)
  ctx.font = MARK_FONT
  ctx.fillStyle = color
  ctx.fillText(MARK_TEXT, x, height / k)
  return canvas
}

export function markField(metres: number) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  const w = FIELD_W
  const px = (w - FIELD_PAD * 2) / metres
  const lay = layMark(ctx, metres)
  const h = Math.ceil(lay.height * px) + FIELD_PAD * 2
  canvas.width = w
  canvas.height = h
  ctx.setTransform(lay.k * px, 0, 0, lay.k * px, FIELD_PAD, h - FIELD_PAD)
  ctx.font = MARK_FONT
  ctx.fillText(MARK_TEXT, lay.x, 0)

  const { data: rgba } = ctx.getImageData(0, 0, w, h)
  const outer = new Float64Array(w * h)
  const inner = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] / 255
    outer[i] = a >= 1 ? 0 : a <= 0 ? FAR : Math.max(0, 0.5 - a) ** 2
    inner[i] = a <= 0 ? 0 : a >= 1 ? FAR : Math.max(0, a - 0.5) ** 2
  }
  distances(outer, w, h)
  distances(inner, w, h)

  const unit = metres / (w - FIELD_PAD * 2)
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      data[(h - 1 - y) * w + x] = (outer[i] - inner[i]) * unit
    }
  // smooths pixel steps that show as streaks on the lit flanks
  for (const step of [1, w, 1, w, 2, 2 * w]) {
    const was = data.slice()
    for (let i = step; i < data.length - step; i++) data[i] = (was[i - step] + 2 * was[i] + was[i + step]) / 4
  }
  // metres; box: x, y from baseline, w, h; spans: left, right per letter
  return {
    data,
    w,
    h,
    box: [-metres / 2 - FIELD_PAD * unit, -FIELD_PAD * unit, w * unit, h * unit],
    height: lay.height,
    spans: lay.spans.map((s) => s.map((x) => x - metres / 2)),
  }
}
