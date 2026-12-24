// Per-user daily AI quota, stored in Firestore so it survives serverless
// cold starts and is shared across instances.

import { db } from './firebase'
import { isAdmin } from './access'

const DEFAULT_DAILY_LIMIT = 50

function dailyLimit(): number {
  const n = Number(process.env.DAILY_AI_LIMIT)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_DAILY_LIMIT
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

/**
 * Atomically check + increment the user's AI quota for today.
 * Admins are exempt. Fails open on storage errors (better a loose limit than
 * a fully bricked bot) — errors are logged.
 */
export async function consumeAiQuota(userId: number): Promise<{ ok: boolean; limit: number }> {
  const limit = dailyLimit()
  if (isAdmin(userId)) return { ok: true, limit }
  if (!db) return { ok: true, limit }

  const ref = db.collection('usage_quotas').doc(String(userId))
  const day = today()
  try {
    let ok = true
    await db.runTransaction(async (t) => {
      const snap = await t.get(ref)
      const data = snap.exists ? snap.data() : null
      const count = data && data.day === day ? (data.count ?? 0) : 0
      if (count >= limit) {
        ok = false
        return
      }
      t.set(ref, { day, count: count + 1 }, { merge: true })
    })
    return { ok, limit }
  } catch (error) {
    console.error('[ratelimit] quota check failed:', error)
    return { ok: true, limit }
  }
}

// Gate an AI-consuming handler. Replies with the limit message and returns
// null when the user is out of quota (admin is exempt inside consumeAiQuota).
export async function requireAiQuota(ctx: { reply: (text: string) => Promise<unknown> }, userId: number): Promise<boolean> {
  const { ok, limit } = await consumeAiQuota(userId)
  if (!ok) {
    await ctx.reply(`⛔ Daily AI limit reached (${limit}/day). Try again after midnight UTC.`).catch(() => {})
    return false
  }
  return true
}

/** Read-only quota status for /settings — never consumes anything. */
export async function getQuotaStatus(userId: number): Promise<{ used: number; limit: number; unlimited: boolean }> {
  const limit = dailyLimit()
  if (isAdmin(userId)) return { used: 0, limit, unlimited: true }
  if (!db) return { used: 0, limit, unlimited: false }
  try {
    const doc = await db.collection('usage_quotas').doc(String(userId)).get()
    const data = doc.exists ? doc.data() : null
    const used = data && data.day === today() ? (data.count ?? 0) : 0
    return { used, limit, unlimited: false }
  } catch {
    return { used: 0, limit, unlimited: false }
  }
}

// ─── Flood control (non-AI commands) ────────────────────────────────────────
// The daily quota only guards AI calls; utility commands (/qr, /shorten,
// /github…) hit external APIs and need their own guard. Sliding window per
// user, in-memory: on serverless this is per-instance best-effort — good
// enough to stop one user hammering a warm instance, and zero cost when
// instances are cold.
const FLOOD_WINDOW_MS = 10_000
const FLOOD_MAX_HITS = 6
const FLOOD_MAP_CAP = 2000

const floodHits = new Map<number, number[]>()

/** Returns false when the user has fired too many commands recently. */
export function checkFlood(userId: number): boolean {
  if (isAdmin(userId)) return true
  const now = Date.now()
  const hits = (floodHits.get(userId) ?? []).filter(t => now - t < FLOOD_WINDOW_MS)
  if (hits.length >= FLOOD_MAX_HITS) {
    floodHits.set(userId, hits)
    return false
  }
  hits.push(now)
  floodHits.set(userId, hits)
  if (floodHits.size > FLOOD_MAP_CAP) {
    for (const [id, list] of floodHits) {
      if (list.every(t => now - t >= FLOOD_WINDOW_MS)) floodHits.delete(id)
    }
    // Still over cap (active users) — drop the oldest entries wholesale.
    if (floodHits.size > FLOOD_MAP_CAP) {
      for (const id of floodHits.keys()) {
        if (floodHits.size <= FLOOD_MAP_CAP) break
        floodHits.delete(id)
      }
    }
  }
  return true
}
