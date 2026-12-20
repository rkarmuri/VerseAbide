import './InfoPoints.css'

const icons = {
  book: 'M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13',
  percent: 'M5 19 19 5M7 8h.01M17 16h.01',
  storage: 'M4 5h16v14H4zM8 9h8M8 13h8',
  audio: 'M5 9v6h4l5 4V5L9 9H5Zm12 0 4 6m0-6-4 6',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v5m0-8h.01',
} as const
export type InfoPoint = { icon: keyof typeof icons; text: string }

export default function InfoPoints({ points }: { points: InfoPoint[] }) {
  return <ul className="info-points">{points.map(({ icon, text }) => (
    <li key={text}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[icon]} /></svg>
      <span>{text}</span>
    </li>
  ))}</ul>
}
