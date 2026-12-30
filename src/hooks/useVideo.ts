import { useCallback, useEffect, useRef, useState } from 'react'

const DESKTOP = '(hover: hover) and (pointer: fine)'
const START_VOLUME = 0.3

const startVolume = () => (window.matchMedia(DESKTOP).matches ? START_VOLUME : 1)

type Sound = { context: AudioContext; gain: GainNode; ear: AnalyserNode; bins: Uint8Array<ArrayBuffer>; floor: number }

function wire(video: HTMLVideoElement): Sound | null {
  // a media source without CORS approval outputs silence
  if (video.crossOrigin === null || video.readyState === 0) return null
  try {
    const context = new AudioContext()
    const source = context.createMediaElementSource(video)
    const ear = new AnalyserNode(context, { fftSize: 1024, smoothingTimeConstant: 0.5 })
    const gain = new GainNode(context, { gain: 0 })
    source.connect(ear)
    source.connect(gain).connect(context.destination)
    return { context, gain, ear, bins: new Uint8Array(ear.frequencyBinCount), floor: 0 }
  } catch {
    return null
  }
}

export function useVideo() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const soundRef = useRef<Sound>(null)
  const rolling = useRef(false)
  const [plain, setPlain] = useState(false)
  const [volume, setVolume] = useState(startVolume)
  const level = useRef(volume)

  const apply = useCallback(() => {
    const video = videoRef.current
    const sound = soundRef.current
    if (!video) return
    const loud = level.current > 0
    if (sound) {
      video.volume = 1
      sound.gain.gain.setTargetAtTime(level.current, sound.context.currentTime, 0.02)
      // iOS suspends the context on calls and app switches
      if (sound.context.state !== 'running') void sound.context.resume().catch(() => {})
    } else {
      video.volume = level.current
      video.muted = !loud
    }
    if (loud) video.muted = false
  }, [])

  useEffect(() => {
    level.current = volume
    apply()
  }, [apply, volume])

  const start = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    soundRef.current = wire(video)
    video.currentTime = 0
    apply()
    video.play().catch((error: unknown) => {
      if (videoRef.current !== video || (error as DOMException).name !== 'NotAllowedError') return
      video.muted = true
      setVolume(0)
      void video.play().catch(() => {})
    })
  }, [apply])

  // must run inside a user gesture
  const roll = useCallback(() => {
    if (rolling.current) return
    rolling.current = true
    start()
  }, [start])

  useEffect(() => {
    if (plain && rolling.current) start()
    return () => {
      void soundRef.current?.context.close()
      soundRef.current = null
    }
  }, [plain, start])

  useEffect(() => {
    const wake = () => {
      if (rolling.current && !document.hidden && soundRef.current?.context.state !== 'running') apply()
    }
    const back = () => {
      wake()
      if (rolling.current && !document.hidden && videoRef.current?.paused) void videoRef.current.play().catch(() => {})
    }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('pointerup', wake)
    return () => {
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('pointerup', wake)
    }
  }, [apply])

  const onError = useCallback(() => setPlain(true), [])

  const bass = useCallback(() => {
    const sound = soundRef.current
    if (!sound) return 0
    sound.ear.getByteFrequencyData(sound.bins)
    const low = (sound.bins[1] + sound.bins[2] + sound.bins[3]) / 765
    sound.floor += (low - sound.floor) * 0.03
    return Math.min(1, Math.max(0, (low - sound.floor * 0.86) * 3.2))
  }, [])

  return { videoRef, plain, onError, volume, setVolume, roll, bass }
}
