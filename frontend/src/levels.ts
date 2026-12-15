// Эмодзи статусов клуба по месяцам: 1 мес — Зритель, 2 — Новичок, 3 — Практик и т. д.
// Привязаны к номеру месяца (не к названию), поэтому остаются, даже если в админке переименуют уровни.
export const LEVEL_EMOJI = ['👀', '🌱', '🛠️', '📈', '🔍', '♟️', '💼', '🧭', '🎓', '🏅', '🧙', '👑']

// month — номер месяца 1…12 (1-й уровень = 1).
export const levelEmoji = (month: number): string => LEVEL_EMOJI[Math.max(0, Math.min(month - 1, LEVEL_EMOJI.length - 1))]

// «👀 Зритель» — подпись статуса для карточек и бейджей.
export const levelLabel = (month: number, name?: string): string => `${levelEmoji(month)} ${name ?? `${month} мес`}`
