import { SKILLS } from '../content'

type SkillsProps = { active: boolean }

export default function Skills({ active }: SkillsProps) {
  return (
    <section
      className="am-pane"
      data-active={active || undefined}
      aria-labelledby="am-skills-title"
      inert={!active}
    >
      <div className="am-bed" data-surface="skills">
        <h2 id="am-skills-title">
          <span data-gl="room">Skills</span>
        </h2>

        <ul>
          {SKILLS.map(({ name, Icon }) => (
            <li key={name} data-item data-skill={name}>
              <span className="am-icon" data-gl="room">
                <Icon />
              </span>
              <span data-gl="room">{name}</span>
            </li>
          ))}
        </ul>

        <p>
          <span data-gl="room">and a lot more</span>
        </p>
      </div>
    </section>
  )
}
