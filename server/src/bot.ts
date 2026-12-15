// Telegram-бот клуба: приветствие по /start с кнопками «Вход в клуб» (открывает
// мини-приложение) и «Меморандум». Работает через long-polling (getUpdates) —
// не требует публичного webhook, поэтому запускается и локально, и на проде.
//
// Кнопки web_app требуют HTTPS-URL. Пока MINIAPP_URL не задан (до деплоя) —
// шлём только текст, а кнопки появятся автоматически, когда впишем URL в env.

import { WELCOME_JPEG_BASE64 } from './welcomeAsset.ts'
import { CLUBLINKS_JPEG_BASE64 } from './clubLinksAsset.ts'
import { store } from './store.ts'
import type { Profile } from './store.ts'
import { REVIEW_SLOT_LABELS, REVIEW_SLOTS } from './reviewStore.ts'
import { recordChatMessage, recordReaction } from './rating.ts'
import type { ChatMsg, ReactionUpdate } from './rating.ts'
import type { Review, ReviewDeal } from './reviewStore.ts'

const BOT_TOKEN = process.env.BOT_TOKEN ?? ''
const IS_VERCEL = Boolean(process.env.VERCEL) // на Vercel — webhook вместо polling
// Админы (те же id, что и в index.ts) — получают DM о каждой регистрации на эфир.
const ADMIN_IDS = (process.env.ADMIN_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
// Баннеры — из зашитого base64 (не читаем с ФС, работает на serverless).
const WELCOME_BUF = Buffer.from(WELCOME_JPEG_BASE64, 'base64')
const CLUBLINKS_BUF = Buffer.from(CLUBLINKS_JPEG_BASE64, 'base64')
// Публичный HTTPS-адрес мини-приложения (Vercel и т.п.). Задаётся при деплое.
const MINIAPP_URL = (process.env.MINIAPP_URL ?? '').trim()
// Второе (отложенное) сообщение: ссылка на новостной канал клуба и на поддержку.
const CLUB_CHANNEL_LINK = (process.env.CLUB_CHANNEL_LINK ?? '').trim()
const SUPPORT_LINK = (process.env.SUPPORT_LINK ?? '').trim()
// Через сколько после welcome слать второе сообщение (по умолчанию 3 минуты).
const FOLLOWUP_DELAY_MS = Number(process.env.FOLLOWUP_DELAY_MS) || 3 * 60 * 1000

// Канал клуба: id (@username или -100...) для публикации закреплённого приветствия.
const CHANNEL_ID = (process.env.CHANNEL_ID ?? '').trim()
// Ссылка входа для КАНАЛА. web_app-кнопки в каналах запрещены → нужна url-кнопка
// на прямую ссылку Mini App (t.me/<bot>/<app>, настраивается в BotFather) или https.
const MINIAPP_LINK = (process.env.MINIAPP_LINK ?? '').trim()

// Основной ЧАТ клуба «APClub | Чат» (супергруппа с топиками; CHANNEL_ID выше — это КАНАЛ «APClub | Канал»).
// Сюда уходят разборы сделок и по ссылке-заявке сюда же вступают после онбординга.
const CLUB_CHAT_ID = (process.env.CLUB_CHAT_ID ?? '-1002437297030').trim()
// Для локальных тестов можно подменить адрес Bot API (фейковый Telegram-сервер).
const TG_API_BASE = (process.env.TELEGRAM_API_BASE ?? 'https://api.telegram.org').replace(/\/$/, '')
const TG = (method: string) => `${TG_API_BASE}/bot${BOT_TOKEN}/${method}`
const isHttps = (u: string) => /^https:\/\//i.test(u)

const WELCOME = [
  '<b>Добро пожаловать в APClub!</b> 🎉',
  '',
  'APClub — это сообщество криптоэнтузиастов, которые объединились, чтобы помогать друг другу развивать навыки заработка на арбитраже криптовалют.',
  '',
  '<b>Твои первые шаги:</b>',
  '<blockquote expandable>1️⃣ Зайди в приложение и заполни свой аккаунт — это важно!',
  '2️⃣ Изучи онбординг по клубу.',
  '3️⃣ Представься в чате — коротко о себе: откуда ты, какой опыт, чего хочешь достичь.</blockquote>',
  '',
  '<b>Что тебя ждёт:</b>',
  '<blockquote expandable>— Совместная практика по сделкам',
  '— Онлайн-коворкинг',
  '— Поддержка команды и обмен опытом',
  '— Инструменты, таблицы, аналитика</blockquote>',
  '',
  'Если есть вопросы — пиши в чат, здесь помогают.',
  '',
  'Большого профита тебе! 🚀',
].join('\n')

// Инлайн-клавиатура под приветствием. web_app-кнопка входа только при HTTPS.
function welcomeKeyboard(): unknown | undefined {
  if (!isHttps(MINIAPP_URL)) return undefined
  return { inline_keyboard: [[{ text: '🔓 Вход в клуб', web_app: { url: MINIAPP_URL } }]] }
}

// Ассеты-баннеры: буфер картинки + кеш file_id (заливаем один раз, дальше по id).
const WELCOME_ASSET = { buf: WELCOME_BUF, name: 'welcome.jpg', fileId: null as string | null }
const CLUBLINKS_ASSET = { buf: CLUBLINKS_BUF, name: 'apclub.jpg', fileId: null as string | null }

// Отправка баннера с подписью в любой чат/канал. Возвращает message_id (для закрепа).
// reply_markup — опц. инлайн-клавиатура. asset — какой баннер слать (по умолчанию
// приветственный). При недоступной картинке — фолбэк на текст.
async function sendBanner(
  chatId: number | string,
  caption: string,
  reply_markup?: unknown,
  asset: { buf: Buffer; name: string; fileId: string | null } = WELCOME_ASSET,
): Promise<{ ok: boolean; messageId?: number; error?: string }> {
  try {
    // 1) Повторная отправка — по file_id (дёшево).
    if (asset.fileId) {
      const r = await fetch(TG('sendPhoto'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, photo: asset.fileId, caption, parse_mode: 'HTML', reply_markup }),
      })
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; description?: string; result?: { message_id?: number } }
      if (d.ok) return { ok: true, messageId: d.result?.message_id }
      asset.fileId = null // id протух / нет прав — пробуем заливкой ниже
      if (d.description && /chat not found|not enough rights|forbidden|administrator/i.test(d.description)) {
        return { ok: false, error: d.description }
      }
    }
    // 2) Первая отправка — заливаем байты, запоминаем file_id.
    const buf = asset.buf
    if (buf.length) {
      const form = new FormData()
      form.append('chat_id', String(chatId))
      form.append('caption', caption)
      form.append('parse_mode', 'HTML')
      if (reply_markup) form.append('reply_markup', JSON.stringify(reply_markup))
      form.append('photo', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), asset.name)
      const r = await fetch(TG('sendPhoto'), { method: 'POST', body: form })
      const d = (await r.json().catch(() => ({}))) as
        { ok?: boolean; description?: string; result?: { message_id?: number; photo?: { file_id: string }[] } }
      if (d.ok) {
        const photos = d.result?.photo ?? []
        if (photos.length) asset.fileId = photos[photos.length - 1].file_id
        return { ok: true, messageId: d.result?.message_id }
      }
      if (d.description) return { ok: false, error: d.description }
    }
    // 3) Фолбэк — текстом.
    const r = await fetch(TG('sendMessage'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: caption, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup }),
    })
    const d = (await r.json().catch(() => ({}))) as { ok?: boolean; description?: string; result?: { message_id?: number } }
    return d.ok ? { ok: true, messageId: d.result?.message_id } : { ok: false, error: d.description }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

// Приветствие в личку по /start.
async function sendWelcome(chatId: number): Promise<void> {
  const reply_markup = welcomeKeyboard()
  const caption = reply_markup
    ? WELCOME
    : WELCOME + '\n\n<i>🔗 Кнопка входа появится после публикации приложения.</i>'
  const res = await sendBanner(chatId, caption, reply_markup)
  if (!res.ok) console.error('[bot] sendWelcome error:', res.error)
}

// ── Второе (отложенное) сообщение: новостной канал + поддержка ────────────────
const FOLLOWUP_TEXT =
  'Для твоего удобства подписывайся на новостной канал, где мы публикуем ключевые события клуба. Если возникнут вопросы, пиши в поддержку.'

// Кнопки: «Канал клуба» + «Написать в поддержку» (только те, чья ссылка задана).
function followupKeyboard(): unknown | undefined {
  const rows: { text: string; url: string }[][] = []
  if (CLUB_CHANNEL_LINK) rows.push([{ text: '📣 Канал клуба', url: CLUB_CHANNEL_LINK }])
  if (SUPPORT_LINK) rows.push([{ text: '💬 Написать в поддержку', url: SUPPORT_LINK }])
  return rows.length ? { inline_keyboard: rows } : undefined
}

async function sendClubLinks(chatId: number | string): Promise<boolean> {
  const res = await sendBanner(chatId, FOLLOWUP_TEXT, followupKeyboard(), CLUBLINKS_ASSET)
  if (!res.ok) console.error('[bot] sendClubLinks error:', res.error)
  return res.ok
}

// Планируем второе сообщение через ~3 мин — ОДИН раз на пользователя (на его же
// строке, без общей записи). Если уже отправлено или запланировано — пропускаем.
async function scheduleFollowup(chatId: number): Promise<void> {
  try {
    const p = await store.get(String(chatId))
    if (p?.followupSent || typeof p?.followupDueAt === 'number') return
    await store.upsert(String(chatId), { followupDueAt: Date.now() + FOLLOWUP_DELAY_MS })
  } catch (e) { console.error('[bot] scheduleFollowup:', (e as Error).message) }
}

// Рассылка «дозревших» отложенных сообщений. serverless не держит setTimeout,
// поэтому дёргаем это из вебхука (на каждый апдейт), из cron и из локального
// планировщика. Помечаем followupSent, чтобы не слать повторно.
let flushing = false
export async function flushFollowups(): Promise<void> {
  if (flushing) return
  flushing = true
  try {
    const due = await store.dueFollowups(Date.now())
    for (const id of due) {
      const p = await store.get(id)
      if (!p || p.followupSent || typeof p.followupDueAt !== 'number') continue
      await sendClubLinks(id)
      await store.upsert(id, { followupSent: true, followupDueAt: null })
    }
  } catch (e) {
    console.error('[bot] flushFollowups error:', (e as Error).message)
  } finally {
    flushing = false
  }
}

// ── Нетворкинг: уведомление о запросе на знакомство + подтверждение ──────────
function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
const displayName = (p?: Profile | null) =>
  `${p?.firstName ?? ''} ${p?.lastName ?? ''}`.trim() || 'Резидент клуба'

async function tgSend(method: string, payload: Record<string, unknown>): Promise<void> {
  if (!BOT_TOKEN) return
  try {
    await fetch(TG(method), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    })
  } catch (e) { console.error(`[bot] ${method} error:`, (e as Error).message) }
}

// DM получателю: «[Имя] предложил познакомиться» + кнопка «Подтвердить».
export async function sendNetworkingRequest(toId: string, fromName: string, fromId: string): Promise<void> {
  const text =
    `👋 <b>${escapeHtml(fromName)}</b> предложил вам познакомиться.\n\n` +
    'Если вам интересно — откройте приложение, ответьте взаимностью и нажмите кнопку «Подтвердить» под сообщением.'
  const rows: Record<string, unknown>[][] = [[{ text: '✅ Подтвердить', callback_data: `nwok:${fromId}` }]]
  if (isHttps(MINIAPP_URL)) rows.push([{ text: '📲 Открыть приложение', web_app: { url: MINIAPP_URL } }])
  await tgSend('sendMessage', { chat_id: toId, text, parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } })
}

// ── Регистрация на «Эфир в клубе» ─────────────────────────────────────────────
// DM всем админам (ADMIN_IDS) сразу при регистрации — чтобы видеть список
// пришедших в реальном времени (полный список — в веб-админке).
export async function sendEfirRegistrationAlert(name: string, username: string | undefined, dateKey: string, time: string): Promise<void> {
  if (!ADMIN_IDS.length) return
  const who = username ? `@${escapeHtml(username)}` : 'без ника'
  const [y, m, d] = dateKey.split('-')
  const text =
    `📋 <b>Регистрация на Эфир в клубе</b>\n${escapeHtml(name)} (${who})\n${d}.${m}.${y}, ${time} МСК`
  await Promise.all(ADMIN_IDS.map((id) => tgSend('sendMessage', { chat_id: id, text, parse_mode: 'HTML' })))
}

// ── Заявка на личную встречу в клуб (форма с лендинга) ───────────────────────
// Шлёт заполненную анкету в чат заявок (APPLICATIONS_CHAT_ID). Если он не задан —
// fallback в ЛС всем админам (ADMIN_IDS). Возвращает false, если получатель не
// настроен вовсе. Вызывается публичным эндпоинтом лендинга.
export interface ClubApplication {
  name: string
  age: string
  country: string
  experience: string
  results: string
  motivation: string
  strengths: string
  role: string
  report: string
}
// Общий отправитель в чат заявок «APCrypto Leads»: используем бот, который УЖЕ
// состоит в этой группе (APPLICATIONS_BOT_TOKEN, тот же что у лендинга FastMoney).
// Если не задан — fallback на бот мини-аппа (BOT_TOKEN) / ЛС админам.
async function sendLeadMessage(text: string): Promise<boolean> {
  const token = process.env.APPLICATIONS_BOT_TOKEN?.trim() || BOT_TOKEN
  const chatId = process.env.APPLICATIONS_CHAT_ID?.trim()
  const targets = chatId ? [chatId] : ADMIN_IDS
  if (!token || !targets.length) {
    console.warn('[apply] нет токена или получателя: задайте APPLICATIONS_BOT_TOKEN/APPLICATIONS_CHAT_ID')
    return false
  }
  const results = await Promise.all(
    targets.map(async (id) => {
      try {
        const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: id, text, parse_mode: 'HTML', disable_web_page_preview: true }),
        })
        const j = (await r.json()) as { ok?: boolean; description?: string }
        if (!j.ok) console.error(`[apply] Telegram отклонил (chat ${id}):`, j.description)
        return Boolean(j.ok)
      } catch (err) {
        console.error('[apply] sendMessage error:', (err as Error).message)
        return false
      }
    }),
  )
  return results.some(Boolean)
}

export async function sendClubApplication(a: ClubApplication): Promise<boolean> {
  const e = escapeHtml
  return sendLeadMessage(
    `🎯 <b>Заявка на резидентство в APClub</b>\n\n` +
    `<b>Имя:</b> ${e(a.name)}\n` +
    `<b>Возраст:</b> ${e(a.age)}\n` +
    `<b>Страна:</b> ${e(a.country)}\n\n` +
    `<b>Опыт в направлении:</b>\n${e(a.experience)}\n\n` +
    `<b>Результаты за 3 месяца:</b>\n${e(a.results)}\n\n` +
    `<b>Почему хочет в клуб:</b>\n${e(a.motivation)}\n\n` +
    `<b>Сильные стороны:</b>\n${e(a.strengths)}\n\n` +
    `<b>Желаемая роль в клубе:</b>\n${e(a.role)}\n\n` +
    `<b>Ссылка на отчёт:</b> ${e(a.report)}`,
  )
}

// ── Лид из квиза «Закулисье арбитража» ───────────────────────────────────────
// Приходит с квиз-приложения после прохождения диагностики: контакты плюс
// полный список ответов и рассчитанные зоны роста.
export interface QuizLead {
  name: string
  telegram: string
  phone: string
  email: string
  profile: string
  source: string
  answers: { q: string; a: string }[]
  scores: { label: string; value: number }[]
  kind?: string
}
export async function sendQuizLead(a: QuizLead): Promise<boolean> {
  const e = escapeHtml
  const contacts = [
    a.telegram ? `<b>Telegram:</b> ${e(a.telegram)}` : '',
    a.phone ? `<b>Телефон:</b> ${e(a.phone)}` : '',
    a.email ? `<b>Email:</b> ${e(a.email)}` : '',
  ].filter(Boolean).join('\n')

  // Вопрос жирным, ответ курсивом в цитате — так заявку читать проще,
  // чем сплошной список из пар «строка → строка».
  const answers = a.answers.length
    ? '\n\n<b>━━ Ответы ━━</b>\n\n' +
      a.answers.map((x) => `<b>${e(x.q)}</b>\n<blockquote><i>${e(x.a)}</i></blockquote>`).join('\n')
    : ''

  const scores = a.scores.length
    ? '\n<b>━━ Зоны роста ━━</b>\n<blockquote>' +
      a.scores.map((s) => `<i>${e(s.label)}</i> — <b>${s.value}%</b>`).join('\n') +
      '</blockquote>'
    : ''

  return sendLeadMessage(
    (a.kind === 'zoom-reg' ? `📝 <b>Zoom · регистрация</b>\n\n`
      : a.kind === 'zoom-full' ? `🎯 <b>Zoom · регистрация + профайл</b>\n\n`
      : a.kind === 'zak-pay' ? `💳 <b>Закулисье · переход к оплате</b>\n<b>Ответственный:</b> Денис (не Римма)\n\n`
      : `🤝 <b>Знакомство ЛК</b>\n\n`) +
    `<b>Имя:</b> ${e(a.name)}\n` +
    contacts +
    (a.profile ? `\n<b>Профиль:</b> <i>${e(a.profile)}</i>` : '') +
    answers +
    scores +
    (a.kind === 'zak-pay'
      ? `\n\n<b>━━ Как разобрать (Денис) ━━</b>\n<blockquote>1. Проверь оплату в lava.top → «Продажи» (по email и сумме из строки «Тариф»: 197 USD, с промокодом AP27 — 149 USD).\n` +
        `2. Оплатил — выдай доступ к Закулисью на 30 дней (кабинет + сканер) и отметь оплату в CRM у этого человека.\n` +
        `3. Нет оплаты через 2–3 часа — напиши ему сам: «Видим, что вы начали оформление Закулисья — получилось оплатить? Если удобнее другим способом — подскажем».</blockquote>`
      : '') +
    (a.source ? `\n\n<i>Источник: ${e(a.source)}</i>` : ''),
  )
}

// ── Анкета Fast Money (форма-квалификация с лендинга) ─────────────────────────
export interface FastMoneyApplication {
  name: string
  age: string
  place: string
  occupation: string
  readiness: string
  goals6m: string
  finGoal: string
  deposit: string
  expectations: string
  telegram: string
  wantBuddy: boolean
  buddy: string
}
export async function sendFastMoneyApplication(a: FastMoneyApplication): Promise<boolean> {
  const e = escapeHtml
  const buddyLine = a.wantBuddy ? `Да${a.buddy ? ` · ${e(a.buddy)}` : ''}` : 'Нет'
  return sendLeadMessage(
    `📝 <b>Анкета Fast Money</b>\n\n` +
    `<b>Имя:</b> ${e(a.name)}\n` +
    `<b>Возраст:</b> ${e(a.age)}\n` +
    `<b>Живёт:</b> ${e(a.place)}\n` +
    `<b>Деятельность:</b> ${e(a.occupation)}\n\n` +
    `<b>Готовность:</b> ${e(a.readiness)}\n\n` +
    `<b>Цели на 6 мес:</b>\n${e(a.goals6m)}\n\n` +
    `<b>Фин. цель (арбитраж):</b>\n${e(a.finGoal)}\n\n` +
    `<b>Точка А (стартовый депозит):</b> ${e(a.deposit)}\n\n` +
    `<b>Ожидания от обучения:</b>\n${e(a.expectations)}\n\n` +
    `<b>Telegram:</b> ${e(a.telegram)}\n` +
    `<b>Доп. материалы / бадди:</b> ${buddyLine}`,
  )
}

// Подтверждение знакомства (из бота-кнопки ИЛИ из приложения): meId отвечает
// взаимностью на запрос fromId. Это НЕ новый исходящий запрос — недельный лимит
// не тратится (без coffeeLikeAt). При взаимности — мэтч + уведомление обоим.
export async function confirmNetworking(meId: string, fromId: string): Promise<{ ok: boolean; matched: boolean }> {
  if (!meId || !fromId || meId === fromId) return { ok: false, matched: false }
  const me = (await store.get(meId)) ?? ({ userId: meId } as Profile)
  const from = await store.get(fromId)
  if (!from) return { ok: false, matched: false }
  const likes = new Set(me.coffeeLikes ?? [])
  likes.add(fromId)
  await store.upsert(meId, { coffeeLikes: [...likes] })
  const matched = (from.coffeeLikes ?? []).includes(meId)
  if (matched) {
    await tgSend('sendMessage', { chat_id: fromId, parse_mode: 'HTML', text: `🎉 <b>Это мэтч!</b> ${escapeHtml(displayName(me))} ответил(а) взаимностью. Откройте приложение → «Мэтчи», чтобы списаться.` })
    await tgSend('sendMessage', { chat_id: meId, parse_mode: 'HTML', text: `🎉 <b>Это мэтч!</b> с ${escapeHtml(displayName(from))}. Откройте приложение → «Мэтчи».` })
  }
  return { ok: true, matched }
}

async function answerCallback(id: string, text: string): Promise<void> {
  await tgSend('answerCallbackQuery', { callback_query_id: id, text })
}

type CallbackQuery = { id: string; from?: { id: number }; data?: string }
async function handleCallback(cq: CallbackQuery): Promise<void> {
  const data = cq.data ?? ''
  const meId = String(cq.from?.id ?? '')
  if (data.startsWith('nwok:') && meId) {
    const res = await confirmNetworking(meId, data.slice(5))
    await answerCallback(cq.id, res.matched ? '🎉 Взаимно! Это мэтч' : '✓ Подтверждено')
  } else {
    await answerCallback(cq.id, '')
  }
}

type ChatJoinRequest = {
  chat: { id: number }
  from: { id: number }
}

type Update = {
  update_id: number
  message?: ChatMsg
  callback_query?: CallbackQuery
  chat_join_request?: ChatJoinRequest
  message_reaction?: ReactionUpdate
}

// Заявка на вход в чат клуба: одобряем ТОЛЬКО тех, кто прошёл онбординг в мини-аппе
// (есть registeredAt). Раньше одобряли всех — через это в чат попадал спам.
async function handleJoinRequest(req: ChatJoinRequest): Promise<void> {
  try {
    const p = await store.get(String(req.from.id))
    if (!p?.registeredAt) {
      console.log(`[bot] join request ignored (not registered): user ${req.from.id} in chat ${req.chat.id}`)
      return
    }
    await fetch(TG('approveChatJoinRequest'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: req.chat.id, user_id: req.from.id }),
    })
    console.log(`[bot] approved join request: user ${req.from.id} in chat ${req.chat.id}`)
  } catch (e) {
    console.error('[bot] approveChatJoinRequest error:', (e as Error).message)
  }
}

// Персональная ссылка-заявка в чат клуба для только что зарегистрированного.
// Ссылка с заявкой (creates_join_request) → бот одобряет её автоматически (см. выше).
export async function createClubInviteLink(userId: string, name: string): Promise<string | null> {
  if (!BOT_TOKEN || !CLUB_CHAT_ID) return null
  try {
    const r = await fetch(TG('createChatInviteLink'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: CLUB_CHAT_ID, name: `${name} ${userId}`.slice(0, 32), creates_join_request: true }),
    })
    const d = (await r.json()) as { ok?: boolean; result?: { invite_link?: string } }
    return d.ok && d.result?.invite_link ? d.result.invite_link : null
  } catch (e) {
    console.error('[bot] createChatInviteLink error:', (e as Error).message)
    return null
  }
}

// Обработка одного апдейта (общая для polling и webhook).
// trusted=false — апдейт пришёл на webhook без проверенного секрета (мог быть подделан): рейтинг по нему не считаем.
export async function handleUpdate(u: Update, trusted = true): Promise<void> {
  // Любой апдейт — повод разослать «дозревшие» отложенные вторые сообщения
  // (на serverless нет фонового таймера; вебхук — самый частый триггер).
  await flushFollowups()
  if (u.chat_join_request) { await handleJoinRequest(u.chat_join_request); return }
  // Реакции в чате клуба → баллы пользы автору сообщения (бот должен быть админом чата).
  if (u.message_reaction) {
    if (trusted && String(u.message_reaction.chat?.id) === CLUB_CHAT_ID) {
      try { await recordReaction(u.message_reaction) } catch (e) { console.error('[rating] reaction error:', (e as Error).message) }
    }
    return
  }
  if (u.callback_query) { await handleCallback(u.callback_query); return }
  const chatId = u.message?.chat?.id
  if (!chatId) return
  // Группы/чаты: приветствие там не шлём. Сообщения основного чата клуба идут в рейтинг активности.
  if (u.message?.chat?.type && u.message.chat.type !== 'private') {
    if (trusted && String(chatId) === CLUB_CHAT_ID) {
      try { await recordChatMessage(u.message) } catch (e) { console.error('[rating] chat message error:', (e as Error).message) }
    }
    return
  }
  // На /start и на любое сообщение показываем приветствие с входом.
  await sendWelcome(chatId)
  // И один раз ставим отложенное второе сообщение (канал + поддержка).
  await scheduleFollowup(chatId)
}

// Установить/снять webhook (для serverless-режима). url — полный адрес эндпоинта.
export async function setWebhook(url: string): Promise<{ ok: boolean; error?: string }> {
  if (!BOT_TOKEN) return { ok: false, error: 'no_token' }
  try {
    const r = await fetch(TG('setWebhook'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, allowed_updates: ['message', 'callback_query', 'chat_join_request', 'message_reaction'], drop_pending_updates: true, ...(process.env.TELEGRAM_WEBHOOK_SECRET ? { secret_token: process.env.TELEGRAM_WEBHOOK_SECRET.trim() } : {}) }),
    })
    const d = (await r.json().catch(() => ({}))) as { ok?: boolean; description?: string }
    return { ok: Boolean(d.ok), error: d.ok ? undefined : d.description }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

let running = false

// Цикл long-polling. Держит offset, чтобы не обрабатывать апдейты повторно.
async function pollLoop(): Promise<void> {
  let offset = 0
  while (running) {
    try {
      const r = await fetch(TG('getUpdates') + `?timeout=30&offset=${offset}&allowed_updates=["message","callback_query","chat_join_request","message_reaction"]`)
      const data = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: Update[]; description?: string }
      if (!data.ok) {
        // 409 Conflict — если параллельно запущен другой поллер/вебхук. Ждём и пробуем снова.
        if (data.description) console.warn('[bot] getUpdates:', data.description)
        await sleep(3000)
        continue
      }
      for (const u of data.result ?? []) {
        offset = u.update_id + 1
        await handleUpdate(u)
      }
    } catch (e) {
      console.error('[bot] poll error:', (e as Error).message)
      await sleep(3000)
    }
  }
}

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms))

// ── Приветствие в КАНАЛ (закреплённый пост с кнопкой входа) ───────────────────
// url-кнопка (web_app в каналах нельзя). Показываем только если задана ссылка.
function channelKeyboard(): unknown | undefined {
  if (!MINIAPP_LINK) return undefined
  return { inline_keyboard: [[{ text: '🔓 Войти', url: MINIAPP_LINK }]] }
}

// Достаёт @username пользователя через getChat. Работает, если бот уже
// переписывался с пользователем (тот нажимал /start). Нужен для НАДЁЖНОЙ ссылки
// на директ в админке: tg://user?id=… часто открывает «Избранное», а
// https://t.me/<username> ведёт прямо в чат.
export async function fetchUsername(userId: string): Promise<string | null> {
  if (!BOT_TOKEN) return null
  try {
    const r = await fetch(TG('getChat') + `?chat_id=${encodeURIComponent(userId)}`)
    const d = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: { username?: string } }
    if (d.ok && d.result?.username) return String(d.result.username)
  } catch { /* сеть/недоступен */ }
  return null
}

// id самого бота (для проверки его прав в канале) — кешируем через getMe.
let botIdCache: number | null = null
async function getBotId(): Promise<number | null> {
  if (botIdCache) return botIdCache
  try {
    const r = await fetch(TG('getMe'))
    const d = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: { id: number } }
    if (d.ok && d.result) botIdCache = d.result.id
  } catch { /* игнор */ }
  return botIdCache
}

export type ChannelStatus = {
  configured: boolean // задан ли CHANNEL_ID
  hasLink: boolean // задана ли ссылка входа (MINIAPP_LINK)
  link?: string // сама ссылка (не секрет — подставляется по умолчанию в кнопку анонса)
  channelId: string
  isAdmin: boolean
  canPost: boolean
  canPin: boolean
  title?: string
  error?: string
}

// Проверка: бот — админ канала с правами постить и закреплять.
export async function channelStatus(): Promise<ChannelStatus> {
  const base: ChannelStatus = {
    configured: Boolean(CHANNEL_ID), hasLink: Boolean(MINIAPP_LINK), link: MINIAPP_LINK || undefined, channelId: CHANNEL_ID,
    isAdmin: false, canPost: false, canPin: false,
  }
  if (!BOT_TOKEN || !CHANNEL_ID) return base
  const botId = await getBotId()
  if (!botId) return { ...base, error: 'no_bot_id' }
  try {
    // Заодно получим название канала.
    const chatR = await fetch(TG('getChat') + `?chat_id=${encodeURIComponent(CHANNEL_ID)}`)
    const chatD = (await chatR.json().catch(() => ({}))) as { ok?: boolean; description?: string; result?: { title?: string } }
    if (!chatD.ok) return { ...base, error: chatD.description ?? 'chat_not_found' }
    const memR = await fetch(TG('getChatMember') + `?chat_id=${encodeURIComponent(CHANNEL_ID)}&user_id=${botId}`)
    const memD = (await memR.json().catch(() => ({}))) as
      { ok?: boolean; description?: string; result?: { status?: string; can_post_messages?: boolean; can_pin_messages?: boolean } }
    if (!memD.ok) return { ...base, title: chatD.result?.title, error: memD.description ?? 'member_check_failed' }
    const st = memD.result
    const isCreator = st?.status === 'creator'
    const isAdmin = st?.status === 'administrator' || isCreator
    // Строгая проверка: Telegram ОПУСКАЕТ право, если оно не выдано (undefined),
    // поэтому сверяем именно с true. Создатель канала имеет все права по умолчанию.
    return {
      ...base,
      title: chatD.result?.title,
      isAdmin,
      canPost: isCreator || st?.can_post_messages === true,
      canPin: isCreator || st?.can_pin_messages === true,
    }
  } catch (e) {
    return { ...base, error: (e as Error).message }
  }
}

// Опубликовать приветствие в канал (баннер + текст + url-кнопка) и закрепить.
export async function publishChannelEntry(): Promise<{ ok: boolean; posted: boolean; pinned: boolean; error?: string }> {
  if (!BOT_TOKEN) return { ok: false, posted: false, pinned: false, error: 'no_token' }
  if (!CHANNEL_ID) return { ok: false, posted: false, pinned: false, error: 'no_channel' }
  const kb = channelKeyboard()
  const caption = kb ? WELCOME : WELCOME + '\n\n<i>🔗 Кнопка входа появится после настройки ссылки Mini App.</i>'
  const sent = await sendBanner(CHANNEL_ID, caption, kb)
  if (!sent.ok || !sent.messageId) return { ok: false, posted: false, pinned: false, error: sent.error ?? 'send_failed' }
  // Закрепляем пост (без звукового уведомления всем).
  try {
    const r = await fetch(TG('pinChatMessage'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: CHANNEL_ID, message_id: sent.messageId, disable_notification: true }),
    })
    const d = (await r.json().catch(() => ({}))) as { ok?: boolean; description?: string }
    return { ok: true, posted: true, pinned: Boolean(d.ok), error: d.ok ? undefined : d.description }
  } catch (e) {
    return { ok: true, posted: true, pinned: false, error: (e as Error).message }
  }
}

// Telegram принимает у inline-кнопок только http(s):// или tg:// (иначе 400).
function isValidButtonUrl(url: string): boolean {
  return /^(https?:\/\/|tg:\/\/)\S+$/i.test(url.trim())
}

// Кастомная кнопка (текст+ссылка), если обе заданы и ссылка валидна — иначе undefined.
function customButtonMarkup(buttonText?: string, buttonUrl?: string): unknown | undefined {
  const text = (buttonText ?? '').trim()
  const url = (buttonUrl ?? '').trim()
  if (!text || !isValidButtonUrl(url)) return undefined
  return { inline_keyboard: [[{ text, url }]] }
}

// Отправка текста/фото с опц. клавиатурой в произвольный чат/канал. Картинка —
// одноразовая (не кешируем file_id, в отличие от sendBanner): у каждого анонса своя.
async function sendCaptioned(
  chatId: string | number, caption: string, image?: string, reply_markup?: unknown,
): Promise<{ ok: boolean; error?: string }> {
  if (!BOT_TOKEN) return { ok: false, error: 'no_token' }
  const img = /^data:(image\/[a-zA-Z.+-]+);base64,(.+)$/.exec(image ?? '')
  try {
    if (img) {
      const buf = Buffer.from(img[2], 'base64')
      const ext = img[1].split('/')[1]?.split('+')[0] || 'jpg'
      const form = new FormData()
      form.append('chat_id', String(chatId))
      if (caption) { form.append('caption', caption); form.append('parse_mode', 'HTML') }
      if (reply_markup) form.append('reply_markup', JSON.stringify(reply_markup))
      form.append('photo', new Blob([new Uint8Array(buf)], { type: img[1] }), `banner.${ext}`)
      const r = await fetch(TG('sendPhoto'), { method: 'POST', body: form })
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; description?: string }
      return d.ok ? { ok: true } : { ok: false, error: d.description }
    }
    const r = await fetch(TG('sendMessage'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: caption, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup }),
    })
    const d = (await r.json().catch(() => ({}))) as { ok?: boolean; description?: string }
    return d.ok ? { ok: true } : { ok: false, error: d.description }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

// Опубликовать ПРОИЗВОЛЬНЫЙ анонс в канал (текст + опц. картинка). Кнопка —
// свой текст+ссылка, если заданы и ссылка валидна; иначе дефолт «Войти» →
// мини-приложение (та же, что у закреплённого приветствия). Не закрепляет —
// обычный пост в ленту канала.
export async function publishChannelCustom(
  caption: string, image?: string, buttonText?: string, buttonUrl?: string,
): Promise<{ ok: boolean; posted: boolean; error?: string }> {
  if (!CHANNEL_ID) return { ok: false, posted: false, error: 'no_channel' }
  const reply_markup = customButtonMarkup(buttonText, buttonUrl) ?? channelKeyboard()
  const r = await sendCaptioned(CHANNEL_ID, caption, image, reply_markup)
  return { ok: r.ok, posted: r.ok, error: r.error }
}

// Тестовое сообщение себе (проверка из админки) с опц. кастомной кнопкой —
// чтобы можно было проверить анонс «В канал» (текст+кнопка) до публикации.
export async function sendTestWithButton(
  chatId: string, text: string, image?: string, buttonText?: string, buttonUrl?: string,
): Promise<{ ok: boolean; error?: string }> {
  const reply_markup = customButtonMarkup(buttonText, buttonUrl)
  return sendCaptioned(chatId, text, image, reply_markup)
}

// Запуск бота (вызывается из index.ts). Без BOT_TOKEN — no-op.
export function startBot(): void {
  if (!BOT_TOKEN) {
    console.warn('⚠️  BOT_TOKEN не задан — бот не запущен.')
    return
  }
  if (running) return
  const mode = welcomeKeyboard() ? `фото + кнопка входа (${MINIAPP_URL})` : 'фото без кнопки входа (MINIAPP_URL не задан)'
  // На Vercel (serverless) polling невозможен — там работает webhook.
  if (IS_VERCEL) {
    console.log(`🤖 Бот: webhook-режим (Vercel). Приветствие — ${mode}`)
    return
  }
  running = true
  console.log(`🤖 Бот запущен (long-polling), приветствие — ${mode}`)
  pollLoop()
}


// ── Разбор сделки → основной чат клуба ───────────────────────────────────────
const TG_TEXT_MAX = 3900 // лимит сообщения 4096; оставляем запас под HTML-теги

function dealText(d: ReviewDeal, idx: number, total: number): string {
  const e = escapeHtml
  const line = '━━━━━━━━━━━━━━━'
  const data = [
    d.strategy && `Стратегия: ${e(d.strategy)}`, d.pair && `Пара: ${e(d.pair)}`, d.exchanges && `Биржи: ${e(d.exchanges)}`,
    d.volume && `Объём: ${e(d.volume)}`, d.result && `Результат: ${e(d.result)}`, d.fees && `Комиссии: ${e(d.fees)}`,
  ].filter(Boolean).join('\n')
  const shots = REVIEW_SLOTS.filter((k) => d.images[k]).length
  return (
    (total > 1 ? `<b>Сделка ${idx + 1} из ${total}</b>\n` : '') +
    `<b>${e(d.pair)}</b> · ${e(d.datetime || 'дата не указана')}\n${line}\n` +
    `<b>① Данные</b>\n${data || '—'}\n${line}\n` +
    `<b>② Как нашёл</b>\n${e(d.howFound) || '—'}\n${line}\n` +
    `<b>③ Анализ</b>\n${e(d.analysis) || '—'}\n${line}\n` +
    `<b>④ Вход / Выход</b>\n${e(d.entryExit) || '—'}\n${line}\n` +
    `<b>⑤ Скриншоты:</b> ${shots || 'нет'}${d.files.length ? ` · файлов: ${d.files.length}` : ''}\n${line}\n` +
    `<b>⑥ Выводы</b>\n${e(d.conclusions) || '—'}`
  )
}

// Разбивка длинного текста на сообщения по границам строк.
function chunkText(text: string): string[] {
  const out: string[] = []
  let cur = ''
  for (const line of text.split('\n')) {
    if ((cur + '\n' + line).length > TG_TEXT_MAX && cur) { out.push(cur); cur = line } else cur = cur ? cur + '\n' + line : line
  }
  if (cur) out.push(cur)
  return out
}

function dataUrlToBlob(url: string, fallbackMime: string): Blob {
  const m = /^data:([^;]+);base64,(.*)$/.exec(url)
  return new Blob([Buffer.from(m?.[2] ?? '', 'base64')], { type: m?.[1] || fallbackMime })
}

type TgResult = { ok?: boolean; description?: string; parameters?: { retry_after?: number } }

// Один вызов Bot API с повтором при лимите Telegram (429: в группе ≈20 сообщений в минуту).
async function tgRetry(call: () => Promise<Response>): Promise<TgResult> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const j = (await (await call()).json()) as TgResult
    const wait = j.parameters?.retry_after
    if (!j.ok && wait && attempt < 2) { await new Promise((r) => setTimeout(r, Math.min(wait, 20) * 1000)); continue }
    return j
  }
  return { ok: false, description: 'rate_limited' }
}
const tgJson = (method: string, payload: Record<string, unknown>) =>
  tgRetry(() => fetch(TG(method), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }))
const tgForm = (method: string, build: () => FormData) =>
  tgRetry(() => fetch(TG(method), { method: 'POST', body: build() }))

// Отправка разбора в основной чат. Сделки уходят по очереди; `startFrom` — с какой продолжить
// (если прошлая отправка оборвалась на лимите/таймауте, повтор не дублирует уже отправленные).
// Возвращает `done` — сколько сделок отправлено полностью.
export async function sendReviewToChat(
  review: Review, author: { name: string; username?: string }, startFrom = 0,
): Promise<{ ok: boolean; error?: string; done: number }> {
  if (!BOT_TOKEN || !CLUB_CHAT_ID) return { ok: false, error: 'no_chat', done: startFrom }
  const e = escapeHtml
  const who = `${e(author.name)}${author.username ? ` (@${e(author.username)})` : ''}`
  const deadline = Date.now() + 24_000 // на Vercel функция живёт ≤30 с
  let done = startFrom
  try {
    for (let i = startFrom; i < review.deals.length; i++) {
      if (Date.now() > deadline) return { ok: false, error: 'timeout', done }
      const d = review.deals[i]
      const head = `📊 <b>Разбор сделки</b> — ${who}\n\n`
      for (const part of chunkText(head + dealText(d, i, review.deals.length))) {
        const j = await tgJson('sendMessage', { chat_id: CLUB_CHAT_ID, text: part, parse_mode: 'HTML', disable_web_page_preview: true })
        if (!j.ok) return { ok: false, error: j.description || 'send_failed', done }
      }
      // Скриншоты — альбомом (до 10), подпись у каждого.
      const shots = REVIEW_SLOTS.filter((k) => d.images[k])
      if (shots.length === 1) {
        const j = await tgForm('sendPhoto', () => {
          const f = new FormData()
          f.append('chat_id', CLUB_CHAT_ID); f.append('caption', REVIEW_SLOT_LABELS[shots[0]])
          f.append('photo', dataUrlToBlob(d.images[shots[0]], 'image/jpeg'), `${shots[0]}.jpg`)
          return f
        })
        if (!j.ok) return { ok: false, error: j.description || 'photo_failed', done }
      } else if (shots.length > 1) {
        const j = await tgForm('sendMediaGroup', () => {
          const f = new FormData()
          f.append('chat_id', CLUB_CHAT_ID)
          f.append('media', JSON.stringify(shots.map((k, n) => ({ type: 'photo', media: `attach://p${n}`, caption: REVIEW_SLOT_LABELS[k] }))))
          shots.forEach((k, n) => f.append(`p${n}`, dataUrlToBlob(d.images[k], 'image/jpeg'), `${k}.jpg`))
          return f
        })
        if (!j.ok) return { ok: false, error: j.description || 'album_failed', done }
      }
      // Дополнительные файлы — документами.
      for (const file of d.files) {
        const j = await tgForm('sendDocument', () => {
          const f = new FormData()
          f.append('chat_id', CLUB_CHAT_ID); f.append('caption', `📎 ${file.name}`)
          f.append('document', dataUrlToBlob(file.data, file.mime), file.name)
          return f
        })
        if (!j.ok) return { ok: false, error: j.description || 'document_failed', done }
      }
      done = i + 1
    }
    return { ok: true, done }
  } catch (err) {
    console.error('[bot] sendReviewToChat error:', (err as Error).message)
    return { ok: false, error: 'send_failed', done }
  }
}

// Произвольное сообщение (HTML) в основной чат клуба — например, «Итоги месяца».
export async function sendClubChatMessage(text: string): Promise<{ ok: boolean; error?: string }> {
  if (!BOT_TOKEN || !CLUB_CHAT_ID) return { ok: false, error: 'no_chat' }
  const j = await tgJson('sendMessage', { chat_id: CLUB_CHAT_ID, text, parse_mode: 'HTML', disable_web_page_preview: true })
  return j.ok ? { ok: true } : { ok: false, error: j.description || 'send_failed' }
}
