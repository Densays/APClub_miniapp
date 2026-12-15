import { useEffect, useState } from 'react'
import './MyNumbers.css'
import { getMyProfile, saveMyProfile } from '../api'
import type { ProfileData } from '../api'
import { CAPITAL_STEPS, Slider, nearestIdx, nextGoal, usd } from './survey'

const shortDate = (d: Date) => d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' })

// Мини-спидометр винрейта: дуга красный → жёлтый → зелёный, стрелка по значению 0…100 %.
function WinGauge({ pct }: { pct: number }) {
  const [shown, setShown] = useState(0)
  useEffect(() => { const id = requestAnimationFrame(() => setShown(pct)); return () => cancelAnimationFrame(id) }, [pct])
  const cx = 50, cy = 48, r = 38
  const pt = (a: number) => `${cx + r * Math.cos(a)} ${cy - r * Math.sin(a)}`
  const arc = `M ${pt(Math.PI)} A ${r} ${r} 0 0 1 ${pt(0)}`
  return (
    <svg className="mynum-gauge" viewBox="0 0 100 56" role="img" aria-label={`Винрейт ${pct} %`}>
      <defs>
        <linearGradient id="mn-wr" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fb7185" />
          <stop offset="35%" stopColor="#fb923c" />
          <stop offset="60%" stopColor="#facc15" />
          <stop offset="100%" stopColor="#4ade80" />
        </linearGradient>
      </defs>
      <path d={arc} fill="none" stroke="url(#mn-wr)" strokeWidth={9} strokeLinecap="round" />
      <g style={{ transform: `rotate(${1.8 * shown - 180}deg)`, transformOrigin: `${cx}px ${cy}px`, transition: 'transform 1s cubic-bezier(.2,.8,.2,1)' }}>
        <line x1={cx} y1={cy} x2={cx + r - 9} y2={cy} stroke="#f5f5f7" strokeWidth={3.5} strokeLinecap="round" />
      </g>
      <circle cx={cx} cy={cy} r={5} fill="#f5f5f7" />
    </svg>
  )
}

const num = (v?: string) => parseFloat(String(v ?? '').replace(/[^\d.]/g, '')) || 0

function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" />
    </svg>
  )
}

// Узкая полоса «мои цифры» — всегда перед глазами: винрейт, капитал в работе (с карандашом
// для правки) и ближайшая цель по доходу «до даты» (отсчёт от начала доступа).
export default function MyNumbers() {
  const [p, setP] = useState<ProfileData | null>(null)
  const [editing, setEditing] = useState(false)
  const [idx, setIdx] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    getMyProfile().then(({ profile }) => { if (alive) setP(profile) }).catch(() => { /* без данных — прочерки */ })
    return () => { alive = false }
  }, [])

  const win = num(p?.winrate)
  const cap = num(p?.capital)
  const goal = nextGoal(p)

  function openEdit() {
    setIdx(nearestIdx(CAPITAL_STEPS, p?.capital, 10000))
    setEditing(true)
  }
  async function save() {
    setBusy(true)
    try {
      const saved = await saveMyProfile({ capital: String(CAPITAL_STEPS[idx]) })
      setP((cur) => ({ ...(cur ?? {}), ...saved, capital: String(CAPITAL_STEPS[idx]) }))
      setEditing(false)
    } catch { alert('Не удалось сохранить. Попробуй ещё раз') }
    finally { setBusy(false) }
  }

  return (
    <>
      <div className="mynum card">
        <div className="mynum-cell">
          {win ? <WinGauge pct={Math.min(100, win)} /> : null}
          <div className="mynum-val gold">{win ? `${win} %` : '—'}</div>
          <div className="mynum-label">Винрейт</div>
        </div>
        <div className="mynum-cell">
          <div className="mynum-val">{cap ? usd(cap) : '—'}</div>
          <button className="mynum-label mynum-edit" onClick={openEdit} aria-label="Изменить капитал в работе">
            Капитал в работе <PencilIcon />
          </button>
        </div>
        <div className="mynum-cell">
          <div className="mynum-val">{goal ? <>{usd(goal.value)}<small className="mynum-unit">/мес</small></> : '—'}</div>
          <div className="mynum-label">{goal ? (goal.until ? `Цель до ${shortDate(goal.until)}` : `Цель · ${goal.months} мес`) : 'Цель'}</div>
        </div>
      </div>

      {editing && (
        <div className="mynum-overlay" onClick={() => setEditing(false)}>
          <div className="mynum-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="mynum-sheet-title">Капитал в работе</div>
            <Slider label="Сейчас" steps={CAPITAL_STEPS} idx={idx} onChange={setIdx} format={usd} />
            <button className="ob-btn mynum-save" disabled={busy} onClick={save}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
            <button className="mynum-cancel" onClick={() => setEditing(false)}>Отмена</button>
          </div>
        </div>
      )}
    </>
  )
}
