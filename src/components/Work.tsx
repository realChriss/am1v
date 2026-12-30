import { PROJECTS } from '../content'

type WorkProps = { active: boolean }

export default function Work({ active }: WorkProps) {
  return (
    <section
      className="am-pane"
      data-active={active || undefined}
      aria-labelledby="am-work-title"
      inert={!active}
    >
      <div className="am-wall" data-surface="work">
        <h2 id="am-work-title">
          <span data-gl="dom">Projects</span>
        </h2>

        <ul>
          {PROJECTS.map(({ name, blurb, href, Icon }) => (
            <li key={name} data-item>
              <a href={href} target="_blank" rel="noopener noreferrer">
                <span className="am-icon" data-gl="room" aria-hidden="true">
                  <Icon />
                </span>
                <span className="am-name">
                  <span data-gl="room">{name}</span>
                </span>
                <span className="am-blurb">
                  <span data-gl="dom">{blurb}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
