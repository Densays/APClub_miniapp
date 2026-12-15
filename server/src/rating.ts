// Витрина клуба: репутационный рейтинг резидентов за календарный месяц (МСК).
// Логика по инструкции клуба: баллы получает тот, КОМУ помогли. Человек отвечает на
// сообщение помогавшего со «спасибо» / отмечает его «@ник спасибо, помог» или ставит
// положительную реакцию. Вес зависит от ветки чата:
//   флудилка          +0.2  (только благодарности, реакции отключены)
//   обсуждение связок +2    (благодарности + реакции)
//   коллы             +5    (благодарности + реакции; автор колла получает максимум)
// Плюс отчёты (разборы сделок, отправленные в чат) и небольшой балл за участие.
// Заработок в рейтинг НЕ входит: важнее польза другим и отчёты.
//
// Служебные записи в profiles (их мало): __rcfg — настройки, __rres:<мес> — итоги месяца.
// Журнал баллов и индекс сообщений — в ratingStore.ts (отдельные таблицы).

import { store } from './store.ts'
import type { Profile } from './store.ts'
import type { Review } from './reviewStore.ts'
import { ratingStore, type RatingEvent } from './ratingStore.ts'

const MSK_OFFSET = 3 * 3600 * 1000
const RESERVED = '__'
const asProfile = (o: unknown) => o as Partial<Profile>
const getRow = async <T>(key: string): Promise<T | null> => (await store.get(key)) as unknown as T | null
const round = (n: number) => Math.round(n * 100) / 100

// ── Календарь (МСК) ──────────────────────────────────────────────────────────
export const monthKey = (ms: number): string => new Date(ms + MSK_OFFSET).toISOString().slice(0, 7)
const dayKey = (ms: number): string => new Date(ms + MSK_OFFSET).toISOString().slice(0, 10)
export const monthStartMs = (key: string): number => { const [y, m] = key.split('-').map(Number); return Date.UTC(y, m - 1, 1) - MSK_OFFSET }
export const nextMonthKey = (key: string): string => { const [y, m] = key.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}` }
export const prevMonthKey = (key: string): string => { const [y, m] = key.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}` }
const MONTH_RU = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
export const monthTitle = (key: string): string => { const [y, m] = key.split('-').map(Number); return `${MONTH_RU[m - 1][0].toUpperCase()}${MONTH_RU[m - 1].slice(1)} ${y}` }

// ── Настройки ────────────────────────────────────────────────────────────────
export type TopicKind = 'flood' | 'links' | 'calls' | 'off'
export type Prize = { place: 1 | 2 | 3; title: string; clubMonths: number; arbixMonths: number }
export type RatingConfig = {
  points: {
    flood: { thanks: number; reaction: number }
    links: { thanks: number; reaction: number }
    calls: { thanks: number; reaction: number }
    report: number // за засчитанную сделку из разбора
    activity: number // за содержательное своё сообщение (не в общем чате)
    efir: number // за участие в эфире: регистрация + вход в Zoom из приложения во время эфира
  }
  limits: {
    pairPerDay: number // сколько раз в день один человек может «наградить» другого
    receiverDayCap: number // потолок баллов пользы на человека в день
    giversPerMessage: number // сколько благодарностей/реакций засчитываем на одно сообщение
    activityDayCap: number // потолок баллов за участие в день
    activityMinLen: number // минимальная длина сообщения для балла за участие
    activityCooldownSec: number
    reportMinScreens: number
    reportMaxDeals: number // засчитываемых сделок в месяц
  }
  positiveReactions: string[]
  topics: Record<string, { name?: string; kind: TopicKind }> // threadId → ветка (общий чат = 'general')
  prizes: Prize[]
}

export const DEFAULT_REACTIONS = ['🙏', '🫶', '❤', '❤️', '🤝', '👏', '⭐', '⭐️', '🏆', '💎', '🚀', '💰', '🔥', '💪', '👍', '✅', '🎯', '💯', '👑', '🥇', '🏅', '❤‍🔥', '😍', '🤩']

export const DEFAULT_RATING_CONFIG: RatingConfig = {
  points: {
    flood: { thanks: 0.2, reaction: 0 },
    links: { thanks: 2, reaction: 2 },
    calls: { thanks: 5, reaction: 5 },
    report: 5,
    activity: 0.1,
    efir: 3,
  },
  limits: {
    pairPerDay: 3, receiverDayCap: 60, giversPerMessage: 15,
    activityDayCap: 1, activityMinLen: 30, activityCooldownSec: 60,
    reportMinScreens: 1, reportMaxDeals: 20,
  },
  positiveReactions: DEFAULT_REACTIONS,
  topics: {},
  prizes: [
    { place: 1, title: '1 месяц клуба + 1 месяц Arbix Scanner в подарок', clubMonths: 1, arbixMonths: 1 },
    { place: 2, title: 'Скидка 50 % на месяц клуба и месяц Arbix Scanner', clubMonths: 0, arbixMonths: 0 },
    { place: 3, title: 'Скидка 25 % на месяц клуба', clubMonths: 0, arbixMonths: 0 },
  ],
}

let cfgCache: { at: number; cfg: RatingConfig } | null = null
export async function loadRatingConfig(): Promise<RatingConfig> {
  if (cfgCache && Date.now() - cfgCache.at < 60_000) return cfgCache.cfg
  const row = await getRow<Partial<RatingConfig>>('__rcfg')
  const d = DEFAULT_RATING_CONFIG
  const rp = row?.points
  const cfg: RatingConfig = {
    points: {
      flood: { ...d.points.flood, ...(rp?.flood ?? {}) }, links: { ...d.points.links, ...(rp?.links ?? {}) }, calls: { ...d.points.calls, ...(rp?.calls ?? {}) },
      report: typeof rp?.report === 'number' ? rp.report : d.points.report, activity: typeof rp?.activity === 'number' ? rp.activity : d.points.activity,
      efir: typeof rp?.efir === 'number' ? rp.efir : d.points.efir,
    },
    limits: { ...d.limits, ...(row?.limits ?? {}) },
    positiveReactions: Array.isArray(row?.positiveReactions) && row!.positiveReactions.length ? row!.positiveReactions : d.positiveReactions,
    topics: { ...(row?.topics ?? {}) },
    prizes: Array.isArray(row?.prizes) && row!.prizes.length ? row!.prizes : d.prizes,
  }
  cfgCache = { at: Date.now(), cfg }
  return cfg
}
async function writeConfig(cfg: RatingConfig) {
  await store.upsert('__rcfg', asProfile(cfg))
  cfgCache = { at: Date.now(), cfg }
}
export async function saveRatingConfig(input: unknown): Promise<RatingConfig> {
  const cur = await loadRatingConfig()
  const o = (input ?? {}) as Partial<RatingConfig>
  const n = (v: unknown, def: number, min = 0, max = 1000) => (typeof v === 'number' && isFinite(v) ? Math.max(min, Math.min(max, v)) : def)
  const pair = (v: { thanks?: unknown; reaction?: unknown } | undefined, def: { thanks: number; reaction: number }) => ({ thanks: n(v?.thanks, def.thanks, 0, 100), reaction: n(v?.reaction, def.reaction, 0, 100) })
  const next: RatingConfig = {
    points: o.points ? {
      flood: pair(o.points.flood, cur.points.flood), links: pair(o.points.links, cur.points.links), calls: pair(o.points.calls, cur.points.calls),
      report: n(o.points.report, cur.points.report, 0, 100), activity: n(o.points.activity, cur.points.activity, 0, 10), efir: n(o.points.efir, cur.points.efir, 0, 100),
    } : cur.points,
    limits: o.limits ? Object.fromEntries(Object.entries(cur.limits).map(([k, v]) => [k, n((o.limits as Record<string, unknown>)[k], v, 0, 10_000)])) as RatingConfig['limits'] : cur.limits,
    positiveReactions: Array.isArray(o.positiveReactions) ? o.positiveReactions.filter((x) => typeof x === 'string' && x.length <= 8).slice(0, 60) : cur.positiveReactions,
    topics: o.topics && typeof o.topics === 'object'
      ? Object.fromEntries(Object.entries(o.topics).map(([id, t]) => [id, { name: String(t?.name ?? cur.topics[id]?.name ?? '').slice(0, 100), kind: (['flood', 'links', 'calls', 'off'].includes(t?.kind) ? t.kind : 'flood') as TopicKind }]))
      : cur.topics,
    prizes: Array.isArray(o.prizes) ? o.prizes.slice(0, 3).map((p, i) => ({
      place: (i + 1) as 1 | 2 | 3, title: String(p?.title ?? '').slice(0, 200), clubMonths: n(p?.clubMonths, 0, 0, 12), arbixMonths: n(p?.arbixMonths, 0, 0, 12),
    })) : cur.prizes,
  }
  await writeConfig(next)
  return next
}

// Ветка по названию темы (как в инструкции): флудилка / обсуждение связок / коллы.
function guessKind(name: string | undefined): TopicKind {
  const s = (name ?? '').toLowerCase()
  if (/кол[ыл]|сигнал|call/.test(s)) return 'calls'
  if (/связк|обсужд|разбор/.test(s)) return 'links'
  return 'flood'
}
const kindOf = (cfg: RatingConfig, topic: string): TopicKind => cfg.topics[topic]?.kind ?? (topic === 'general' ? 'flood' : guessKind(cfg.topics[topic]?.name))
const KIND_LABEL: Record<TopicKind, string> = { flood: 'общий чат', links: 'обсуждение связок', calls: 'коллы', off: 'не учитывается' }

// ── Telegram-типы (минимум, что нужно) ───────────────────────────────────────
type TgUser = { id: number; is_bot?: boolean; username?: string }
export type ChatMsg = {
  message_id?: number
  chat?: { id: number; type?: string }
  from?: TgUser
  text?: string; caption?: string; date?: number
  message_thread_id?: number
  is_topic_message?: boolean
  entities?: { type: string; offset: number; length: number; user?: TgUser }[]
  reply_to_message?: { message_id?: number; from?: TgUser; forum_topic_created?: { name?: string } }
  forum_topic_created?: { name?: string }
}
export type ReactionUpdate = {
  chat: { id: number }
  message_id: number
  user?: TgUser
  date?: number
  old_reaction?: { type: string; emoji?: string }[]
  new_reaction?: { type: string; emoji?: string }[]
}

const THANKS_RE = /спасиб|спс\b|благодар|помог|выручил|респект|thank|thx|🙏|🫶/i

// ── Начисление пользы (общая проверка лимитов) ───────────────────────────────
async function creditHelp(args: {
  id: string; receiver: string; giver: string; pts: number; reason: string; messageId?: number; topic: string; now: number
}): Promise<number> {
  const { receiver, giver, now } = args
  if (!(args.pts > 0) || receiver === giver) return 0 // сам себя не благодарит
  const cfg = await loadRatingConfig()
  const month = monthKey(now)
  const today = dayKey(now)
  const mine = await ratingStore.listMonth(month, receiver)
  const helpToday = mine.filter((e) => e.kind === 'help' && dayKey(e.at) === today)
  if (helpToday.filter((e) => e.fromId === giver).length >= cfg.limits.pairPerDay) return 0 // анти-сговор
  const todayPts = helpToday.reduce((a, e) => a + e.pts, 0)
  if (todayPts >= cfg.limits.receiverDayCap) return 0
  if (args.messageId !== undefined && mine.filter((e) => e.kind === 'help' && e.messageId === args.messageId).length >= cfg.limits.giversPerMessage) return 0
  const pts = round(Math.min(args.pts, cfg.limits.receiverDayCap - todayPts))
  const ok = await ratingStore.addEvent({
    id: args.id, month, userId: receiver, kind: 'help', pts, reason: args.reason, fromId: giver, messageId: args.messageId, topic: args.topic, at: now,
  })
  if (ok) boardCache.delete(month)
  return ok ? pts : 0
}

// ── Сообщение в чате клуба ───────────────────────────────────────────────────
// Индексирует сообщение (для реакций), начисляет благодарность адресату и малый балл за участие.
export async function recordChatMessage(m: ChatMsg, now = Date.now()): Promise<{ help: number; activity: number }> {
  const out = { help: 0, activity: 0 }
  const uid = m.from?.id
  if (!uid || m.from?.is_bot || !m.message_id) return out
  let cfg = await loadRatingConfig()
  const topic = m.message_thread_id ? String(m.message_thread_id) : 'general'
  // Название темы — из служебного сообщения о создании темы (приходит как reply_to_message).
  const tName = m.forum_topic_created?.name ?? m.reply_to_message?.forum_topic_created?.name
  if (tName && cfg.topics[topic]?.name !== tName) {
    cfg = { ...cfg, topics: { ...cfg.topics, [topic]: { name: tName, kind: cfg.topics[topic]?.kind ?? guessKind(tName) } } }
    await writeConfig(cfg)
  }
  const kind = kindOf(cfg, topic)
  await ratingStore.putMsg({ messageId: m.message_id, author: String(uid), topic, at: now })
  if (kind === 'off') return out
  const text = (m.text ?? m.caption ?? '').trim()
  if (!text || text.startsWith('/')) return out
  const giver = String(uid)

  // 1) Благодарность: ответ на сообщение другого человека (не на служебное «тема создана»).
  if (THANKS_RE.test(text)) {
    const r = m.reply_to_message
    const target = r && !r.forum_topic_created && r.from && !r.from.is_bot ? r.from : null
    if (target && r?.message_id) {
      const ref = await ratingStore.getMsg(r.message_id) // вес — по ветке исходного сообщения
      const k = ref ? kindOf(cfg, ref.topic) : kind
      if (k !== 'off') {
        out.help += await creditHelp({
          id: `thx:${r.message_id}:${giver}`, receiver: String(target.id), giver, now, topic: ref?.topic ?? topic,
          pts: cfg.points[k].thanks, reason: `спасибо · ${KIND_LABEL[k]}`, messageId: r.message_id,
        })
      }
    } else {
      // «@ivan спасибо, помог» — без ответа, через упоминание.
      for (const ent of m.entities ?? []) {
        let rid: string | null = null
        if (ent.type === 'text_mention' && ent.user && !ent.user.is_bot) rid = String(ent.user.id)
        else if (ent.type === 'mention') {
          const uname = text.slice(ent.offset + 1, ent.offset + ent.length).toLowerCase()
          const p = (await store.list()).find((x) => !x.userId.startsWith(RESERVED) && (x.username ?? '').toLowerCase() === uname)
          rid = p?.userId ?? null
        }
        if (!rid) continue
        out.help += await creditHelp({
          id: `thx:m${m.message_id}:${rid}`, receiver: rid, giver, now, topic,
          pts: cfg.points[kind].thanks, reason: `спасибо · ${KIND_LABEL[kind]}`,
        })
      }
    }
  }

  // 2) Участие: своё содержательное сообщение в рабочих ветках (во флудилке не считается).
  if (kind !== 'flood' && cfg.points.activity > 0 && text.replace(/https?:\/\/\S+/g, '').trim().length >= cfg.limits.activityMinLen) {
    const month = monthKey(now), today = dayKey(now)
    const acts = (await ratingStore.listMonth(month, giver)).filter((e) => e.kind === 'activity')
    const last = Math.max(0, ...acts.map((e) => e.at))
    const todayPts = acts.filter((e) => dayKey(e.at) === today).reduce((a, e) => a + e.pts, 0)
    if (now - last >= cfg.limits.activityCooldownSec * 1000 && todayPts < cfg.limits.activityDayCap) {
      const pts = round(Math.min(cfg.points.activity, cfg.limits.activityDayCap - todayPts))
      if (await ratingStore.addEvent({ id: `act:${m.message_id}`, month, userId: giver, kind: 'activity', pts, reason: `сообщение · ${KIND_LABEL[kind]}`, messageId: m.message_id, topic, at: now })) {
        out.activity = pts; boardCache.delete(month)
      }
    }
  }
  return out
}

// ── Реакция на сообщение ─────────────────────────────────────────────────────
// Положительная реакция → баллы автору сообщения; реакцию сняли → баллы списываются.
export async function recordReaction(r: ReactionUpdate, now = Date.now()): Promise<number> {
  const giver = r.user
  if (!giver || giver.is_bot) return 0 // анонимные реакции (от имени чата) не считаем
  const cfg = await loadRatingConfig()
  const isPos = (list?: { type: string; emoji?: string }[]) => (list ?? []).some((x) => x.type === 'emoji' && x.emoji && cfg.positiveReactions.includes(x.emoji))
  const had = isPos(r.old_reaction), has = isPos(r.new_reaction)
  const id = `rx:${r.message_id}:${giver.id}`
  if (had && !has) { await ratingStore.removeEvent(id); boardCache.clear(); return 0 }
  if (!has || had) return 0
  const ref = await ratingStore.getMsg(r.message_id)
  if (!ref) return 0 // сообщение было до запуска учёта — автора не знаем
  const k = kindOf(cfg, ref.topic)
  if (k === 'off') return 0
  const emoji = (r.new_reaction ?? []).find((x) => x.emoji && cfg.positiveReactions.includes(x.emoji))?.emoji ?? ''
  return creditHelp({
    id, receiver: ref.author, giver: String(giver.id), now, topic: ref.topic, messageId: r.message_id,
    pts: cfg.points[k].reaction, reason: `реакция ${emoji} · ${KIND_LABEL[k]}`,
  })
}

// ── Отчёты (разборы, отправленные в чат) ─────────────────────────────────────
// Сделка засчитывается, если есть скриншоты (не меньше reportMinScreens) и заполнены выводы.
export async function recordReport(review: Review, now = Date.now()): Promise<number> {
  const cfg = await loadRatingConfig()
  const month = monthKey(now)
  let have = (await ratingStore.listMonth(month, review.userId)).filter((e) => e.kind === 'report').length
  let added = 0
  for (let i = 0; i < review.deals.length; i++) {
    const d = review.deals[i]
    if (have >= cfg.limits.reportMaxDeals) break
    if (Object.keys(d.images).length < cfg.limits.reportMinScreens || !d.conclusions.trim()) continue
    // id = разбор + сделка: повторная отправка того же разбора не удваивает баллы
    if (await ratingStore.addEvent({ id: `rep:${review.id}:${i}`, month, userId: review.userId, kind: 'report', pts: cfg.points.report, reason: `разбор сделки ${d.pair}`, at: now })) { have++; added++ }
  }
  if (added) boardCache.delete(month)
  return added
}

// Ручная корректировка баллов админом (например, за эфир или помощь вне чата). Может быть отрицательной.
export async function addManualPoints(userId: string, pts: number, reason: string, now = Date.now()) {
  const e: RatingEvent = { id: `man:${now}:${userId}`, month: monthKey(now), userId, kind: 'manual', pts: round(pts), reason: reason.slice(0, 200) || 'корректировка', at: now }
  await ratingStore.addEvent(e)
  boardCache.clear()
  return e
}

// ── Таблица месяца ───────────────────────────────────────────────────────────
export type Parts = { help: number; reports: number; activity: number }
export type Standing = {
  userId: string; name: string; avatar: string; hidden: boolean; eligible: boolean
  total: number; rank: number | null
  parts: Parts // баллы по направлениям (ручные корректировки входят в help)
  pct: Parts // доля от лидера направления (для полосок), 0..100
  stats: { thanks: number; reactions: number; deals: number }
}
export type Board = { month: string; standings: Standing[] }
const boardCache = new Map<string, { at: number; board: Board }>()

const isEligible = (p: Profile, now: number) => Boolean(p.registeredAt) && (p.accessUntil == null || p.accessUntil > now)

export async function computeBoard(month: string, fresh = false): Promise<Board> {
  const hit = boardCache.get(month)
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.board
  const [events, all] = await Promise.all([ratingStore.listMonth(month), store.list()])
  const now = Date.now()
  const members = all.filter((p) => !p.userId.startsWith(RESERVED) && p.registeredAt)
  const empty = () => ({ parts: { help: 0, reports: 0, activity: 0 }, stats: { thanks: 0, reactions: 0, deals: 0 } })
  const agg = new Map<string, ReturnType<typeof empty>>()
  for (const e of events) {
    const a = agg.get(e.userId) ?? empty()
    if (e.kind === 'help' || e.kind === 'manual') a.parts.help += e.pts
    else if (e.kind === 'report') { a.parts.reports += e.pts; a.stats.deals++ }
    else a.parts.activity += e.pts
    if (e.kind === 'help') { if (e.id.startsWith('rx:')) a.stats.reactions++; else a.stats.thanks++ }
    agg.set(e.userId, a)
  }
  const rows: Standing[] = members.map((p) => {
    const a = agg.get(p.userId) ?? empty()
    const parts = { help: round(a.parts.help), reports: round(a.parts.reports), activity: round(a.parts.activity) }
    const hidden = p.showProfile === false
    return {
      userId: p.userId, hidden, eligible: isEligible(p, now),
      name: hidden ? 'Скрытый резидент' : `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || 'Резидент',
      avatar: hidden ? '' : p.avatar ?? '',
      total: round(parts.help + parts.reports + parts.activity), rank: null, parts, pct: { help: 0, reports: 0, activity: 0 }, stats: a.stats,
    }
  })
  const max = { help: Math.max(0, ...rows.map((r) => r.parts.help)), reports: Math.max(0, ...rows.map((r) => r.parts.reports)), activity: Math.max(0, ...rows.map((r) => r.parts.activity)) }
  for (const r of rows) for (const k of ['help', 'reports', 'activity'] as const) r.pct[k] = max[k] > 0 ? Math.round((Math.max(0, r.parts[k]) / max[k]) * 100) : 0
  rows.sort((a, b) => b.total - a.total || b.parts.help - a.parts.help || b.parts.reports - a.parts.reports || a.name.localeCompare(b.name))
  let rank = 0
  for (const r of rows) if (r.total > 0 && r.eligible) r.rank = ++rank // бонусы — только тем, кто в клубе на момент итогов
  const board: Board = { month, standings: rows }
  boardCache.set(month, { at: Date.now(), board })
  return board
}

export async function userEvents(month: string, userId: string, limit = 30): Promise<RatingEvent[]> {
  return (await ratingStore.listMonth(month, userId)).sort((a, b) => b.at - a.at).slice(0, limit)
}

// ── Итоги месяца ─────────────────────────────────────────────────────────────
export type Winner = { place: 1 | 2 | 3; userId: string; name: string; avatar: string; score: number; prize: Prize; note?: string }
export type MonthResult = { month: string; winners: Winner[]; finalizedAt: number; awardedAt?: number; announcedAt?: number }

export const getResult = (month: string) => getRow<MonthResult>(`__rres:${month}`)
export async function listResults(limit = 6): Promise<MonthResult[]> {
  const all = await store.list()
  return all.filter((p) => p.userId.startsWith('__rres:')).map((p) => p as unknown as MonthResult)
    .sort((a, b) => b.month.localeCompare(a.month)).slice(0, limit)
}

export async function finalizeMonth(month: string, force = false): Promise<MonthResult> {
  const have = await getResult(month)
  if (have && !force) return have
  if (have?.awardedAt) return have // призы уже начислены — пересчёт запрещён, чтобы не раздать дважды
  const cfg = await loadRatingConfig()
  const board = await computeBoard(month, true)
  const winners: Winner[] = board.standings.filter((s) => s.rank !== null && s.rank <= 3).map((s) => ({
    place: s.rank as 1 | 2 | 3, userId: s.userId, name: s.name, avatar: s.avatar, score: s.total,
    prize: cfg.prizes[(s.rank as number) - 1] ?? { place: s.rank as 1 | 2 | 3, title: '', clubMonths: 0, arbixMonths: 0 },
  }))
  const res: MonthResult = { month, winners, finalizedAt: Date.now() }
  await store.upsert(`__rres:${month}`, asProfile(res))
  return res
}

const addMonths = (ms: number, n: number) => { const d = new Date(ms); d.setMonth(d.getMonth() + n); return d.getTime() }

// Начисление призов: +месяцы клуба к сроку доступа; месяц Arbix — в «ручные доступы» (активирует поддержка).
export async function awardMonth(month: string): Promise<MonthResult | null> {
  const res = await getResult(month)
  if (!res) return null
  if (res.awardedAt) return res
  for (const w of res.winners) {
    const p = await store.get(w.userId)
    if (!p) continue
    const patch: Partial<Profile> = {}
    if (w.prize.clubMonths > 0) {
      // Бессрочный доступ (срок не задан) не трогаем: иначе подарок превратился бы в ограничение.
      if (typeof p.accessUntil === 'number') patch.accessUntil = addMonths(Math.max(p.accessUntil, Date.now()), w.prize.clubMonths)
      else w.note = 'Доступ бессрочный — месяц клуба не добавлялся'
    }
    if (w.prize.arbixMonths > 0) patch.grants = [...(p.grants ?? []), `Arbix · ${w.prize.arbixMonths} мес (итоги ${monthTitle(month)})`]
    // Скидки не начисляются автоматически — фиксируем приз в «ручных доступах», применяет поддержка при оплате.
    if (!w.prize.clubMonths && !w.prize.arbixMonths && w.prize.title) patch.grants = [...(p.grants ?? []), `${w.prize.title} (итоги ${monthTitle(month)})`]
    if (Object.keys(patch).length) await store.upsert(w.userId, patch)
  }
  const next = { ...res, winners: res.winners, awardedAt: Date.now() }
  await store.upsert(`__rres:${month}`, asProfile(next))
  return next
}

const MEDAL = ['🥇', '🥈', '🥉']
export function announcementText(res: MonthResult): string {
  const e = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const lines = res.winners.map((w) => `${MEDAL[w.place - 1]} <b>${w.place} место — ${e(w.name)}</b> · ${w.score} баллов\n${e(w.prize.title)}`).join('\n\n')
  return (
    `🏆 <b>Итоги месяца — ${monthTitle(res.month)}</b>\n\n` +
    `Подведены итоги: польза другим участникам, отчёты по сделкам и участие в обсуждениях.\n\n` +
    `<b>Победители:</b>\n\n${lines || 'В этом месяце призёров нет.'}\n\n` +
    `Спасибо всем за разборы, рабочие связки и помощь новичкам. Помогайте другим и делитесь опытом — в следующем месяце в тройке можете оказаться вы. 🚀\n\n` +
    `Поздравляем призёров! 🎉\n\n` +
    `<b>Важно:</b>\n• ${res.awardedAt ? 'Месяц клуба уже добавлен к сроку доступа, месяц Arbix активирует поддержка.' : 'Бонусы будут начислены в ближайшее время, месяц Arbix активирует поддержка.'}\n` +
    `• Свои баллы и за что они начислены — в приложении: Профиль → Таблица лидеров.\n` +
    `• Бонусы получают только резиденты с действующим доступом на момент подведения итогов.`
  )
}

// Ежедневный cron: 1-го числа подводит итоги прошлого месяца (если были баллы и итогов ещё нет).
export async function ratingTick(now = Date.now()): Promise<{ finalized: string | null }> {
  const prev = prevMonthKey(monthKey(now))
  if (await getResult(prev)) return { finalized: null }
  if (!(await ratingStore.listMonth(prev)).length) return { finalized: null }
  await finalizeMonth(prev)
  return { finalized: prev }
}

// Участие в эфире: один раз за эфир (id события уникален по дате).
export async function recordEfir(userId: string, dateKey: string, now = Date.now()): Promise<number> {
  const cfg = await loadRatingConfig()
  if (!(cfg.points.efir > 0)) return 0
  const ok = await ratingStore.addEvent({ id: `efir:${dateKey}:${userId}`, month: monthKey(now), userId, kind: 'activity', pts: cfg.points.efir, reason: `участие в эфире ${dateKey.split('-').reverse().join('.')}`, at: now })
  return ok ? cfg.points.efir : 0
}
