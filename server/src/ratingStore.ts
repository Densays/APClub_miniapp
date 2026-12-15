// Хранилище рейтинга: журнал начисленных баллов и индекс сообщений чата (кто автор сообщения —
// нужно, чтобы реакцию на сообщение засчитать его автору). Отдельно от profiles: событий тысячи,
// а store.list() по profiles тянут почти все экраны.
//   Supabase → таблицы public.rating_events и public.chat_messages (см. supabase.sql);
//   без Supabase → data/rating.json.

import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// help — польза другим (спасибо/реакции на твоё сообщение), report — отчёт (разбор сделки),
// activity — участие в обсуждениях (свои сообщения, малый вес).
export type EventKind = 'help' | 'report' | 'activity' | 'manual'
export type RatingEvent = {
  id: string // уникальный ключ — защита от двойного начисления
  month: string // YYYY-MM (МСК)
  userId: string // кому начислено
  kind: EventKind
  pts: number
  reason: string // «спасибо в «Обсуждение связок»», «реакция 🔥», «сделка из разбора»…
  fromId?: string // кто поблагодарил/отреагировал
  messageId?: number // сообщение, за которое начислено
  topic?: string
  at: number
}
export type MsgRef = { messageId: number; author: string; topic: string; at: number }

export interface RatingStore {
  addEvent(e: RatingEvent): Promise<boolean> // false — событие с таким id уже есть
  removeEvent(id: string): Promise<void>
  listMonth(month: string, userId?: string): Promise<RatingEvent[]>
  putMsg(m: MsgRef): Promise<void>
  getMsg(messageId: number): Promise<MsgRef | null>
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_FILE = path.resolve(__dirname, '..', 'data', 'rating.json')

class FileRatingStore implements RatingStore {
  private cache: { events: Record<string, RatingEvent>; msgs: Record<string, MsgRef> } | null = null
  private writing: Promise<void> = Promise.resolve()
  private async load() {
    if (!this.cache) {
      try { this.cache = JSON.parse(await fs.readFile(DATA_FILE, 'utf8')) } catch { this.cache = { events: {}, msgs: {} } }
    }
    return this.cache!
  }
  private persist() {
    const data = this.cache
    this.writing = this.writing.then(async () => {
      await fs.mkdir(path.dirname(DATA_FILE), { recursive: true })
      await fs.writeFile(DATA_FILE, JSON.stringify(data), 'utf8')
    })
    return this.writing
  }
  async addEvent(e: RatingEvent) {
    const d = await this.load()
    if (d.events[e.id]) return false
    d.events[e.id] = e; await this.persist(); return true
  }
  async removeEvent(id: string) { const d = await this.load(); if (d.events[id]) { delete d.events[id]; await this.persist() } }
  async listMonth(month: string, userId?: string) {
    const d = await this.load()
    return Object.values(d.events).filter((e) => e.month === month && (!userId || e.userId === userId))
  }
  async putMsg(m: MsgRef) { const d = await this.load(); d.msgs[String(m.messageId)] = m; await this.persist() }
  async getMsg(id: number) { return (await this.load()).msgs[String(id)] ?? null }
}

class SupabaseRatingStore implements RatingStore {
  private db: SupabaseClient
  constructor(url: string, key: string) { this.db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) }
  async addEvent(e: RatingEvent) {
    const { error } = await this.db.from('rating_events').insert({ id: e.id, month: e.month, user_id: e.userId, data: e })
    if (!error) return true
    if (error.code === '23505') return false // уже начислено
    throw error
  }
  async removeEvent(id: string) {
    const { error } = await this.db.from('rating_events').delete().eq('id', id)
    if (error) throw error
  }
  async listMonth(month: string, userId?: string) {
    let q = this.db.from('rating_events').select('data').eq('month', month)
    if (userId) q = q.eq('user_id', userId)
    const { data, error } = await q
    if (error) throw error
    return (data ?? []).map((r) => r.data as RatingEvent)
  }
  async putMsg(m: MsgRef) {
    const { error } = await this.db.from('chat_messages').upsert({ message_id: m.messageId, data: m })
    if (error) throw error
  }
  async getMsg(id: number) {
    const { data, error } = await this.db.from('chat_messages').select('data').eq('message_id', id).maybeSingle()
    if (error) throw error
    return data ? (data.data as MsgRef) : null
  }
}

export const ratingStore: RatingStore = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY
  ? new SupabaseRatingStore(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)
  : new FileRatingStore()
