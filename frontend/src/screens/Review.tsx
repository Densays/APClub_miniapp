import { useEffect, useRef, useState } from 'react'
import './Review.css'
import Header from '../components/Header'
import { saveReview, sendReview, SendReviewError, type ReviewFile } from '../api'

// Экран «Подготовка к разбору»: регламент (6 блоков с примерами) → заполнение шаблона
// (одна или несколько сделок, до 6 скриншотов) → предпросмотр и копирование текста в чат.
// Перенесён со страницы apcrypto.club/razborsave, чтобы всё шло внутри мини-приложения.

const GUIDE: { n: string; t: string; items: string[]; ex: string }[] = [
  { n: '1', t: 'Данные по сделке', items: ['Стратегия: стакан / CEX-CEX / DEX-CEX / фьючерсы / фандинг', 'Торговая пара (ONDO/USDT)', 'Биржи: покупка и продажа', 'Дата и время', 'Объём в USDT', 'Результат: % и абсолют', 'Комиссии с точными цифрами'], ex: 'Стратегия: CEX-CEX\nПара: ONDO/USDT\nБиржи: Bybit → Gate.io\nОбъём: 500 USDT\nРезультат: +0.2% (+1.0 USDT)\nКомиссии: 0.5+0.3+0.1 = 0.9' },
  { n: '2', t: 'Как нашёл', items: ['Инструмент: сканер, Spread Vision, мониторинг', 'Что привлекло: спред, объём, фандинг', 'Время на поиск', 'Ложные сигналы', 'Случайно или мониторил'], ex: 'Spread Vision — спред 0.8%\nЛиквидность 12K\n~15 мин\n3 ложных — отсёк по объёму' },
  { n: '3', t: 'Анализ перед входом', items: ['Проверка спреда: скрины стаканов', 'Ликвидность на обеих биржах', 'Риски: волатильность', 'Формула расчёта прибыли', 'Сеть вывода', 'Альтернативные связки'], ex: 'Спред 0.8% (ask 1.020 — bid 1.028)\nGate 12K, Bybit 8K\n500×0.8%=4.0−0.9=3.1 USDT\nSOL — 15с, газ 0.01$' },
  { n: '4', t: 'Вход и выход', items: ['Почему именно сейчас', 'Целевой профит', 'Стоп-лосс', 'Маркет / лимит', 'Результат vs план', 'Время сделки'], ex: 'Спред стабильный 5 мин\nЦель: +0.5%\nЛимит + маркет\n+0.62%\n4 мин' },
  { n: '5', t: 'Скриншоты', items: ['Стакан ДО входа', 'Ордера', 'История на обеих биржах', 'Комиссии', 'DEX — эксплорер', 'P&L таблица', 'Подписано и читаемо'], ex: '✅ Стакан Bybit\n✅ Стакан Gate\n✅ Ордера\n✅ P&L' },
  { n: '6', t: 'Ошибки и выводы', items: ['Что не так', 'Что изменить', 'Урок — 1 предложение', 'Оценка 1–10', 'План дальше'], ex: 'Объём мало — стакан на 1000\nВходить от 800\n8/10\nСлед. от 700 USDT' },
]

const SLOTS = [
  { id: 'ob', l: 'Стакан ДО входа' }, { id: 'buy', l: 'Ордер покупки' }, { id: 'sell', l: 'Ордер продажи' },
  { id: 'hist', l: 'История сделки' }, { id: 'fees', l: 'Комиссии' }, { id: 'pnl', l: 'Таблица P&L' },
]

type Deal = {
  strategy: string; pair: string; exchanges: string; datetime: string; volume: string; result: string; fees: string
  howFound: string; analysis: string; entryExit: string; conclusions: string
  images: Record<string, string> // скриншоты (в черновик на устройстве не пишем — тяжёлые)
  files: ReviewFile[] // дополнительные файлы (то же)
}
type TextKey = Exclude<keyof Deal, 'images' | 'files'>
const mk = (): Deal => ({ strategy: '', pair: '', exchanges: '', datetime: '', volume: '', result: '', fees: '', howFound: '', analysis: '', entryExit: '', conclusions: '', images: {}, files: [] })

const DRAFT_KEY = 'apclub_review_draft_v1'
function loadDraft(): Deal[] {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
    if (Array.isArray(raw) && raw.length) return raw.map((d) => ({ ...mk(), ...d, images: {}, files: [] }))
  } catch { /* битый черновик — начинаем с чистого */ }
  return [mk()]
}

// Сжимаем скриншот до 1100 px по длинной стороне → JPEG (запрос на сервер ограничен ~4.5 МБ).
function fileToShot(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const k = Math.min(1, 1100 / Math.max(img.width, img.height))
        const c = document.createElement('canvas')
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
        const ctx = c.getContext('2d')
        if (!ctx) return reject(new Error('no canvas'))
        ctx.drawImage(img, 0, 0, c.width, c.height)
        resolve(c.toDataURL('image/jpeg', 0.76))
      }
      img.onerror = reject
      img.src = reader.result as string
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

const dataLines = (d: Deal) => [
  d.strategy && `Стратегия: ${d.strategy}`, d.pair && `Пара: ${d.pair}`, d.exchanges && `Биржи: ${d.exchanges}`,
  d.volume && `Объём: ${d.volume}`, d.result && `Результат: ${d.result}`, d.fees && `Комиссии: ${d.fees}`,
].filter(Boolean) as string[]

function buildText(deals: Deal[]): string {
  const line = '━━━━━━━━━━━━━━━━━━━━━━━━'
  return deals.map((d, i) =>
    (deals.length > 1 ? `\n═══ СДЕЛКА ${i + 1} ═══\n` : '') +
    `📊 РАЗБОР СДЕЛКИ — ${d.datetime || '[дата]'}\n${line}\n① Данные\n${dataLines(d).join('\n') || '—'}\n${line}\n` +
    `② Как нашёл\n${d.howFound || '—'}\n${line}\n③ Анализ\n${d.analysis || '—'}\n${line}\n` +
    `④ Вход / Выход\n${d.entryExit || '—'}\n${line}\n⑤ Скриншоты: ${Object.keys(d.images).length || 'нет'}${d.files.length ? ` · файлов: ${d.files.length}` : ''}\n${line}\n⑥ Выводы\n${d.conclusions || '—'}`,
  ).join('\n\n')
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { /* нет доступа к clipboard API (WebView) */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta); ta.select()
    const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok
  } catch { return false }
}

// Бюджет вложений одного разбора (символы base64 ≈ байты·1.37) — как на сервере.
const BUDGET = 3_600_000
const MAX_FILES = 5
const attachChars = (all: Deal[]) => all.reduce((n, d) => n + Object.values(d.images).reduce((a, v) => a + v.length, 0) + d.files.reduce((a, f) => a + f.data.length, 0), 0)
const mb = (chars: number) => { const b = chars / 1.37; return b < 100_000 ? `${Math.max(1, Math.round(b / 1000))} КБ` : `${(b / 1_000_000).toFixed(1)} МБ` }
const fileToData = (f: File): Promise<string> => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(f) })
const fileIcon = (m: string, n: string) => m.startsWith('image/') ? '🖼' : /pdf/i.test(m) ? '📕' : /sheet|excel|csv/i.test(m) || /\.(xlsx?|csv)$/i.test(n) ? '📊' : /zip|rar|7z/i.test(m) ? '🗜' : '📄'

const SAVE_ERRORS: Record<string, string> = {
  fill_required: 'Заполни у каждой сделки пару, биржи и результат',
  attachments_too_large: 'Вложения слишком тяжёлые. Убери часть файлов или скриншотов',
  bad_attachment: 'Один из файлов не подходит. Попробуй другой',
  no_deals: 'Добавь хотя бы одну сделку',
}

type Tab = 'guide' | 'tmpl' | 'prev'

export default function Review({ onBack }: { onBack?: () => void }) {
  const [tab, setTab] = useState<Tab>('guide')
  const [openSec, setOpenSec] = useState<number | null>(0)
  const [deals, setDealsRaw] = useState<Deal[]>(loadDraft)
  // Любая правка помечает разбор как «не сохранён» (без эффекта на каждый ввод символа).
  const setDeals = (fn: (all: Deal[]) => Deal[]) => { setDealsRaw(fn); setDirty(true) }
  const [cur, setCur] = useState(0)
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null)
  const [zoom, setZoom] = useState<{ list: { src: string; l: string }[]; i: number } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const extraRef = useRef<HTMLInputElement>(null)
  const slotRef = useRef<string>('')
  const [savedId, setSavedId] = useState<string | null>(null) // id сохранённого разбора в базе
  const [dirty, setDirty] = useState(true) // есть правки после последнего сохранения
  const [sentAt, setSentAt] = useState<number | null>(null)
  const [busy, setBusy] = useState<'save' | 'send' | null>(null)
  const [err, setErr] = useState('')

  // Черновик текстов сохраняем локально — чтобы не терять при закрытии мини-аппа.
  useEffect(() => {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(deals.map(({ images: _i, files: _f, ...rest }) => rest))) } catch { /* квота */ }
  }, [deals])

  const d = deals[Math.min(cur, deals.length - 1)]
  const patch = (p: Partial<Deal>) => setDeals((all) => all.map((x, i) => (i === cur ? { ...x, ...p } : x)))
  const setText = (k: TextKey, v: string) => patch({ [k]: v } as Partial<Deal>)
  const shots = (x: Deal) => SLOTS.filter((s) => x.images[s.id]).map((s) => ({ src: x.images[s.id], l: s.l }))

  function pickSlot(id: string) { slotRef.current = id; fileRef.current?.click() }
  async function onFile(f?: File) {
    const id = slotRef.current
    if (!f || !id) return
    try {
      const src = await fileToShot(f)
      if (attachChars(deals) - (d.images[id]?.length ?? 0) + src.length > BUDGET) { setErr('Лимит вложений исчерпан. Убери что-то или сожми файл'); return }
      setErr(''); patch({ images: { ...d.images, [id]: src } })
    } catch { setErr('Не удалось загрузить скриншот') }
    if (fileRef.current) fileRef.current.value = ''
  }
  async function onExtra(list: FileList | null) {
    if (!list) return
    let files = [...d.files]; let used = attachChars(deals)
    for (const f of Array.from(list)) {
      if (files.length >= MAX_FILES) { setErr(`Не больше ${MAX_FILES} дополнительных файлов к сделке`); break }
      try {
        // Фото сжимаем как скриншоты, остальное (pdf, таблицы, архивы) — как есть.
        const data = f.type.startsWith('image/') ? await fileToShot(f) : await fileToData(f)
        if (used + data.length > BUDGET) { setErr(`Файл «${f.name}» не помещается в лимит вложений (≈${mb(BUDGET)} на весь разбор)`); continue }
        used += data.length; files = [...files, { name: f.name, mime: f.type.startsWith('image/') ? 'image/jpeg' : (f.type || 'application/octet-stream'), data }]; setErr('')
      } catch { setErr(`Не удалось прочитать «${f.name}»`) }
    }
    patch({ files })
    if (extraRef.current) extraRef.current.value = ''
  }
  const rmFile = (i: number) => patch({ files: d.files.filter((_, k) => k !== i) })
  const rmShot = (id: string) => { const im = { ...d.images }; delete im[id]; patch({ images: im }) }

  function addDeal() { setDeals((a) => [...a, mk()]); setCur(deals.length) }
  function rmDeal(i: number) {
    if (deals.length <= 1) return
    setDeals((a) => a.filter((_, k) => k !== i)); setCur((c) => Math.max(0, Math.min(c, deals.length - 2)))
  }

  async function copyAll() {
    const ok = await copyText(buildText(deals))
    setCopied(ok ? 'ok' : 'fail'); setTimeout(() => setCopied(null), 2200)
  }

  // Сохранение в базе. Возвращает id (или null при ошибке).
  async function persist(): Promise<string | null> {
    if (savedId && !dirty) return savedId
    setBusy('save'); setErr('')
    try {
      const r = await saveReview(deals, savedId ?? undefined)
      setSavedId(r.id); setDirty(false)
      return r.id
    } catch (e) {
      setErr(SAVE_ERRORS[(e as Error).message] ?? 'Не удалось сохранить. Попробуй ещё раз')
      return null
    } finally { setBusy(null) }
  }
  // «Сохранить» на шаге заполнения → в базу и сразу на просмотр.
  async function saveAndPreview() {
    const missing = deals.findIndex((x) => !x.pair.trim() || !x.exchanges.trim() || !x.result.trim())
    if (missing >= 0) { setCur(missing); setErr(`Сделка ${missing + 1}: заполни пару, биржи и результат`); return }
    if (await persist()) setTab('prev')
  }
  async function sendToChat() {
    const id = await persist()
    if (!id) return
    setBusy('send'); setErr('')
    try { setSentAt(await sendReview(id)) }
    catch (e) {
      const x = e instanceof SendReviewError ? e : null
      setErr(x && x.sentDeals > 0
        ? `Отправлено ${x.sentDeals} из ${x.totalDeals} сделок: Telegram ограничил частоту. Подожди минуту и нажми ещё раз — продолжим с оставшихся`
        : 'Не удалось отправить в чат. Попробуй ещё раз')
    }
    finally { setBusy(null) }
  }

  const field = (k: TextKey, label: string, ph: string, multi = false) => (
    <div className="rv-field">
      <label className="rv-label">{label}</label>
      {multi
        ? <textarea className="rv-input rv-area" value={d[k]} placeholder={ph} onChange={(e) => setText(k, e.target.value)} />
        : <input className="rv-input" value={d[k]} placeholder={ph} onChange={(e) => setText(k, e.target.value)} autoComplete="off" />}
    </div>
  )

  return (
    <div className="rv">
      <Header title="Подготовка к разбору" onBack={onBack} />
      <div className="rv-body">
        <div className="rv-tabs">
          {([['guide', '📋 Регламент'], ['tmpl', '📝 Заполнить'], ['prev', '👁 Просмотр']] as [Tab, string][]).map(([id, l]) => (
            <button key={id} className={`rv-tab${tab === id ? ' on' : ''}`} onClick={() => setTab(id)}>{l}</button>
          ))}
        </div>

        {tab === 'guide' && (
          <div className="rv-panel">
            <div className="rv-intro">
              <h2>Зачем нужен разбор?</h2>
              <p>Разбор — <b>демонстрация практики</b>. Заполни по блокам 1–6, приложи скриншоты и <b>скопируй текст в чат</b>.</p>
            </div>
            {GUIDE.map((s, i) => (
              <div key={s.n} className={`rv-sec${openSec === i ? ' open' : ''}`}>
                <button className="rv-sec-h" onClick={() => setOpenSec(openSec === i ? null : i)}>
                  <span className="rv-sec-n">{s.n}</span><span className="rv-sec-t">{s.t}</span><span className="rv-sec-a">▸</span>
                </button>
                {openSec === i && (
                  <div className="rv-sec-bd">
                    {s.items.map((it) => <div key={it} className="rv-si"><span>▸</span><span>{it}</span></div>)}
                    <div className="rv-ex"><h4>Пример</h4><pre>{s.ex}</pre></div>
                  </div>
                )}
              </div>
            ))}
            <div className="rv-fmt">
              <div className="rv-fmt-h">📋 Формат подачи</div>
              <div className="rv-fmt-g">
                {[['1', 'Текст', 'По блокам 1–6'], ['2', 'Скрины', 'Подписаны и читаемы'], ['3', 'Таблица', 'Sheets / Excel'], ['4', 'Дедлайн', 'За 2 ч до разбора']].map(([n, l, t]) => (
                  <div key={n} className="rv-fmt-i"><span className="rv-fmt-n">{n}</span><div><b>{l}</b><small>{t}</small></div></div>
                ))}
              </div>
            </div>
            <button className="rv-btn" onClick={() => setTab('tmpl')}>📝 Заполнить шаблон</button>
          </div>
        )}

        {tab === 'tmpl' && (
          <div className="rv-panel">
            <div className="rv-deals">
              {deals.map((_, i) => (
                <div key={i} className="rv-deal">
                  <button className={`rv-deal-b${i === cur ? ' on' : ''}`} onClick={() => setCur(i)}>Сделка {i + 1}</button>
                  {deals.length > 1 && <button className={`rv-deal-x${i === cur ? ' on' : ''}`} onClick={() => rmDeal(i)} aria-label="Удалить сделку">✕</button>}
                </div>
              ))}
              <button className="rv-deal-add" onClick={addDeal}>+ Добавить</button>
            </div>
            <div className="rv-note">📌 Тексты хранятся на этом устройстве как черновик. Кнопка «Сохранить» кладёт разбор со скриншотами и файлами в базу клуба.</div>

            <div className="rv-grid">
              {field('strategy', 'Стратегия', 'CEX-CEX')}
              {field('pair', 'Пара', 'ONDO/USDT')}
              {field('exchanges', 'Биржи', 'Bybit → Gate.io')}
              {field('datetime', 'Дата', '24.06.2026 14:32')}
              {field('volume', 'Объём', '500 USDT')}
              {field('result', 'Результат', '+0.2% (+1.0 USDT)')}
            </div>
            {field('fees', 'Комиссии', 'трейдинг 0.5 + вывод 0.3 + газ 0.1 = 0.9')}
            {field('howFound', '② Как нашёл', 'Сканер, спред 0.8%…', true)}
            {field('analysis', '③ Анализ', 'Спред − комиссии = профит…', true)}
            {field('entryExit', '④ Вход / Выход', 'Лимит + маркет, 4 мин…', true)}
            {field('conclusions', '⑥ Выводы', 'Оценка 8/10, план…', true)}

            <div className="rv-shots">
              <div className="rv-shots-h">📎 Скриншоты ({Object.keys(d.images).length}/{SLOTS.length})</div>
              <div className="rv-shots-sub">Нажми на скрин — откроется крупнее</div>
              <div className="rv-shots-g">
                {SLOTS.map((s) => d.images[s.id] ? (
                  <div key={s.id} className="rv-slot has">
                    <img src={d.images[s.id]} alt={s.l} onClick={() => { const l = shots(d); setZoom({ list: l, i: l.findIndex((x) => x.l === s.l) }) }} />
                    <button className="rv-slot-x" onClick={() => rmShot(s.id)} aria-label="Убрать">✕</button>
                  </div>
                ) : (
                  <button key={s.id} className="rv-slot" onClick={() => pickSlot(s.id)}><span>📎</span><small>{s.l}</small></button>
                ))}
              </div>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />

              <div className="rv-files">
                <div className="rv-shots-h">📁 Дополнительные файлы ({d.files.length}/{MAX_FILES})</div>
                <div className="rv-shots-sub">Таблица, PDF, архив, доп. фото — всё, что поможет разобрать сделку</div>
                {d.files.map((f, i) => (
                  <div key={i} className="rv-file">
                    <span className="rv-file-i">{fileIcon(f.mime, f.name)}</span>
                    <span className="rv-file-n">{f.name}</span>
                    <small>{mb(f.data.length)}</small>
                    <button onClick={() => rmFile(i)} aria-label="Убрать файл">✕</button>
                  </div>
                ))}
                {d.files.length < MAX_FILES && (
                  <button className="rv-file-add" onClick={() => extraRef.current?.click()}>＋ Прикрепить файл</button>
                )}
                <input ref={extraRef} type="file" multiple hidden onChange={(e) => onExtra(e.target.files)} />
              </div>
              <div className="rv-meter">
                <div className="rv-meter-bar"><i style={{ width: `${Math.min(100, (attachChars(deals) / BUDGET) * 100)}%` }} /></div>
                <small>Вложения разбора: {mb(attachChars(deals))} из {mb(BUDGET)}</small>
              </div>
            </div>
            {err && <div className="rv-err">{err}</div>}
            <button className="rv-btn" disabled={busy !== null} onClick={saveAndPreview}>{busy === 'save' ? 'Сохраняем…' : '💾 Сохранить'}</button>
          </div>
        )}

        {tab === 'prev' && (
          <div className="rv-panel">
            <div className="rv-prev-top">
              <b>Предпросмотр — {deals.length} {deals.length === 1 ? 'сделка' : deals.length < 5 ? 'сделки' : 'сделок'}</b>
            </div>
            <div className="rv-note">«Отправить в чат» — разбор уйдёт в основной чат клуба от имени бота вместе со скриншотами и файлами. Или скопируй текст и опубликуй сам.</div>
            {deals.map((x, ti) => {
              const blocks: [string, string, string[]][] = [
                ['①', 'Данные', dataLines(x)], ['②', 'Как нашёл', x.howFound ? [x.howFound] : []], ['③', 'Анализ', x.analysis ? [x.analysis] : []],
                ['④', 'Вход / Выход', x.entryExit ? [x.entryExit] : []], ['⑥', 'Выводы', x.conclusions ? [x.conclusions] : []],
              ]
              const sh = shots(x)
              return (
                <div key={ti} className="rv-pc">
                  {deals.length > 1 && <div className="rv-pc-n">СДЕЛКА {ti + 1}</div>}
                  <div className="rv-pc-t">📊 Разбор — {x.datetime || '[дата]'}</div>
                  {blocks.map(([ic, l, v]) => (
                    <div key={l} className="rv-pb">
                      <div className="rv-pb-l"><span>{ic}</span>{l}</div>
                      {v.length ? v.map((t, k) => <div key={k} className="rv-pb-v">{t}</div>) : <div className="rv-pb-e">— не заполнено —</div>}
                    </div>
                  ))}
                  {x.files.length > 0 && (
                    <div className="rv-pb">
                      <div className="rv-pb-l"><span>📁</span>Файлы ({x.files.length})</div>
                      {x.files.map((f, k) => <div key={k} className="rv-pb-v">{fileIcon(f.mime, f.name)} {f.name}</div>)}
                    </div>
                  )}
                  {sh.length > 0 && (
                    <div className="rv-pb">
                      <div className="rv-pb-l"><span>⑤</span>Скриншоты ({sh.length})</div>
                      <div className="rv-pig">
                        {sh.map((s, si) => (
                          <button key={s.l} className="rv-pii" onClick={() => setZoom({ list: sh, i: si })}><img src={s.src} alt={s.l} /><small>{s.l}</small></button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
            {savedId && !dirty && <div className="rv-saved">✓ Сохранено в базе клуба</div>}
            {sentAt && !dirty && <div className="rv-saved">✓ Отправлено в чат клуба</div>}
            {err && <div className="rv-err">{err}</div>}
            <div className="rv-acts">
              <button className="rv-btn rv-btn-ghost" onClick={() => setTab('tmpl')}>← Править</button>
              <button className="rv-btn rv-btn-ghost" onClick={copyAll}>
                {copied === 'ok' ? '✓ Готово' : copied === 'fail' ? 'Не вышло' : '📋 Скопировать'}
              </button>
            </div>
            <button className={`rv-btn${sentAt && !dirty ? ' ok' : ''}`} disabled={busy !== null} onClick={sendToChat}>
              {busy === 'send' ? 'Отправляем…' : busy === 'save' ? 'Сохраняем…' : sentAt && !dirty ? '💬 Отправить в чат ещё раз' : '💬 Отправить в чат'}
            </button>
          </div>
        )}
      </div>

      {zoom && zoom.list.length > 0 && (
        <div className="rv-lb" onClick={() => setZoom(null)}>
          <button className="rv-lb-x" onClick={() => setZoom(null)}>✕</button>
          <img src={zoom.list[zoom.i].src} alt="" onClick={(e) => e.stopPropagation()} />
          <div className="rv-lb-c">{zoom.list[zoom.i].l} · {zoom.i + 1} / {zoom.list.length}</div>
          {zoom.list.length > 1 && <>
            <button className="rv-lb-a rv-lb-p" onClick={(e) => { e.stopPropagation(); setZoom({ ...zoom, i: (zoom.i - 1 + zoom.list.length) % zoom.list.length }) }}>‹</button>
            <button className="rv-lb-a rv-lb-n" onClick={(e) => { e.stopPropagation(); setZoom({ ...zoom, i: (zoom.i + 1) % zoom.list.length }) }}>›</button>
          </>}
        </div>
      )}
    </div>
  )
}
