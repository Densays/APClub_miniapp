import type { ProfileData } from '../api'
import {
  CAPITAL_STEPS, DIRECTIONS, EXPERIENCE, INCOME_STEPS, PCT_STEPS, ROLES, WIN_STEPS,
  Option, Slider, expValue, nearestIdx, usd,
} from './survey'

// Редактор анкеты (ответы онбординга) на экране «Редактировать профиль».
export default function SurveyEditor({ form, set }: {
  form: ProfileData
  set: (key: keyof ProfileData, value: unknown) => void
}) {
  const sel = (form.directions ?? '').split(', ').filter(Boolean)
  return (
    <div className="survey-editor">
      <div className="ep-section-title">Моя анкета</div>

      <div className="ob-label">Дата рождения</div>
      <input className="ob-input ob-date" type="date" min="1930-01-01" value={/^\d{4}-\d{2}-\d{2}$/.test(form.birthDate ?? '') ? form.birthDate : ''} onChange={(e) => set('birthDate', e.target.value)} />

      <div className="ob-label">Опыт в арбитраже</div>
      <div className="ob-cards">
        {EXPERIENCE.map((x) => (
          <Option key={x.title} on={form.experience === expValue(x)} icon={x.icon} title={x.title} text={x.text} level={x.level} onClick={() => set('experience', expValue(x))} />
        ))}
      </div>

      <div className="ob-label">Направления</div>
      <div className="ob-cards">
        {DIRECTIONS.map((d) => {
          const on = sel.includes(d)
          return <Option key={d} multi on={on} title={d} onClick={() => set('directions', (on ? sel.filter((x) => x !== d) : [...sel, d]).join(', '))} />
        })}
      </div>

      <div className="ob-label">Цели по доходу в месяц</div>
      <Slider label="Через 3 месяца" steps={INCOME_STEPS} idx={nearestIdx(INCOME_STEPS, form.income3m, 3000)} onChange={(i) => set('income3m', String(INCOME_STEPS[i]))} format={usd} />
      <Slider label="Через 6 месяцев" steps={INCOME_STEPS} idx={nearestIdx(INCOME_STEPS, form.income6m, 5000)} onChange={(i) => set('income6m', String(INCOME_STEPS[i]))} format={usd} />
      <Slider label="Через 12 месяцев" steps={INCOME_STEPS} idx={nearestIdx(INCOME_STEPS, form.income12m, 10000)} onChange={(i) => set('income12m', String(INCOME_STEPS[i]))} format={usd} />

      <div className="ob-label">Где ты сейчас</div>
      <Slider label="Винрейт текущих сделок" steps={WIN_STEPS} idx={nearestIdx(WIN_STEPS, form.winrate, 80)} onChange={(i) => set('winrate', String(WIN_STEPS[i]))} format={(n) => `${n} %`} />
      <Slider label="Капитал в работе" steps={CAPITAL_STEPS} idx={nearestIdx(CAPITAL_STEPS, form.capital, 10000)} onChange={(i) => set('capital', String(CAPITAL_STEPS[i]))} format={usd} />
      <Slider label="Средний результат за месяц" steps={PCT_STEPS} idx={nearestIdx(PCT_STEPS, form.avgResult, 10)} onChange={(i) => set('avgResult', `${PCT_STEPS[i]}%`)} format={(n) => `${n} %`} mid="100 %" />

      <div className="ob-label">Роль в клубе</div>
      <div className="ob-cards">
        {ROLES.map((r) => (
          <Option key={r.title} on={form.role === r.title} title={r.title} text={r.text} onClick={() => { set('role', r.title); set('offer', r.text) }} />
        ))}
      </div>
    </div>
  )
}
