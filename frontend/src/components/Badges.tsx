import './Badges.css'
import { useAchievements } from '../catalog'
import { badgeItems, type StarProfile } from '../stars'

// Значки достижений резидента (вместо звёзд). max — сколько показать, остальное «+N».
export default function Badges({ profile, max = 5, size = 'sm' }: { profile: StarProfile | null | undefined; max?: number; size?: 'sm' | 'md' }) {
  const items = badgeItems(profile, useAchievements())
  if (!items.length) return null
  const shown = items.slice(0, max)
  return (
    <span className={`bdg bdg-${size}`} title={items.map((a) => a.title).join(', ')}>
      {shown.map((a) => <i key={a.id}>{a.icon}</i>)}
      {items.length > shown.length && <b>+{items.length - shown.length}</b>}
    </span>
  )
}
