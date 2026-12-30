import { GATE_TEXT } from '../content'

type GateProps = { onEnter: () => void }

export default function Gate({ onEnter }: GateProps) {
  return (
    <button type="button" className="am-gate" onClick={onEnter} aria-label="Enter">
      <span className="am-gate-word" data-surface="gate">
        {GATE_TEXT}
      </span>
    </button>
  )
}
