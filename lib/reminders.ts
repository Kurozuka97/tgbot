// Scheduled reminders stored in Firestore.
//
// Delivery model (Vercel Hobby only allows daily crons, so minute-level
// reminders can't rely on cron alone):
//   1. PRIMARY: opportunistic — every webhook update checks (throttled to
//      once per 30s per instance) for due reminders and delivers them.
//   2. BACKSTOP: daily cron hits /api/cron/reminders (see vercel.json).
//   3. `/reminders` also triggers a delivery pass when the user lists them.
//
// Delivered reminders are DELETED (not flagged) so the due query is a single
// field range — Firestore would otherwise need a composite index.

import type { Bot } from 'grammy'
import { db } from './firebase'
import { escapeHTML } from './html'

const MAX_DELIVER_BATCH = 20
const MAX_ATTEMPTS = 3
const MAX_TEXT_LEN = 500

export interface Reminder {
  id: string
  userId: number
  chatId: number
  text: string
  dueAt: number
  createdAt: number
  attempts: number
}

export async function addReminder(input: {
  userId: number
  chatId: number
  text: string
  dueAt: number
}): Promise<Reminder> {
  if (!db) throw new Error('Reminders need Firestore to be configured.')
  const ref = db.collection('reminders').doc()
  const reminder: Reminder = {
    id: ref.id,
    userId: input.userId,
    chatId: input.chatId,
    text: input.text.slice(0, MAX_TEXT_LEN),
    dueAt: input.dueAt,
    createdAt: Date.now(),
    attempts: 0,
  }
  await ref.set(reminder)
  return reminder
}

/** Upcoming (not yet due) reminders for a user, soonest first. */
export async function userReminders(userId: number): Promise<Reminder[]> {
  if (!db) return []
  try {
    // Single-field equality — no composite index needed. Filter + sort in
    // memory: per-user reminder counts are tiny.
    const snap = await db.collection('reminders').where('userId', '==', userId).get()
    return snap.docs
      .map(d => d.data() as Reminder)
      .filter(r => r.dueAt > Date.now())
      .sort((a, b) => a.dueAt - b.dueAt)
  } catch (error) {
    console.error('[reminders] list failed:', error)
    return []
  }
}

export async function cancelReminder(userId: number, id: string): Promise<boolean> {
  if (!db) return false
  try {
    const ref = db.collection('reminders').doc(id)
    const doc = await ref.get()
    if (!doc.exists) return false
    if ((doc.data() as Reminder).userId !== userId) return false
    await ref.delete()
    return true
  } catch (error) {
    console.error('[reminders] cancel failed:', error)
    return false
  }
}

/**
 * Deliver every due reminder. Returns how many were sent. Safe to call
 * concurrently from multiple instances: a failed send retries (attempts
 * counter) up to MAX_ATTEMPTS, then the reminder is dropped so a blocked
 * chat can't wedge delivery forever.
 */
export async function deliverDueReminders(bot: Bot): Promise<number> {
  if (!db) return 0
  let snap: FirebaseFirestore.QuerySnapshot<FirebaseFirestore.DocumentData>
  try {
    snap = await db.collection('reminders')
      .where('dueAt', '<=', Date.now())
      .limit(MAX_DELIVER_BATCH)
      .get()
  } catch (error) {
    console.error('[reminders] due query failed:', error)
    return 0
  }

  let sent = 0
  for (const doc of snap.docs) {
    const r = doc.data() as Reminder
    try {
      await bot.api.sendMessage(r.chatId, `⏰ <b>Reminder</b>\n\n${escapeHTML(r.text)}`, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      })
      await doc.ref.delete()
      sent++
    } catch (error) {
      const attempts = (r.attempts ?? 0) + 1
      console.error(`[reminders] delivery failed (attempt ${attempts}) for ${r.id}:`, error)
      try {
        if (attempts >= MAX_ATTEMPTS) await doc.ref.delete()
        else await doc.ref.update({ attempts })
      } catch {}
    }
  }
  return sent
}
