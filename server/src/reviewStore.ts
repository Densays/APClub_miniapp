// Хранилище разборов сделок («Подготовка к разбору» в мини-аппе).
// Разбор = несколько сделок (тексты + скриншоты + доп. файлы). Скриншоты и файлы лежат
// внутри записи (data-URL), поэтому хранилище отдельное от profiles: иначе каждый
// store.list() тянул бы мегабайты вложений (см. STRATEGY.md, риск R1).
//   Supabase → таблица public.reviews (см. supabase.sql); без Supabase — data/reviews.json.

import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export const REVIEW_SLOTS = ['ob', 'buy', 'sell', 'hist', 'fees', 'pnl'] as const
export const REVIEW_SLOT_LABELS: Record<string, string> = {
  ob: 'Стакан ДО входа', buy: 'Ордер покупки', sell: 'Ордер продажи', hist: 'История сделки', fees: 'Комиссии', pnl: 'Таблица P&L',
}

export interface ReviewFile { name: string; mime: string; data: string } // data — data:URL (base64)
export interface ReviewDeal {
  strategy: string; pair: string; exchanges: string; datetime: string; volume: string; result: string; fees: string
  howFound: string; analysis: string; entryExit: string; conclusions: string
  images: Record<string, string> // slotId → data:URL
  files: ReviewFile[]
}
export interface Review {
  id: string
  userId: string
  deals: ReviewDeal[]
  createdAt: number
  updatedAt: number
  sentAt?: number // когда последний раз отправлен в чат клуба
  sentCount?: number
  progress?: number // сколько сделок уже ушло в чат в незавершённой отправке (для продолжения)
}

// Лимит на вложения одного разбора: тело запроса на Vercel ограничено ~4.5 МБ.
export const MAX_ATTACH_CHARS = 3_600_000
const MAX_DEALS = 10
const MAX_FILES_PER_DEAL = 5
const MAX_ONE_IMAGE_CHARS = 1_400_000
const MAX_ONE_FILE_CHARS = 3_000_000

const s = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const DATA_URL = /^data:[\w.+\-/]+;base64,[A-Za-z0-9+/=]+$/

export type ReviewError = 'no_deals' | 'fill_required' | 'attachments_too_large' | 'bad_attachment'

// Санитизация входящего разбора: только известные поля, лимиты на длину и размер вложений.
export function sanitizeReview(input: unknown): { deals: ReviewDeal[] } | { error: ReviewError } {
  const rawDeals = (input as { deals?: unknown })?.deals
  if (!Array.isArray(rawDeals) || !rawDeals.length || rawDeals.length > MAX_DEALS) return { error: 'no_deals' }
  let attach = 0
  const deals: ReviewDeal[] = []
  for (const r of rawDeals) {
    const o = (r ?? {}) as Record<string, unknown>
    const images: Record<string, string> = {}
    const rawImgs = (o.images ?? {}) as Record<string, unknown>
    for (const slot of REVIEW_SLOTS) {
      const v = rawImgs[slot]
      if (typeof v !== 'string' || !v) continue
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(v) || !DATA_URL.test(v) || v.length > MAX_ONE_IMAGE_CHARS) return { error: 'bad_attachment' }
      images[slot] = v; attach += v.length
    }
    const files: ReviewFile[] = []
    for (const f of Array.isArray(o.files) ? (o.files as unknown[]).slice(0, MAX_FILES_PER_DEAL) : []) {
      const fo = (f ?? {}) as Record<string, unknown>
      const data = typeof fo.data === 'string' ? fo.data : ''
      if (!DATA_URL.test(data) || data.length > MAX_ONE_FILE_CHARS) return { error: 'bad_attachment' }
      files.push({ name: s(fo.name, 100) || 'file', mime: s(fo.mime, 100) || 'application/octet-stream', data }); attach += data.length
    }
    if (attach > MAX_ATTACH_CHARS) return { error: 'attachments_too_large' }
    const deal: ReviewDeal = {
      strategy: s(o.strategy, 200), pair: s(o.pair, 100), exchanges: s(o.exchanges, 200), datetime: s(o.datetime, 100),
      volume: s(o.volume, 100), result: s(o.result, 200), fees: s(o.fees, 300),
      howFound: s(o.howFound, 3000), analysis: s(o.analysis, 3000), entryExit: s(o.entryExit, 3000), conclusions: s(o.conclusions, 3000),
      images, files,
    }
    if (!deal.pair || !deal.exchanges || !deal.result) return { error: 'fill_required' }
    deals.push(deal)
  }
  return { deals }
}

export interface ReviewStore {
  get(id: string): Promise<Review | null>
  upsert(r: Review): Promise<void>
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.resolve(__dirname, '..', 'data')
const DATA_FILE = path.join(DATA_DIR, 'reviews.json')

class FileReviewStore implements ReviewStore {
  private async load(): Promise<Record<string, Review>> {
    try { return JSON.parse(await fs.readFile(DATA_FILE, 'utf8')) as Record<string, Review> } catch { return {} }
  }
  async get(id: string) { return (await this.load())[id] ?? null }
  async upsert(r: Review) {
    const all = await this.load(); all[r.id] = r
    await fs.mkdir(DATA_DIR, { recursive: true })
    await fs.writeFile(DATA_FILE, JSON.stringify(all), 'utf8')
  }
}

class SupabaseReviewStore implements ReviewStore {
  private db: SupabaseClient
  constructor(url: string, key: string) {
    this.db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  }
  async get(id: string) {
    const { data, error } = await this.db.from('reviews').select('data').eq('id', id).maybeSingle()
    if (error) throw error
    return data ? ({ ...(data.data as Review), id }) : null
  }
  async upsert(r: Review) {
    const { error } = await this.db.from('reviews').upsert({
      id: r.id, user_id: r.userId, data: r, updated_at: new Date(r.updatedAt).toISOString(),
    })
    if (error) throw error
  }
}

function createReviewStore(): ReviewStore {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY
  return url && key ? new SupabaseReviewStore(url, key) : new FileReviewStore()
}
export const reviewStore: ReviewStore = createReviewStore()
