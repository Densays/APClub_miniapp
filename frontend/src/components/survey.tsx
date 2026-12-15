import '../screens/Onboarding.css'

// Общие части анкеты клуба: тексты вопросов, шкалы ползунков и контролы.
// Используются в онбординге, на экране профиля и при редактировании профиля.

// ── Тексты вопросов (правятся здесь) ─────────────────────────────────────────
export const EXPERIENCE: { icon: string; title: string; text: string; level: number }[] = [
  { icon: '🎓', title: 'Старт', text: 'Только что прошёл обучение, вышел на винрейт 80+ %', level: 1 },
  { icon: '📈', title: 'Стабильный результат', text: 'Работаю больше года. Стабильно делаю от 1 000 $ в месяц', level: 2 },
  { icon: '🏆', title: 'Профи', text: 'Уже имею опыт, проверил разные подходы. Арбитраж — основной источник дохода, зарабатываю от 3 000 $ в месяц', level: 3 },
]
export const DIRECTIONS = [
  'Futures–Futures',
  'Spot–Futures',
  'Арбитраж фандинга',
  'CrossChain-арбитраж',
  'Арбитраж двойного депозита',
  'Арбитраж доходности',
  'Углублённые стратегии работы с деривативами',
]
export const ROLES: { title: string; text: string }[] = [
  { title: 'Ролевая модель', text: 'Публикую ежедневные отчёты в чате, показываю, как растёт мой депозит, демонстрирую пример сложного процента.' },
  { title: 'Евангелист вайб-кодинга', text: 'Пилю собственные платформы, показываю на своём примере, что с AI-инструментами в арбитраже возможно всё.' },
  { title: 'Эксперт-практик', text: 'Делюсь стратегиями, опытом и сделками, участвую в живых эфирах и показываю свой подход с демонстрацией экрана.' },
  { title: 'Разведчик рынка', text: 'Активен в чате и одним из первых сообщаю обо всех интересных арбитражных событиях на рынке: собираю данные и быстро публикую их.' },
  { title: 'Организатор', text: 'Беру на себя ответственность и регулярно запускаю голосовой чат, когда вижу, что он ещё не запущен.' },
]

// Шкалы ползунков: мелкий шаг, чтобы значение набиралось «по чуть-чуть». Шаг растёт вместе с суммой.
// range(from, to, step) — включительно.
export const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step)
export const INCOME_STEPS = [...range(100, 10000, 100), ...range(10500, 30000, 500), ...range(31000, 100000, 1000)]
export const CAPITAL_STEPS = [...range(500, 20000, 500), ...range(21000, 100000, 1000), ...range(110000, 500000, 10000)]
export const PCT_STEPS = range(0, 200, 1) // 0…200 % в месяц, 100 % ровно посередине
export const WIN_STEPS = range(1, 100, 1) // винрейт 1…100 %

export const usd = (n: number) => `${n.toLocaleString('ru-RU')} $`
// Индекс ближайшего к значению шага; нет значения в профиле — берём дефолт fallback (в единицах шкалы).
export const nearestIdx = (steps: number[], v: string | undefined, fallback: number) => {
  const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, '')) || fallback
  return steps.reduce((best, st, i) => (Math.abs(st - n) < Math.abs(steps[best] - n) ? i : best), 0)
}

// Список вариантов: радио-точки (один ответ) или чекбоксы (несколько), сверху вниз.
export function Option({ on, multi, icon, title, text, level, onClick }: {
  on: boolean; multi?: boolean; icon?: string; title: string; text?: string; level?: number; onClick: () => void
}) {
  return (
    <button type="button" className={`ob-opt-row${on ? ' on' : ''}`} onClick={onClick}>
      <span className={multi ? 'ob-check' : 'ob-radio'}>{multi ? (on ? '✓' : '') : <i />}</span>
      {icon && <span className="ob-opt-icon">{icon}</span>}
      <span className="ob-opt-main">
        <b>{title}</b>
        {text && <span>{text}</span>}
        {level && <span className="ob-level">{[1, 2, 3].map((n) => <i key={n} className={n <= level ? 'on' : ''} />)}</span>}
      </span>
    </button>
  )
}

export function Slider({ label, steps, idx, onChange, format, mid }: {
  label: string; steps: number[]; idx: number; onChange: (i: number) => void; format: (n: number) => string; mid?: string
}) {
  return (
    <div className="ob-slider">
      <div className="ob-slider-head">
        <span className="ob-slider-label">{label}</span>
        <b className="ob-slider-val">{format(steps[idx])}</b>
      </div>
      <input type="range" min={0} max={steps.length - 1} step={1} value={idx} onChange={(e) => onChange(Number(e.target.value))} />
      <div className="ob-slider-scale"><span>{format(steps[0])}</span>{mid && <span>{mid}</span>}<span>{format(steps[steps.length - 1])}</span></div>
    </div>
  )
}


// Значение, под которым ответ «опыт» хранится в профиле.
export const expValue = (x: { title: string; text: string }) => `${x.title}. ${x.text}`

// Ближайшая цель по доходу: 3 → 6 → 12 мес. от даты начала доступа (activatedAt, иначе registeredAt).
// Пока дата горизонта не прошла — показываем его; потом переходим к следующему.
export type NextGoal = { months: number; until: Date | null; value: number }
export function nextGoal(p: { activatedAt?: number; registeredAt?: number; income3m?: string; income6m?: string; income12m?: string } | null): NextGoal | null {
  if (!p) return null
  const goals: [number, number][] = ([[3, p.income3m], [6, p.income6m], [12, p.income12m]] as [number, string | undefined][])
    .map(([m, v]) => [m, parseFloat(String(v ?? '').replace(/[^\d.]/g, '')) || 0] as [number, number])
    .filter(([, v]) => v > 0)
  if (!goals.length) return null
  const start = p.activatedAt ?? p.registeredAt
  if (!start) return { months: goals[0][0], until: null, value: goals[0][1] }
  const now = Date.now()
  const dateFor = (m: number) => { const d = new Date(start); d.setMonth(d.getMonth() + m); return d }
  const hit = goals.find(([m]) => dateFor(m).getTime() + 24 * 3600 * 1000 > now) ?? goals[goals.length - 1]
  return { months: hit[0], until: dateFor(hit[0]), value: hit[1] }
}
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
export const fmtDate = (d: Date) =>
  `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ''}`
