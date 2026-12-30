import { useCallback, useRef, useState } from 'react'
import '../app.css'
import { VIDEO_SRC } from '../content'
import { useDeck } from '../hooks/useDeck'
import { useRoom } from '../hooks/useRoom'
import { useVideo } from '../hooks/useVideo'
import DeckNav from './DeckNav'
import Gate from './Gate'
import Hero from './Hero'
import Skills from './Skills'
import Volume from './Volume'
import Work from './Work'

const SAVE_DATA = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true

export default function Page() {
  const rootRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const [entered, setEntered] = useState(false)

  const { videoRef, plain, onError, volume, setVolume, roll, bass } = useVideo()
  const { slide, setSlide } = useDeck({ enabled: entered })
  const view = useRoom({ rootRef, hostRef, videoRef, enabled: !plain, bass, entered, slide })

  const enter = useCallback(() => {
    roll()
    setEntered(true)
  }, [roll])

  return (
    <div className={`am-page is-${view}${entered ? ' is-live' : ''}`} ref={rootRef}>
      <div className="am-room" ref={hostRef} aria-hidden="true" />
      <video
        key={plain ? 'plain' : 'cors'}
        ref={videoRef}
        className="am-video"
        src={VIDEO_SRC}
        crossOrigin={plain ? undefined : 'anonymous'}
        onError={onError}
        loop
        muted
        playsInline
        preload={SAVE_DATA ? 'none' : 'auto'}
        aria-hidden="true"
        tabIndex={-1}
      />

      <main>
        <Hero active={entered && slide === 0} />
        <Work active={entered && slide === 1} />
        <Skills active={entered && slide === 2} />
      </main>

      <DeckNav active={entered} slide={slide} onGo={setSlide} />
      <Volume value={volume} onChange={setVolume} active={entered} />

      {!entered && view !== 'dark' && <Gate onEnter={enter} />}
    </div>
  )
}
