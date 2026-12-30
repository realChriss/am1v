import { useEffect, useRef, useState, type RefObject } from 'react'
import { startRoom, type Room } from '../room'
import { FONTS } from '../room/raster'

const CALM = '(prefers-reduced-motion: reduce)'
const FONT_WAIT_MS = 1500

type RoomOptions = {
  rootRef: RefObject<HTMLElement | null>
  hostRef: RefObject<HTMLElement | null>
  videoRef: RefObject<HTMLVideoElement | null>
  enabled: boolean
  bass: () => number
  entered: boolean
  slide: number
}

export type View = 'dark' | 'sketch' | 'room' | 'flat'

export function useRoom({ rootRef, hostRef, videoRef, enabled, bass, entered, slide }: RoomOptions): View {
  const roomRef = useRef<Room>(null)
  const [view, setView] = useState<View>('dark')

  useEffect(() => {
    const host = hostRef.current
    const root = rootRef.current
    const video = videoRef.current
    if (!host || !root || !video || !enabled) return

    const canvas = document.createElement('canvas')
    let open = true

    const close = () => {
      open = false
      window.clearTimeout(timer)
      roomRef.current?.release()
      roomRef.current = null
      canvas.remove()
    }
    const giveUp = (error: unknown) => {
      if (!open) return
      console.warn('[room]', error)
      close()
      setView('flat')
    }
    const begin = () => {
      if (!open || roomRef.current) return
      const calm = window.matchMedia(CALM).matches
      host.append(canvas)
      try {
        roomRef.current = startRoom({ root, canvas, video, calm, bass, onReady: () => setView('room'), onFail: giveUp })
        setView('sketch')
      } catch (error) {
        giveUp(error)
      }
    }

    const timer = window.setTimeout(begin, FONT_WAIT_MS)
    void Promise.allSettled(FONTS.map((f) => document.fonts.load(f, 'am1v'))).then(() => {
      if (roomRef.current) roomRef.current.measure()
      else begin()
    })

    return close
  }, [rootRef, hostRef, videoRef, enabled, bass])

  useEffect(() => {
    if (entered) roomRef.current?.strike()
  }, [entered])

  useEffect(() => {
    roomRef.current?.goTo(slide)
  }, [slide])

  // room styles change the layout, so measure again once they apply
  useEffect(() => {
    if (view === 'sketch' || view === 'room') roomRef.current?.measure()
  }, [view, entered])

  return enabled ? view : 'flat'
}
