import { MARK_TEXT, SYMBOLS } from '../content'

type HeroProps = { active: boolean }

export default function Hero({ active }: HeroProps) {
  return (
    <section className="am-pane am-hero" data-active={active || undefined} inert={!active}>
      <h1 className="am-mark" data-surface="mark">
        {MARK_TEXT}
      </h1>

      <div className="am-plaque" data-surface="plaque">
        <div>
          <p className="am-role">Web Developer &amp; Software Enthusiast</p>
          <p className="am-meta">21, Germany</p>
        </div>

        <nav className="am-symbols" aria-label="Elsewhere">
          {SYMBOLS.map(({ name, href, Icon }) => (
            <a key={name} href={href} target="_blank" rel="noopener noreferrer">
              <span className="am-icon">
                <Icon />
              </span>
              {name}
            </a>
          ))}
        </nav>
      </div>
    </section>
  )
}
