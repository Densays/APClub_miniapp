import { Fragment, useEffect, useState } from 'react'
import {
  getAdminRating, saveRatingConfig, finalizeRating, awardRating, announceRating, getRatingEvents, addRatingPoints,
  type AdminRating, type RatingConfig, type RatingEvent, type TopicKind,
} from './api'

const dateStr = (ms?: number) => (ms ? new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')
const monthNow = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 7)
const shift = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7) }
const KIND: Record<TopicKind, string> = { flood: 'Общий чат', links: 'Обсуждение связок', calls: 'Коллы', off: 'Не учитывать' }

// Раздел «Таблица лидеров» = репутационный рейтинг месяца по инструкции клуба:
// баллы получает тот, кому помогли (спасибо / реакции), плюс отчёты и участие.
export default function RatingAdmin() {
  const [month, setMonth] = useState(monthNow())
  const [data, setData] = useState<AdminRating | null>(null)
  const [cfg, setCfg] = useState<RatingConfig | null>(null)
  const [dirty, setDirty] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [events, setEvents] = useState<RatingEvent[]>([])
  const [adj, setAdj] = useState({ pts: '', reason: '' })

  function load(m = month) {
    setData(null)
    getAdminRating(m).then((d) => { setData(d); setCfg(d.config); setDirty(false) })
      .catch((e) => setMsg((e as Error).message === 'unauth' ? 'Сессия истекла — войдите заново' : 'Не удалось загрузить рейтинг'))
  }
  useEffect(() => { load(month); setOpen(null) }, [month]) // eslint-disable-line react-hooks/exhaustive-deps

  async function act(fn: () => Promise<unknown>, ok: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return
    setBusy(true); setMsg('')
    try { await fn(); setMsg(ok); load(month) } catch (e) { setMsg(`Ошибка: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  async function toggle(userId: string) {
    if (open === userId) { setOpen(null); return }
    setOpen(userId); setEvents([]); setAdj({ pts: '', reason: '' })
    try { setEvents((await getRatingEvents(month, userId)).events) } catch { setEvents([]) }
  }

  const upd = (fn: (c: RatingConfig) => RatingConfig) => { if (cfg) { setCfg(fn(cfg)); setDirty(true) } }
  const res = data?.result
  const P = cfg?.points

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Таблица лидеров · рейтинг месяца</h1>
          <div className="page-sub">Баллы получает тот, кому помогли: «спасибо» в ответ на его сообщение и положительные реакции. Плюс отчёты и участие.</div>
        </div>
        <div className="row">
          <button className="btn btn-ghost" onClick={() => setMonth(shift(month, -1))}>‹</button>
          <b style={{ minWidth: 90, textAlign: 'center' }}>{month}</b>
          <button className="btn btn-ghost" disabled={month >= monthNow()} onClick={() => setMonth(shift(month, 1))}>›</button>
        </div>
      </div>
      {msg && <div className="msg">{msg}</div>}

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <b>Итоги месяца</b>
            <div className="page-sub">
              {res ? `Зафиксированы ${dateStr(res.finalizedAt)}${res.awardedAt ? ` · призы начислены ${dateStr(res.awardedAt)}` : ' · призы не начислены'}${res.announcedAt ? ` · объявлено ${dateStr(res.announcedAt)}` : ''}` : 'Ещё не подведены (автоматически — 1-го числа следующего месяца)'}
            </div>
          </div>
          <div className="row">
            <button className="btn btn-ghost" disabled={busy || !!res?.awardedAt} onClick={() => act(() => finalizeRating(month, !!res), 'Итоги зафиксированы ✓', res ? 'Пересчитать итоги заново?' : undefined)}>{res ? 'Пересчитать' : 'Подвести итоги'}</button>
            <button className="btn btn-gold" disabled={busy || !res || !!res.awardedAt} onClick={() => act(() => awardRating(month), 'Призы начислены ✓', 'Начислить призы? Месяцы клуба добавятся к сроку доступа.')}>Начислить призы</button>
            <button className="btn btn-ghost" disabled={busy || !res} onClick={() => act(() => announceRating(month), 'Итоги опубликованы в чате ✓', 'Опубликовать итоги в основной чат клуба?')}>Объявить в чат</button>
          </div>
        </div>
        {res && res.winners.length > 0 && (
          <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
            {res.winners.map((w) => (
              <div key={w.place}>{['🥇', '🥈', '🥉'][w.place - 1]} <b>{w.name}</b> · {w.score} баллов · {w.prize.title}{w.note ? <span className="page-sub"> — {w.note}</span> : null}</div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <b>Таблица месяца</b> <span className="page-sub">· нажми на строку — журнал «за что» и ручная корректировка</span>
        {!data ? <div className="td-empty">Загрузка…</div> : data.standings.length === 0 ? <div className="td-empty">Пока нет баллов.</div> : (
          <table className="rt-tbl" style={{ marginTop: 10 }}>
            <thead><tr><th>#</th><th>Резидент</th><th>Итого</th><th>🤝 Польза</th><th>📊 Отчёты</th><th>💬 Участие</th></tr></thead>
            <tbody>
              {data.standings.map((s) => (
                <Fragment key={s.userId}>
                  <tr onClick={() => toggle(s.userId)} style={{ cursor: 'pointer' }}>
                    <td>{s.rank ?? '—'}</td>
                    <td>{s.name}{!s.eligible && <span className="page-sub"> · доступ истёк, вне зачёта</span>}</td>
                    <td><b>{s.total}</b></td>
                    <td>{s.parts.help} <span className="page-sub">({s.stats.thanks} спасибо, {s.stats.reactions} реакц.)</span></td>
                    <td>{s.parts.reports} <span className="page-sub">({s.stats.deals} сделок)</span></td>
                    <td>{s.parts.activity}</td>
                  </tr>
                  {open === s.userId && (
                    <tr><td colSpan={6} style={{ background: 'var(--panel-2, rgba(255,255,255,.03))' }}>
                      <div className="row">
                        <input className="input num" placeholder="±баллы" value={adj.pts} onChange={(e) => setAdj({ ...adj, pts: e.target.value })} />
                        <input className="input" style={{ maxWidth: 320 }} placeholder="За что (видно резиденту)" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} />
                        <button className="btn btn-gold" disabled={busy || !Number(adj.pts)} onClick={() => act(() => addRatingPoints(s.userId, Number(adj.pts), adj.reason), 'Баллы скорректированы ✓')}>Применить</button>
                      </div>
                      <div style={{ display: 'grid', gap: 4, marginTop: 8, maxHeight: 260, overflow: 'auto' }}>
                        {events.length === 0 ? <span className="page-sub">Журнал пуст или загружается…</span> : events.map((e) => (
                          <div key={e.id} style={{ fontSize: 13 }}><b style={{ color: e.pts < 0 ? 'var(--red, #ff6178)' : 'var(--green)' }}>{e.pts > 0 ? '+' : ''}{e.pts}</b> · {e.reason}{e.fromId ? <span className="page-sub"> · от {e.fromId}</span> : null} <span className="page-sub">· {dateStr(e.at)}</span></div>
                        ))}
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <b>Правила и призы</b>
        {!cfg || !P ? <div className="td-empty">Загрузка…</div> : (
          <div style={{ display: 'grid', gap: 16, marginTop: 10 }}>
            <table className="rt-tbl" style={{ maxWidth: 560 }}>
              <thead><tr><th>Ветка</th><th>За «спасибо»</th><th>За реакцию</th></tr></thead>
              <tbody>
                {(['flood', 'links', 'calls'] as const).map((k) => (
                  <tr key={k}><td>{KIND[k]}</td>
                    <td><input className="input num" type="number" step="0.1" min={0} value={P[k].thanks} onChange={(e) => upd((c) => ({ ...c, points: { ...c.points, [k]: { ...c.points[k], thanks: Number(e.target.value) } } }))} /></td>
                    <td><input className="input num" type="number" step="0.1" min={0} value={P[k].reaction} onChange={(e) => upd((c) => ({ ...c, points: { ...c.points, [k]: { ...c.points[k], reaction: Number(e.target.value) } } }))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row">
              <div><label>За сделку в отчёте</label><input className="input num" type="number" step="0.5" min={0} value={P.report} onChange={(e) => upd((c) => ({ ...c, points: { ...c.points, report: Number(e.target.value) } }))} /></div>
              <div><label>За сообщение (участие)</label><input className="input num" type="number" step="0.05" min={0} value={P.activity} onChange={(e) => upd((c) => ({ ...c, points: { ...c.points, activity: Number(e.target.value) } }))} /></div>
              <div><label>За участие в эфире</label><input className="input num" type="number" step="0.5" min={0} value={P.efir ?? 3} onChange={(e) => upd((c) => ({ ...c, points: { ...c.points, efir: Number(e.target.value) } }))} /></div>
              <div><label>Наград от 1 человека в день</label><input className="input num" type="number" min={1} value={cfg.limits.pairPerDay} onChange={(e) => upd((c) => ({ ...c, limits: { ...c.limits, pairPerDay: Number(e.target.value) } }))} /></div>
              <div><label>Потолок пользы в день</label><input className="input num" type="number" min={1} value={cfg.limits.receiverDayCap} onChange={(e) => upd((c) => ({ ...c, limits: { ...c.limits, receiverDayCap: Number(e.target.value) } }))} /></div>
            </div>
            <div>
              <label>Ветки чата (бот находит темы сам по сообщениям)</label>
              {Object.keys(cfg.topics).length === 0 ? <div className="page-sub">Темы появятся после первых сообщений в чате.</div> : (
                <div className="row">
                  {Object.entries(cfg.topics).map(([id, t]) => (
                    <div key={id}><div className="page-sub">{t.name || `Тема ${id}`}</div>
                      <select className="input" value={t.kind} onChange={(e) => upd((c) => ({ ...c, topics: { ...c.topics, [id]: { ...t, kind: e.target.value as TopicKind } } }))}>
                        {(Object.keys(KIND) as TopicKind[]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label>Положительные реакции</label>
              <input className="input" value={cfg.positiveReactions.join(' ')} onChange={(e) => upd((c) => ({ ...c, positiveReactions: e.target.value.split(/\s+/).filter(Boolean) }))} />
            </div>
            {cfg.prizes.map((p, i) => (
              <div key={p.place} className="row" style={{ alignItems: 'flex-end' }}>
                <div style={{ width: 40, fontSize: 22 }}>{['🥇', '🥈', '🥉'][i]}</div>
                <div style={{ flex: 1, minWidth: 220 }}><label>Приз (текст в приложении)</label><input className="input" value={p.title} onChange={(e) => upd((c) => ({ ...c, prizes: c.prizes.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) }))} /></div>
                <div><label>Мес. клуба</label><input className="input num" type="number" min={0} max={12} value={p.clubMonths} onChange={(e) => upd((c) => ({ ...c, prizes: c.prizes.map((x, j) => (j === i ? { ...x, clubMonths: Number(e.target.value) } : x)) }))} /></div>
                <div><label>Мес. Arbix</label><input className="input num" type="number" min={0} max={12} value={p.arbixMonths} onChange={(e) => upd((c) => ({ ...c, prizes: c.prizes.map((x, j) => (j === i ? { ...x, arbixMonths: Number(e.target.value) } : x)) }))} /></div>
              </div>
            ))}
            <div><button className="btn btn-gold" disabled={!dirty || busy} onClick={() => cfg && act(() => saveRatingConfig(cfg), 'Правила сохранены ✓')}>Сохранить правила</button></div>
          </div>
        )}
      </div>
    </div>
  )
}
