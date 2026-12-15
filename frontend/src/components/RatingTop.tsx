import { useEffect, useState } from 'react'
import '../screens/Showcase.css'
import { getRating, type Rating } from '../api'

const MEDAL = ['🥇', '🥈', '🥉']
const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('ru-RU')

// Компактный топ рейтинга месяца (вкладка «Лидеры» в Сообществе). Полная таблица — onOpenAll.
export default function RatingTop({ onOpenAll }: { onOpenAll?: () => void }) {
  const [r, setR] = useState<Rating | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    let alive = true
    getRating().then((d) => { if (alive) setR(d) }).catch(() => { if (alive) setErr(true) })
    return () => { alive = false }
  }, [])
  if (err) return <div className="sc-empty">Не удалось загрузить рейтинг.</div>
  if (!r) return <div className="sc-empty">Загружаем…</div>
  return (
    <div className="sc-card">
      <div className="sc-card-title">Рейтинг · {r.title}</div>
      {r.top.length === 0 && <div className="sc-me-none">Рейтинг только начался — первые баллы ещё впереди.</div>}
      {r.top.map((t) => (
        <div key={t.rank} className={`sc-row${t.isMe ? ' me' : ''}`}>
          <span className="sc-row-rank">{t.rank <= 3 ? MEDAL[t.rank - 1] : t.rank}</span>
          <span className="sc-av" style={{ width: 36, height: 36, fontSize: 14 }}>{t.avatar ? <img src={t.avatar} alt="" /> : (t.name[0] ?? '·')}</span>
          <span className="sc-row-name">{t.name}{t.isMe ? ' · ты' : ''}<small>🤝 {fmt(t.parts.help)} · 📊 {fmt(t.parts.reports)} · 💬 {fmt(t.parts.activity)}</small></span>
          <span className="sc-row-score">{fmt(t.total)}</span>
        </div>
      ))}
      {onOpenAll && <button className="sc-cta" onClick={onOpenAll}>Вся таблица и как получить баллы ›</button>}
    </div>
  )
}
