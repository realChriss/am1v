import { MARK_TEXT } from '../content'

const PLACES = [MARK_TEXT, 'Projects', 'Skills']

type DeckNavProps = {
  active: boolean
  slide: number
  onGo: (slide: number) => void
}

export default function DeckNav({ active, slide, onGo }: DeckNavProps) {
  return (
    <nav className="am-nav" aria-label="Pages" inert={!active}>
      {PLACES.map((name, i) => (
        <button
          key={name}
          type="button"
          onClick={() => onGo(i)}
          aria-current={i === slide ? 'page' : undefined}
        >
          {name}
        </button>
      ))}
    </nav>
  )
}
