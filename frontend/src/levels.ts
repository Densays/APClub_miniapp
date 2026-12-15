// Эмодзи статусов клуба по месяцам: 1 мес — Практик, 2 — Опытный практик, 3 — Системный трейдер и т. д.
// Привязаны к номеру месяца (не к названию), поэтому остаются, даже если в админке переименуют уровни.
export const LEVEL_EMOJI = ['🛠️', '⚙️', '📈', '🔁', '🔍', '♟️', '💼', '🧭', '🎓', '🏅', '🌟', '👑']

// month — номер месяца 1…12 (1-й уровень = 1).
export const levelEmoji = (month: number): string => LEVEL_EMOJI[Math.max(0, Math.min(month - 1, LEVEL_EMOJI.length - 1))]

// «🛠️ Практик» — подпись статуса для карточек и бейджей.
export const levelLabel = (month: number, name?: string): string => `${levelEmoji(month)} ${name ?? `${month} мес`}`

// Подпись, пока отсчёт статусов не начался (уровень 0): «⏳ Старт 1 января».
export const startLabel = (activatedAt?: number | null): string => {
  if (!activatedAt || activatedAt <= Date.now()) return '⏳ Первый месяц'
  return `⏳ Старт ${new Date(activatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })}`
}
