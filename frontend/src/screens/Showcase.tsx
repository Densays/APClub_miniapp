import { useEffect, useState } from 'react'
import './Showcase.css'
import Header from '../components/Header'
import { getRating, type Rating, type RatingParts } from '../api'

// Витрина клуба: репутационный рейтинг месяца и бонусы призёрам.
// Баллы получает тот, кому помогли (спасибо / реакции на его сообщения), плюс отчёты и участие.
const MEDAL = ['🥇', '🥈', '🥉']
const PARTS: { key: keyof RatingParts; icon: string; label: string }[] = [
  { key: 'help', icon: '🤝', label: 'Польза другим' },
  { key: 'reports', icon: '📊', label: 'Отчёты' },
  { key: 'activity', icon: '💬', label: 'Участие' },
]
const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('ru-RU')
const plural = (n: number, one: string, few: string, many: string) => (n % 10 === 1 && n % 100 !== 11 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many)
const when = (ms: number) => new Date(ms).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })

function Avatar({ src, name, size = 36 }: { src: string; name: string; size?: number }) {
  return (
    <span className="sc-av" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {src ? <img src={src} alt="" /> : (name[0] ?? '·')}
    </span>
  )
}

export default function Showcase({ onBack, onOpenReview }: { onBack?: () => void; onOpenReview?: () => void }) {
  const [r, setR] = useState<Rating | null>(null)
  const [err, setErr] = useState(false)
  const [openRule, setOpenRule] = useState<number | null>(0)

  useEffect(() => {
    let alive = true
    getRating().then((d) => { if (alive) setR(d) }).catch(() => { if (alive) setErr(true) })
    return () => { alive = false }
  }, [])

  if (err || !r) return (
    <div className="showcase"><Header title="Таблица лидеров" onBack={onBack} />
      <div className="sc-body"><div className="sc-empty">{err ? 'Не удалось загрузить рейтинг. Попробуй позже.' : 'Загружаем…'}</div></div>
    </div>
  )

  const me = r.me
  const p = r.points
  const rules = [
    {
      t: '🤝 Польза другим — главное',
      x: <>
        <p>Баллы получает тот, <b>кому помогли</b>. Ответь на сообщение человека, который тебе помог, со словами «спасибо», «помог» (или отметь его: «@ник спасибо, помог») — баллы уйдут ему, а не тебе. Положительная реакция на сообщение тоже даёт баллы его автору.</p>
        <div className="sc-tbl">
          <div><span>Ветка</span><span>Спасибо</span><span>Реакция</span></div>
          <div><span>💬 Основной чат, идеи, оффтоп</span><b>+{fmt(p.flood.thanks)}</b><b>{p.flood.reaction ? `+${fmt(p.flood.reaction)}` : 'нет'}</b></div>
          <div><span>🔗 Связки, листинги, вайбкодинг</span><b>+{fmt(p.links.thanks)}</b><b>+{fmt(p.links.reaction)}</b></div>
        </div>
        <p className="sc-dim">Засчитываются реакции: {r.reactions.filter((x) => !x.includes('\uFE0F')).join(' ')}</p>
      </>,
    },
    { t: '📊 Отчёты', x: <p>За каждую сделку из разбора, отправленного в чат через «Подготовку к разбору», — <b>+{fmt(p.report)}</b>. Сделка засчитывается, если приложен скриншот и заполнены выводы. До {r.limits.reportMaxDeals} сделок в месяц.</p> },
    { t: '🎥 Эфиры', x: <p>Зарегистрировался на эфир и зашёл в Zoom через приложение (календарь → «Подключиться») во время эфира — <b>+{fmt(p.efir ?? 3)}</b>. Засчитывается один раз за эфир.</p> },
    { t: '💬 Участие', x: <p>Содержательное сообщение в обсуждении связок, листингах или вайбкодинге — <b>+{fmt(p.activity)}</b>, не больше {fmt(r.limits.activityDayCap)} в день. Просто общение много не даёт: ценится польза другим.</p> },
    { t: '🛡 Честная игра', x: <p>Себя благодарить нельзя. Один человек может наградить другого не больше {r.limits.pairPerDay} раз в день. На одно сообщение засчитывается до {r.limits.giversPerMessage} благодарностей и реакций. Снял реакцию — баллы списываются. Бонусы получают только резиденты с действующим доступом на момент итогов.</p> },
  ]

  return (
    <div className="showcase">
      <Header title="Таблица лидеров" onBack={onBack} />
      <div className="sc-body">
        <div className="sc-hero">
          <div className="sc-hero-month">{r.title}</div>
          <div className="sc-hero-title">Рейтинг месяца</div>
          <div className="sc-hero-sub">Помогай другим, делись разборами — в конце месяца тройка лучших получает бонусы. До итогов {r.daysLeft} {plural(r.daysLeft, 'день', 'дня', 'дней')}.</div>
        </div>

        <div className="sc-prizes">
          {r.prizes.map((x, i) => (
            <div key={x.place} className={`sc-prize p${x.place}`}>
              <div className="sc-prize-medal">{MEDAL[i]}</div>
              <div className="sc-prize-place">{x.place} место</div>
              <div className="sc-prize-text">{x.title}</div>
            </div>
          ))}
        </div>

        <div className="sc-cols">
        <div className="sc-col">
        <div className="sc-card">
          <div className="sc-card-title">Твоя позиция</div>
          {me && me.total > 0 ? (
            <>
              <div className="sc-me-row">
                <div className="sc-me-rank">{me.rank ? `#${me.rank}` : '—'}<small>{me.rank ? `из ${r.participants}` : 'вне зачёта'}</small></div>
                <div className="sc-me-score">{fmt(me.total)}<small>{plural(Math.round(me.total), 'балл', 'балла', 'баллов')}</small></div>
              </div>
              {me.toNext !== null && <div className="sc-me-next">До {(me.rank ?? 2) - 1} места: {fmt(me.toNext)} {plural(Math.ceil(me.toNext), 'балл', 'балла', 'баллов')}</div>}
              {me.rank !== null && me.rank <= 3 && <div className="sc-me-next sc-me-win">Сейчас ты в призовой тройке 🎉</div>}
              {!me.eligible && <div className="sc-me-next">Доступ к клубу закончился — в итогах месяца не участвуешь.</div>}
            </>
          ) : (
            <div className="sc-me-none">Пока баллов нет. Помоги кому-нибудь в обсуждении связок — когда тебя поблагодарят или поставят реакцию, баллы появятся здесь.</div>
          )}
          <div className="sc-bars">
            {PARTS.map((x) => (
              <div key={x.key} className="sc-bar">
                <div className="sc-bar-head">
                  <span>{x.icon} {x.label}</span>
                  <b>{fmt(me?.parts[x.key] ?? 0)}{x.key === 'help' && me ? ` · ${me.stats.thanks} спасибо, ${me.stats.reactions} ${plural(me.stats.reactions, 'реакция', 'реакции', 'реакций')}` : x.key === 'reports' && me ? ` · ${me.stats.deals} ${plural(me.stats.deals, 'сделка', 'сделки', 'сделок')}` : ''}</b>
                </div>
                <div className="sc-bar-track"><i style={{ width: `${me?.pct[x.key] ?? 0}%` }} /></div>
              </div>
            ))}
          </div>
          <button className="sc-cta" onClick={onOpenReview}>📊 Отправить разбор (+{fmt(p.report)} за сделку)</button>
        </div>

        {r.history.length > 0 && (
          <div className="sc-card">
            <div className="sc-card-title">За что начислено</div>
            {r.history.map((h, i) => (
              <div key={i} className="sc-hist">
                <span className={`sc-hist-pts${h.pts < 0 ? ' neg' : ''}`}>{h.pts > 0 ? '+' : ''}{fmt(h.pts)}</span>
                <span className="sc-hist-r">{h.reason}</span>
                <small>{when(h.at)}</small>
              </div>
            ))}
          </div>
        )}

        </div>

        <div className="sc-col">
        <div className="sc-card">
          <div className="sc-card-title">Топ-10 месяца</div>
          {r.top.length === 0 && <div className="sc-me-none">Рейтинг только начался — первые баллы ещё впереди.</div>}
          {r.top.map((t) => (
            <div key={t.rank} className={`sc-row${t.isMe ? ' me' : ''}`}>
              <span className="sc-row-rank">{t.rank <= 3 ? MEDAL[t.rank - 1] : t.rank}</span>
              <Avatar src={t.avatar} name={t.name} />
              <span className="sc-row-name">{t.name}{t.isMe ? ' · ты' : ''}<small>🤝 {fmt(t.parts.help)} · 📊 {fmt(t.parts.reports)} · 💬 {fmt(t.parts.activity)}</small></span>
              <span className="sc-row-score">{fmt(t.total)}</span>
            </div>
          ))}
        </div>

        {r.last.length > 0 && (
          <div className="sc-card">
            <div className="sc-card-title">Прошлые итоги</div>
            {r.last.map((m) => (
              <div key={m.month} className="sc-last">
                <div className="sc-last-m">{m.title}</div>
                {m.winners.map((x) => (
                  <div key={x.place} className="sc-last-w"><span>{MEDAL[x.place - 1]}</span><Avatar src={x.avatar} name={x.name} size={26} /><b>{x.name}</b><small>{x.prize}</small></div>
                ))}
              </div>
            ))}
          </div>
        )}

        <div className="sc-card">
          <div className="sc-card-title">Как получить баллы</div>
          {rules.map((x, i) => (
            <div key={x.t} className={`sc-rule${openRule === i ? ' open' : ''}`}>
              <button className="sc-rule-h" onClick={() => setOpenRule(openRule === i ? null : i)}><span>{x.t}</span><i>▸</i></button>
              {openRule === i && <div className="sc-rule-b">{x.x}</div>}
            </div>
          ))}
        </div>
        </div>
        </div>
      </div>
    </div>
  )
}
