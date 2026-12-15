import { useState } from 'react'
import './Onboarding.css'
import { checkEmail, registerProfile, saveMyProfile, type ProfileData } from '../api'
import { getCurrentUser } from '../tgUser'
import { LINKS, openLink } from '../mock'
import {
  EXPERIENCE, DIRECTIONS, ROLES, INCOME_STEPS, CAPITAL_STEPS, PCT_STEPS, WIN_STEPS, usd, nearestIdx, Option, Slider,
} from '../components/survey'

// Уменьшаем фото до 256×256 → data:URL (как в EditProfile).
function fileToAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const size = 256
        const canvas = document.createElement('canvas')
        canvas.width = size; canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx) return reject(new Error('no canvas'))
        const scale = Math.max(size / img.width, size / img.height)
        const w = img.width * scale, h = img.height * scale
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
        resolve(canvas.toDataURL('image/jpeg', 0.85))
      }
      img.onerror = reject
      img.src = reader.result as string
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Дата рождения: реальная дата, от 1930 года, человеку не меньше 14 лет.
const maxBirth = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 14); return d.toISOString().slice(0, 10) }
const validBirth = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && v >= '1930-01-01' && v <= maxBirth()

const ERRS: Record<string, string> = {
  bad_email: 'Проверь адрес почты',
  name_required: 'Укажи имя и фамилию',
  birth_required: 'Укажи дату рождения: день, месяц и год',
  email_not_allowed: 'Этой почты нет в списке клуба, дальше пройти нельзя. Проверь адрес или напиши в поддержку @Podderjka_AP.',
  email_taken: 'Эта почта уже привязана к другому аккаунту.',
}

// Шаги: 0 приветствие → 1 почта → 2 профиль → 3 опыт → 4 направления → 5 цели по доходу →
// 6 капитал и результат → 7 роль в клубе и приватность → 8 готово.
const LAST_FORM_STEP = 7
const DONE_STEP = 8

function Toggle({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className="ob-toggle" onClick={() => onChange(!on)}>
      <span className="ob-toggle-txt"><b>{label}</b><small>{hint}</small></span>
      <span className={`ob-switch${on ? ' on' : ''}`}><i /></span>
    </button>
  )
}

// Онбординг-гейт: пошаговый опрос. Все вопросы обязательны. В конце — карточка профиля
// (фото из Telegram + ответы), заявка в чат клуба и вход в приложение.
// mode='complete' — уже зарегистрированный резидент дозаполняет анкету: без шага почты и без заявки в чат.
export default function Onboarding({ initial, onDone, mode = 'register' }: {
  initial: ProfileData | null
  onDone: (profile: ProfileData) => void
  mode?: 'register' | 'complete'
}) {
  const completing = mode === 'complete'
  const FIRST = completing ? 2 : 1 // первый шаг формы
  const tg = getCurrentUser()
  const [step, setStep] = useState(0)
  const [firstName, setFirstName] = useState(initial?.firstName || tg.firstName || '')
  const [lastName, setLastName] = useState(initial?.lastName || tg.lastName || '')
  const [email, setEmail] = useState(initial?.email || '')
  const [avatar, setAvatar] = useState(initial?.avatar || tg.avatar || '')
  const [city, setCity] = useState(initial?.city || '')
  // Дата рождения (yyyy-mm-dd) — для автоматических поздравлений бота в день рождения.
  const [birthDate, setBirthDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(initial?.birthDate ?? '') ? initial!.birthDate! : '')
  const [experience, setExperience] = useState(initial?.experience || '')
  const [directions, setDirections] = useState(initial?.directions || '')
  const [i3, setI3] = useState(nearestIdx(INCOME_STEPS, initial?.income3m, 3000))
  const [i6, setI6] = useState(nearestIdx(INCOME_STEPS, initial?.income6m, 5000))
  const [i12, setI12] = useState(nearestIdx(INCOME_STEPS, initial?.income12m, 10000))
  const [cap, setCap] = useState(nearestIdx(CAPITAL_STEPS, initial?.capital, 10000))
  const [pct, setPct] = useState(nearestIdx(PCT_STEPS, initial?.avgResult, 10))
  const [win, setWin] = useState(nearestIdx(WIN_STEPS, initial?.winrate, 80))
  const [role, setRole] = useState(initial?.role || '')
  const [showProfile, setShowProfile] = useState(initial?.showProfile !== false)
  const [allowMessages, setAllowMessages] = useState(initial?.allowMessages !== false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState<ProfileData | null>(null)
  const [chatLink, setChatLink] = useState<string | null>(null)

  const initials = ((firstName[0] ?? '') + (lastName[0] ?? '')).toUpperCase() || '🙂'
  const fullName = `${firstName} ${lastName}`.trim()
  const roleObj = ROLES.find((r) => r.title === role)

  async function pickAvatar(file?: File) {
    if (!file) return
    try { setAvatar(await fileToAvatar(file)) } catch { setErr('Не удалось загрузить фото') }
  }

  async function next() {
    setErr('')
    if (step === 1) {
      if (!EMAIL_RE.test(email.trim())) { setErr(ERRS.bad_email); return }
      setBusy(true)
      try { await checkEmail(email.trim()) }
      catch (e) { setErr(ERRS[(e as Error).message] ?? 'Не удалось проверить почту. Попробуй ещё раз'); return }
      finally { setBusy(false) }
    }
    if (step === 2 && (!firstName.trim() || !lastName.trim())) { setErr(ERRS.name_required); return }
    if (step === 2 && !validBirth(birthDate)) { setErr('Укажи дату рождения: день, месяц и год'); return }
    if (step === 2 && !city.trim()) { setErr('Укажи город'); return }
    if (step === 3 && !experience) { setErr('Выбери вариант'); return }
    if (step === 4 && !directions) { setErr('Выбери хотя бы одно направление'); return }
    if (step === 7 && !role) { setErr('Выбери свою роль в клубе'); return }
    if (step === LAST_FORM_STEP) return finish()
    setStep(step + 1)
  }

  async function finish() {
    setBusy(true)
    if (completing) {
      try {
        const profile = await saveMyProfile({
          firstName: firstName.trim(), lastName: lastName.trim(), avatar: avatar || undefined,
          city: city.trim(), birthDate, experience, directions,
          income3m: String(INCOME_STEPS[i3]), income6m: String(INCOME_STEPS[i6]), income12m: String(INCOME_STEPS[i12]),
          capital: String(CAPITAL_STEPS[cap]), avgResult: `${PCT_STEPS[pct]}%`, winrate: String(WIN_STEPS[win]),
          role, offer: roleObj?.text ?? '', showProfile, allowMessages,
        })
        setSaved(profile); setStep(DONE_STEP)
      } catch { setErr('Не удалось сохранить. Попробуй ещё раз') } finally { setBusy(false) }
      return
    }
    try {
      const { profile, chatLink } = await registerProfile({
        firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(),
        avatar: avatar || undefined,
        city: city.trim(), birthDate, experience, directions,
        income3m: String(INCOME_STEPS[i3]), income6m: String(INCOME_STEPS[i6]), income12m: String(INCOME_STEPS[i12]),
        capital: String(CAPITAL_STEPS[cap]), avgResult: `${PCT_STEPS[pct]}%`, winrate: String(WIN_STEPS[win]),
        role, offer: roleObj?.text ?? '',
        showProfile, allowMessages,
      })
      setSaved(profile); setChatLink(chatLink); setStep(DONE_STEP)
    } catch (e) {
      const m = (e as Error).message
      // Почту могли занять/убрать из списка за время опроса — возвращаем на её шаг.
      if (m === 'email_not_allowed' || m === 'email_taken' || m === 'bad_email') setStep(1)
      setErr(ERRS[m] ?? 'Не удалось сохранить. Попробуй ещё раз')
    } finally { setBusy(false) }
  }

  const totalSteps = LAST_FORM_STEP - FIRST + 1
  const stepNo = step - FIRST + 1
  const progress = step === 0 ? 0 : Math.min(stepNo, totalSteps) / totalSteps
  const username = saved?.username || tg.username

  return (
    <div className="ob">
      <div className="ob-body">
        {step > 0 && step < DONE_STEP && (
          <div className="ob-top">
            <button className="ob-back" onClick={() => { setErr(''); setStep(step === FIRST ? 0 : step - 1) }} aria-label="Назад">‹</button>
            <div className="ob-bar"><i style={{ width: `${progress * 100}%` }} /></div>
            <span className="ob-count">{stepNo}/{totalSteps}</span>
          </div>
        )}

        {step === 0 && (
          <div className="ob-step ob-center">
            <img className="ob-logo" src="/logo.png" alt="AP Crypto Club" />
            <h1 className="ob-title">{completing ? 'Дополни анкету резидента' : 'Добро пожаловать'}</h1>
            <p className="ob-sub">{completing ? 'В клубе обновилась анкета резидента. Ответь на несколько вопросов — это займёт пару минут. Твои цифры и цели появятся на главной, а клуб поздравит тебя с днём рождения.' : 'Ответь на несколько вопросов. Это займёт пару минут. Мы соберём твой профиль резидента, откроем чат сообщества и доступ к приложению.'}</p>
            <button className="ob-btn ob-start" onClick={() => setStep(FIRST)}>Начать</button>
          </div>
        )}

        {step === 1 && (
          <div className="ob-step">
            <h1 className="ob-title">Твоя почта</h1>
            <p className="ob-sub">Та, на которую оформлен доступ к клубу. По ней мы проверяем, что ты резидент.</p>
            <input className="ob-input" type="email" inputMode="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" autoComplete="off" />
          </div>
        )}

        {step === 2 && (
          <div className="ob-step">
            <h1 className="ob-title">Как тебя зовут</h1>
            <label className="ob-avatar">
              <span className="ob-avatar-pic">{avatar ? <img src={avatar} alt="аватар" /> : <span className="ob-avatar-ini">{initials}</span>}</span>
              <span className="ob-avatar-cam"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.2" /></svg></span>
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pickAvatar(e.target.files?.[0])} />
            </label>
            <div className="ob-hint ob-center-txt">Фото из Telegram. Нажми на камеру, чтобы загрузить своё</div>
            <label className="ob-label">Имя</label>
            <input className="ob-input" value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Иван" autoComplete="off" />
            <label className="ob-label">Фамилия</label>
            <input className="ob-input" value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Иванов" autoComplete="off" />
            <label className="ob-label">Дата рождения</label>
            <input className="ob-input ob-date" type="date" value={birthDate} min="1930-01-01" max={maxBirth()} onChange={(e) => { setBirthDate(e.target.value); setErr('') }} />
            <div className="ob-hint">Поздравим тебя от клуба в день рождения 🎂</div>
            <label className="ob-label">Город</label>
            <input className="ob-input" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Москва" autoComplete="off" />
          </div>
        )}

        {step === 3 && (
          <div className="ob-step">
            <h1 className="ob-title">Какой у тебя опыт в арбитраже</h1>
            <p className="ob-sub">Выбери вариант, который ближе всего к тебе.</p>
            <div className="ob-cards">
              {EXPERIENCE.map((x) => {
                const val = `${x.title}. ${x.text}`
                return <Option key={x.title} on={experience === val} icon={x.icon} title={x.title} text={x.text} level={x.level} onClick={() => setExperience(val)} />
              })}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="ob-step">
            <h1 className="ob-title">Какие направления тебе интересны</h1>
            <p className="ob-sub">Можно выбрать несколько.</p>
            <div className="ob-cards">
              {DIRECTIONS.map((d) => {
                const sel = directions.split(', ').filter(Boolean)
                const on = sel.includes(d)
                return <Option key={d} multi on={on} title={d} onClick={() => setDirections((on ? sel.filter((x) => x !== d) : [...sel, d]).join(', '))} />
              })}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="ob-step">
            <h1 className="ob-title">Твои цели по доходу</h1>
            <p className="ob-sub">Какой доход в месяц ты хочешь получать через…</p>
            <Slider label="3 месяца" steps={INCOME_STEPS} idx={i3} onChange={setI3} format={usd} />
            <Slider label="6 месяцев" steps={INCOME_STEPS} idx={i6} onChange={setI6} format={usd} />
            <Slider label="12 месяцев" steps={INCOME_STEPS} idx={i12} onChange={setI12} format={usd} />
          </div>
        )}

        {step === 6 && (
          <div className="ob-step">
            <h1 className="ob-title">Где ты сейчас</h1>
            <p className="ob-sub">Двигай ползунки — укажи точные текущие цифры. Они будут перед глазами на главной.</p>
            <Slider label="Винрейт твоих текущих сделок" steps={WIN_STEPS} idx={win} onChange={setWin} format={(n) => `${n} %`} />
            <Slider label="Капитал в работе сейчас" steps={CAPITAL_STEPS} idx={cap} onChange={setCap} format={usd} />
            <Slider label="Средний результат за месяц" steps={PCT_STEPS} idx={pct} onChange={setPct} format={(n) => `${n} %`} mid="100 %" />
          </div>
        )}

        {step === 7 && (
          <div className="ob-step">
            <h1 className="ob-title">Кем ты видишь себя в клубе</h1>
            <p className="ob-sub">Выбери роль — она станет твоей ролевой моделью для остальных резидентов.</p>
            <div className="ob-cards">
              {ROLES.map((r) => (
                <Option key={r.title} on={role === r.title} title={r.title} text={r.text} onClick={() => setRole(r.title)} />
              ))}
            </div>
            <Toggle label="Показывать профиль в сообществе" hint="Другие резиденты увидят тебя в списке" on={showProfile} onChange={setShowProfile} />
            <Toggle label="Разрешить сообщения от резидентов" hint="Запросы на знакомство и кофе-встречи" on={allowMessages} onChange={setAllowMessages} />
          </div>
        )}

        {step === DONE_STEP && saved && (
          <div className="ob-step ob-center">
            <div className="ob-done-avatar">{avatar ? <img src={avatar} alt="" /> : <span className="ob-avatar-ini">{initials}</span>}</div>
            <h1 className="ob-title">{fullName}</h1>
            {username && <div className="ob-username">@{username}</div>}
            {roleObj && <div className="ob-role-badge">{roleObj.title}</div>}
            <div className="ob-summary">
              {[
                ['Дата рождения', birthDate ? birthDate.split('-').reverse().join('.') : ''],
                ['Город', city],
                ['Опыт', experience],
                ['Направления', directions],
                ['Цель через 3 мес', `${usd(INCOME_STEPS[i3])} / мес`],
                ['Цель через 6 мес', `${usd(INCOME_STEPS[i6])} / мес`],
                ['Цель через 12 мес', `${usd(INCOME_STEPS[i12])} / мес`],
                ['Винрейт сделок', `${WIN_STEPS[win]} %`],
                ['Капитал в работе', usd(CAPITAL_STEPS[cap])],
                ['Результат за месяц', `${PCT_STEPS[pct]} %`],
                ['Роль', roleObj ? `${roleObj.title}. ${roleObj.text}` : ''],
              ].filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="ob-sum-row"><span>{k}</span><b>{v}</b></div>
              ))}
            </div>
          </div>
        )}

        {err && <div className="ob-err">{err}</div>}

        <div className="ob-foot">
          {step === 0 ? null : step < DONE_STEP ? (
            <button className="ob-btn" disabled={busy} onClick={step === 0 ? () => setStep(1) : next}>
              {step === 0 ? 'Начать' : step === LAST_FORM_STEP ? (busy ? 'Создаём профиль…' : 'Создать профиль') : busy ? 'Проверяем…' : 'Далее'}
            </button>
          ) : saved && (completing
            ? <button className="ob-btn" onClick={() => onDone(saved)}>Открыть приложение</button>
            : <button className="ob-btn" onClick={() => { openLink(chatLink || LINKS.chat); setTimeout(() => onDone(saved), 400) }}>💬 Подать заявку в чат клуба</button>
          )}
        </div>
      </div>
    </div>
  )
}
