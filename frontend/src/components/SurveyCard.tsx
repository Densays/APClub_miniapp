import type { ProfileData } from '../api'
import { fmtDate, usd } from './survey'

const n = (v?: string) => parseFloat(String(v ?? '').replace(/[^\d.]/g, '')) || 0

// Карточка «Моя анкета» на экране профиля: ответы онбординга (только заполненные).
export default function SurveyCard({ p }: { p: ProfileData | null }) {
  if (!p) return null
  const start = p.activatedAt ?? p.registeredAt
  const goal = (m: number, v?: string) => {
    if (!n(v)) return ''
    const d = start ? new Date(start) : null
    if (d) d.setMonth(d.getMonth() + m)
    return `${usd(n(v))} / мес${d ? ` · до ${fmtDate(d)}` : ''}`
  }
  const rows: [string, string][] = [
    ['Дата рождения', p.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(p.birthDate) ? p.birthDate.split('-').reverse().join('.') : p.birthDate || ''],
    ['Винрейт сделок', n(p.winrate) ? `${n(p.winrate)} %` : ''],
    ['Капитал в работе', n(p.capital) ? usd(n(p.capital)) : ''],
    ['Результат за месяц', p.avgResult || ''],
    ['Цель на 3 месяца', goal(3, p.income3m)],
    ['Цель на 6 месяцев', goal(6, p.income6m)],
    ['Цель на 12 месяцев', goal(12, p.income12m)],
    ['Опыт', (p.experience || '').split('. ')[0]],
    ['Направления', p.directions || ''],
    ['Роль в клубе', p.role || ''],
  ]
  const shown = rows.filter(([, v]) => v)
  if (!shown.length) return null
  return (
    <div style={{ margin: '0 16px 14px' }}>
      <div className="ep-section-title" style={{ margin: '0 0 8px' }}>Моя анкета</div>
      <div className="ob-summary" style={{ marginBottom: 0 }}>
        {shown.map(([k, v]) => (
          <div key={k} className="ob-sum-row"><span>{k}</span><b>{v}</b></div>
        ))}
      </div>
    </div>
  )
}
