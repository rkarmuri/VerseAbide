import './UsageRing.css'

export default function UsageRing({ value, max, label, valueText }: { value: number; max: number; label: string; valueText: string }) {
  const percentage = Math.min(100, Math.max(0, (value / max) * 100))
  return (
    <div className="usage-ring" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max}
      aria-valuenow={Math.min(value, max)} aria-valuetext={valueText}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="usage-ring-track" cx="50" cy="50" r="42" />
        <circle className="usage-ring-progress" cx="50" cy="50" r="42" pathLength="100"
          strokeDasharray={`${percentage} ${100 - percentage}`} style={{ strokeLinecap: value === 0 ? 'butt' : 'round' }}
          transform="rotate(-90 50 50)" />
      </svg>
      <span>{Math.round(percentage)}%</span>
    </div>
  )
}
