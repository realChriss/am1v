import { useEffect, useState } from 'react'

const SLIDES = 3
const SLIDE_LOCK_MS = 300
const WHEEL_ARM_PX = 50
const WHEEL_IDLE_MS = 600
const COAST_RATIO = 0.8
const COAST_MAX_MS = 6000
const PEAK_WINDOW_MS = 400
const SWIPE_PX = 48
const LINE_PX = 16
const KEY_STEP_PX = 64

const STEPS: Record<string, number> = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }

const pixels = (event: WheelEvent) =>
  event.deltaMode === 1
    ? event.deltaY * LINE_PX
    : event.deltaMode === 2
      ? event.deltaY * window.innerHeight
      : event.deltaY

const zoomed = () => (window.visualViewport?.scale ?? 1) > 1.01

function scrollable(step: number) {
  const pane = document.querySelector<HTMLElement>('.am-pane[data-active]')
  if (!pane) return null
  const left = step > 0 ? pane.scrollHeight - pane.clientHeight - pane.scrollTop : pane.scrollTop
  return left > 1 ? pane : null
}

const inVolume = (target: EventTarget | null) => target instanceof Element && target.closest('.am-volume') !== null

export function useDeck({ enabled }: { enabled: boolean }) {
  const [slide, setSlide] = useState(0)

  useEffect(() => {
    if (!enabled) return
    const events = new AbortController()
    const { signal } = events
    const go = (step: number) => setSlide((s) => Math.min(SLIDES - 1, Math.max(0, s + step)))

    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || inVolume(event.target)) return
      const step = STEPS[event.key]

      if (event.key === 'Home') setSlide(0)
      else if (event.key === 'End') setSlide(SLIDES - 1)
      else if (step) {
        const pane = scrollable(step)
        const paged = event.key.startsWith('Page')
        if (pane) pane.scrollBy({ top: step * (paged ? pane.clientHeight * 0.9 : KEY_STEP_PX) })
        else go(step)
      } else return

      event.preventDefault()
    }

    let from: { x: number; y: number; held: Record<number, boolean> } | null = null
    const onStart = (event: TouchEvent) => {
      const [t] = event.touches
      const free = event.touches.length === 1 && !zoomed() && !inVolume(event.target)
      from = free ? { x: t.clientX, y: t.clientY, held: { [-1]: !!scrollable(-1), 1: !!scrollable(1) } } : null
    }
    const onEnd = (event: TouchEvent) => {
      if (!from) return
      const [t] = event.changedTouches
      const dy = from.y - t.clientY
      const step = Math.sign(dy)
      if (Math.abs(dy) > SWIPE_PX && Math.abs(dy) > Math.abs(from.x - t.clientX) * 1.3 && !from.held[step]) go(step)
      from = null
    }

    let armed = 0
    let lastWheel = 0
    let lockUntil = 0
    let coastUntil = 0
    let peakNow = 0
    let peakWas = 0
    let peakAt = 0
    const onWheel = (event: WheelEvent) => {
      // touchpad pinch arrives as wheel + ctrlKey
      if (event.ctrlKey || zoomed() || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return

      const now = event.timeStamp
      const idle = now - lastWheel > WHEEL_IDLE_MS
      lastWheel = now

      const delta = pixels(event)
      const mag = Math.abs(delta)

      if (idle) {
        armed = 0
        coastUntil = 0
        peakWas = 0
        peakNow = 0
        peakAt = now
      }

      if (now - peakAt > PEAK_WINDOW_MS) {
        peakWas = peakNow
        peakNow = 0
        peakAt = now
      }
      peakNow = Math.max(peakNow, mag)

      if (now < lockUntil) return
      if (now < coastUntil && mag < Math.max(peakWas, peakNow) * COAST_RATIO) return

      const step = Math.sign(delta)
      if (step !== Math.sign(armed)) armed = 0
      armed += delta
      if (Math.abs(armed) < WHEEL_ARM_PX) return

      armed = 0
      if (scrollable(step)) return
      lockUntil = now + SLIDE_LOCK_MS
      coastUntil = now + COAST_MAX_MS
      go(step)
    }

    window.addEventListener('keydown', onKey, { signal })
    window.addEventListener('touchstart', onStart, { signal, passive: true })
    window.addEventListener('touchend', onEnd, { signal, passive: true })
    window.addEventListener('wheel', onWheel, { signal, passive: true })
    return () => events.abort()
  }, [enabled])

  return { slide, setSlide }
}
