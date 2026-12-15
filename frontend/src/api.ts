import * as TG from '@telegram-apps/sdk-react'

// Клиент API мини-приложения. В dev Vite проксирует /api → localhost:3001,
// в проде адрес берётся из VITE_API_URL.
const API_BASE = (import.meta.env.VITE_API_URL as string) || ''

export type ProfileSocial = {
  instagram?: string
  linkedin?: string
  telegram?: string
  web?: string
}

export type ProfileData = {
  userId?: string
  firstName?: string
  lastName?: string
  username?: string
  avatar?: string
  email?: string
  registeredAt?: number
  activatedAt?: number
  city?: string
  birthDate?: string
  about?: string
  maritalStatus?: string
  occupation?: string
  focus?: string
  strategies?: string
  directions?: string
  topics?: string
  offer?: string
  avgResult?: string
  maxResult?: string
  experience?: string
  income3m?: string
  income6m?: string
  income12m?: string
  capital?: string
  winrate?: string
  role?: string
  strengths?: string
  weaknesses?: string
  canHelp?: string
  social?: ProfileSocial
  allowMessages?: boolean
  showProfile?: boolean
  achievements?: string[]
  roleTiers?: Record<string, number>
  unlock?: Unlock
}

// Превью из админки: ?preview_token=… в URL → шлём как отдельную схему auth
// (сервер отличает по префиксу "preview:", это не настоящая Telegram initData).
function getPreviewToken(): string | null {
  try {
    return new URLSearchParams(window.location.search).get('preview_token')
  } catch {
    return null
  }
}

// Сырая строка initData для подписи на сервере. Вне Telegram — 'dev'
// (сервер принимает при ALLOW_DEV_AUTH=1).
function getInitDataRaw(): string {
  const preview = getPreviewToken()
  if (preview) return `preview:${preview}`
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = (window as any)?.Telegram?.WebApp?.initData
    if (raw) return raw
  } catch {
    /* вне Telegram */
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fn = (TG as any).retrieveRawInitData
    if (typeof fn === 'function') {
      const raw = fn()
      if (raw) return raw
    }
  } catch {
    /* вне Telegram */
  }
  return 'dev'
}

function authHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `tma ${getInitDataRaw()}`,
  }
}

export type Unlock = { current: number; total: number; activatedAt?: number | null; bonusMonths?: number; elapsedMonths?: number }

export type Access = { until: number | null; active: boolean }

// Ссылка на поддержку (для «Продлить доступ»): приходит с сервера из env SUPPORT_LINK.
export let supportLink = 'https://t.me/Podderjka_AP' // по умолчанию — поддержка AP; env SUPPORT_LINK на сервере переопределяет

export async function getMyProfile(): Promise<{ profile: ProfileData; unlock: Unlock; isAdmin: boolean; registered: boolean; access: Access }> {
  const r = await fetch(`${API_BASE}/api/profile/me`, { headers: authHeaders() })
  if (!r.ok) throw new Error(`profile load failed: ${r.status}`)
  const data = await r.json()
  if (typeof data.supportLink === 'string' && data.supportLink) supportLink = data.supportLink
  return {
    profile: data.profile as ProfileData,
    unlock: (data.unlock as Unlock) ?? { current: 0, total: 12 },
    isAdmin: Boolean(data.isAdmin),
    registered: Boolean(data.registered),
    access: (data.access as Access) ?? { until: null, active: true },
  }
}

// Проверка почты на шаге онбординга (список допуска + занятость). Бросает код ошибки.
export async function checkEmail(email: string): Promise<void> {
  const r = await fetch(`${API_BASE}/api/profile/check-email`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify({ email }),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok || !data.ok) throw new Error(data.error || `check failed: ${r.status}`)
}

// Регистрация: итог онбординга (имя/фамилия/почта + ответы опроса). Ставит registeredAt
// и возвращает персональную ссылку-заявку в чат клуба.
export async function registerProfile(input: Partial<ProfileData> & { firstName: string; lastName: string; email: string }): Promise<{ profile: ProfileData; chatLink: string | null }> {
  const r = await fetch(`${API_BASE}/api/profile/register`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify(input),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok || !data.ok) throw new Error(data.error || `register failed: ${r.status}`)
  return { profile: data.profile as ProfileData, chatLink: (data.chatLink as string | null) ?? null }
}

export async function saveMyProfile(patch: Partial<ProfileData>): Promise<ProfileData> {
  const r = await fetch(`${API_BASE}/api/profile/me`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(patch),
  })
  if (!r.ok) throw new Error(`profile save failed: ${r.status}`)
  const data = await r.json()
  return data.profile as ProfileData
}

// Список участников сообщества (общая база).
export async function getProfiles(): Promise<ProfileData[]> {
  const r = await fetch(`${API_BASE}/api/profiles`, { headers: authHeaders() })
  if (!r.ok) throw new Error(`profiles load failed: ${r.status}`)
  const data = await r.json()
  return (data.profiles as ProfileData[]) ?? []
}

// ── Нетворкинг: знакомства (свайпы) ──────────────────────────────────────────
export type CoffeeQuota = { limit: number; used: number; remaining: number; resetAt: number | null }
export async function getCoffeeCandidates(): Promise<{ candidates: ProfileData[]; quota: CoffeeQuota }> {
  const r = await fetch(`${API_BASE}/api/coffee/candidates`, { headers: authHeaders() })
  if (!r.ok) throw new Error(`coffee candidates failed: ${r.status}`)
  const d = await r.json()
  return { candidates: (d.candidates as ProfileData[]) ?? [], quota: d.quota as CoffeeQuota }
}
export async function coffeeSwipe(targetId: string, like: boolean): Promise<{ matched: boolean; blocked: boolean; target: ProfileData | null; quota?: CoffeeQuota }> {
  const r = await fetch(`${API_BASE}/api/coffee/swipe`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify({ targetId, like }),
  })
  if (!r.ok) throw new Error(`coffee swipe failed: ${r.status}`)
  const d = await r.json()
  return { matched: Boolean(d.matched), blocked: Boolean(d.blocked), target: (d.target as ProfileData) ?? null, quota: d.quota as CoffeeQuota | undefined }
}
export async function getCoffeeIncoming(): Promise<ProfileData[]> {
  const r = await fetch(`${API_BASE}/api/coffee/incoming`, { headers: authHeaders() })
  if (!r.ok) throw new Error(`coffee incoming failed: ${r.status}`)
  return ((await r.json()).incoming as ProfileData[]) ?? []
}
export async function coffeeConfirm(fromId: string): Promise<{ matched: boolean }> {
  const r = await fetch(`${API_BASE}/api/coffee/confirm`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify({ fromId }),
  })
  if (!r.ok) throw new Error(`coffee confirm failed: ${r.status}`)
  return { matched: Boolean((await r.json()).matched) }
}
export async function getCoffeeMatches(): Promise<ProfileData[]> {
  const r = await fetch(`${API_BASE}/api/coffee/matches`, { headers: authHeaders() })
  if (!r.ok) throw new Error(`coffee matches failed: ${r.status}`)
  return ((await r.json()).matches as ProfileData[]) ?? []
}
// «Избранные»: исходящие лайки, ожидающие мэтча (pinned — закреплён наверху).
export async function getCoffeePending(): Promise<{ pending: (ProfileData & { pinned?: boolean })[]; maxPins: number }> {
  const r = await fetch(`${API_BASE}/api/coffee/pending`, { headers: authHeaders() })
  if (!r.ok) throw new Error(`coffee pending failed: ${r.status}`)
  const d = await r.json()
  return { pending: (d.pending as (ProfileData & { pinned?: boolean })[]) ?? [], maxPins: d.maxPins ?? 3 }
}
// Закрепить/открепить (макс. 3). При превышении — { error:'pin_limit' }.
export async function coffeePin(targetId: string, pinned: boolean): Promise<{ ok: boolean; error?: string; pins?: string[] }> {
  const r = await fetch(`${API_BASE}/api/coffee/pin`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify({ targetId, pinned }),
  })
  return (await r.json().catch(() => ({ ok: false, error: 'network' }))) as { ok: boolean; error?: string; pins?: string[] }
}

export type BuddyResult = { buddy: ProfileData | null; month: string; chosen?: boolean; alreadyChosen?: boolean; empty?: boolean; waiting?: boolean }

// Текущий бадди месяца (если уже выбран).
export async function getBuddy(): Promise<BuddyResult> {
  const r = await fetch(`${API_BASE}/api/buddy`, { headers: authHeaders() })
  if (!r.ok) throw new Error(`buddy load failed: ${r.status}`)
  return (await r.json()) as BuddyResult
}

// Выбрать бадди на месяц (раз в месяц; если уже выбран — вернётся тот же).
export async function findBuddy(): Promise<BuddyResult> {
  const r = await fetch(`${API_BASE}/api/buddy`, { method: 'POST', headers: authHeaders() })
  if (!r.ok) throw new Error(`buddy pick failed: ${r.status}`)
  return (await r.json()) as BuddyResult
}

// Админ: обновить профиль любого участника (поля, прогресс, достижения).
export async function adminUpdateProfile(id: string, patch: Record<string, unknown>): Promise<ProfileData> {
  const r = await fetch(`${API_BASE}/api/admin/profile/${id}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(patch),
  })
  if (!r.ok) throw new Error(`admin update failed: ${r.status}`)
  return (await r.json()).profile as ProfileData
}

// Профиль конкретного участника по id.
export async function getProfileById(id: string): Promise<ProfileData> {
  const r = await fetch(`${API_BASE}/api/profile/${id}`, { headers: authHeaders() })
  if (!r.ok) throw new Error(`profile load failed: ${r.status}`)
  const data = await r.json()
  return data.profile as ProfileData
}

// Регистрация на «Эфир в клубе»: сохраняет имя+tg-ник за пользователем (для
// админ-списка/аналитики) и шлёт DM админам. Ссылку на комнату открывает клиент
// после успешного ответа (см. LINKS.efirRoom).
export async function registerEfir(name: string): Promise<{ dateKey: string }> {
  const r = await fetch(`${API_BASE}/api/efir/register`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify({ name }),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok || !data.ok) throw new Error(data.error || `efir register failed: ${r.status}`)
  return { dateKey: data.dateKey as string }
}

// Фиксируем запуск приложения (для дашборда админки). Вызывается один раз при
// старте. Ошибки глушим — трекинг не должен ломать вход.
export async function recordLaunch(): Promise<void> {
  if (getPreviewToken()) return // превью из админки не должно засорять статистику запусков
  try {
    await fetch(`${API_BASE}/api/launch`, { method: 'POST', headers: authHeaders() })
  } catch {
    /* трекинг не критичен */
  }
}

// Перки Витрины клуба. Единый источник — БД (то, что редактирует админка).
// Правки в админке отображаются здесь сразу после сохранения/публикации.
export type Perk = { stars: number; title: string; icon: string }
export async function getShowcase(): Promise<Perk[]> {
  const r = await fetch(`${API_BASE}/api/showcase`)
  if (!r.ok) throw new Error(`showcase load failed: ${r.status}`)
  return ((await r.json()).perks as Perk[]) ?? []
}
export type PairRow = { a: string; aName: string; b: string; bName: string }
export async function getAdminPairs(): Promise<{ buddies: PairRow[]; matches: PairRow[] }> {
  const r = await fetch(`${API_BASE}/api/admin/pairs`, { headers: authHeaders() })
  if (!r.ok) throw new Error(`pairs failed: ${r.status}`)
  const d = await r.json()
  return { buddies: d.buddies ?? [], matches: d.matches ?? [] }
}
// Сохранить витрину (админ — из мобильной админки, Telegram-авторизация).
export async function saveShowcase(perks: Perk[]): Promise<Perk[]> {
  const r = await fetch(`${API_BASE}/api/admin/showcase`, {
    method: 'PUT', headers: authHeaders(), body: JSON.stringify({ perks }),
  })
  if (!r.ok) throw new Error(`showcase save failed: ${r.status}`)
  return ((await r.json()).perks as Perk[]) ?? []
}

// ── Разборы сделок ──────────────────────────────────────────────────────────
export type ReviewFile = { name: string; mime: string; data: string }
export type ReviewDealPayload = {
  strategy: string; pair: string; exchanges: string; datetime: string; volume: string; result: string; fees: string
  howFound: string; analysis: string; entryExit: string; conclusions: string
  images: Record<string, string>
  files: ReviewFile[]
}

// Сохранить разбор в базе (передан id — перезаписывает свой прошлый). Бросает код ошибки.
export async function saveReview(deals: ReviewDealPayload[], id?: string): Promise<{ id: string; sentAt: number | null }> {
  const r = await fetch(`${API_BASE}/api/reviews`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify({ id, deals }),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok || !data.ok) throw new Error(data.error || `save failed: ${r.status}`)
  return { id: data.id as string, sentAt: (data.sentAt as number | null) ?? null }
}

// Отправить сохранённый разбор в основной чат клуба.
export class SendReviewError extends Error {
  constructor(public code: string, public sentDeals = 0, public totalDeals = 0) { super(code) }
}
export async function sendReview(id: string): Promise<number> {
  const r = await fetch(`${API_BASE}/api/reviews/${encodeURIComponent(id)}/send`, { method: 'POST', headers: authHeaders() })
  const data = await r.json().catch(() => ({}))
  if (!r.ok || !data.ok) throw new SendReviewError(data.error || `send failed: ${r.status}`, data.sentDeals ?? 0, data.totalDeals ?? 0)
  return data.sentAt as number
}

// ── Витрина клуба: рейтинг месяца ───────────────────────────────────────────
export type RatingPrize = { place: 1 | 2 | 3; title: string; clubMonths: number; arbixMonths: number }
export type RatingParts = { help: number; reports: number; activity: number }
export type RatingTop = { rank: number; name: string; avatar: string; total: number; parts: RatingParts; isMe: boolean }
export type Rating = {
  month: string; title: string; daysLeft: number; participants: number
  points: { flood: { thanks: number; reaction: number }; links: { thanks: number; reaction: number }; calls: { thanks: number; reaction: number }; report: number; activity: number; efir?: number }
  limits: { pairPerDay: number; receiverDayCap: number; giversPerMessage: number; activityDayCap: number; activityMinLen: number; reportMinScreens: number; reportMaxDeals: number }
  reactions: string[]
  prizes: RatingPrize[]
  top: RatingTop[]
  me: { rank: number | null; total: number; parts: RatingParts; pct: RatingParts; stats: { thanks: number; reactions: number; deals: number }; eligible: boolean; toNext: number | null } | null
  history: { pts: number; reason: string; kind: string; at: number }[]
  last: { month: string; title: string; winners: { place: number; name: string; avatar: string; score: number; prize: string }[] }[]
}
export async function getRating(): Promise<Rating> {
  const r = await fetch(`${API_BASE}/api/rating`, { headers: authHeaders() })
  const data = await r.json().catch(() => ({}))
  if (!r.ok || !data.ok) throw new Error(data.error || `rating failed: ${r.status}`)
  return data as Rating
}
