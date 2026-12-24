// Group tools (a set of Ultroid-inspired ideas, re-implemented from scratch
// for grammY + Firestore — no code copied, so no AGPL obligations):
//
//   • Saved notes / hashtag filters  — /save, /get, /notes, /delnote + #key auto-reply
//   • AFK status                     — /afk + auto-reply on @mention / reply
//   • Welcome messages               — /welcome, /setwelcome + new-member greeting
//
// Everything is chat-scoped in Firestore (no in-memory state, serverless-safe).
// Auto-triggers (notes hashtags, AFK pings) only fire in groups where the bot
// receives ordinary messages — i.e. with BotFather privacy mode disabled.

import { db } from './firebase'
import { escapeHTML } from './html'

export const MAX_NOTE_LEN = 1000
export const MAX_AFK_REASON_LEN = 200
export const MAX_WELCOME_LEN = 500
export const DEFAULT_WELCOME = '👋 Welcome, {mention}!'

const NOTE_KEY_RE = /^[a-z0-9_-]{1,32}$/

// ─── Pure helpers (unit-tested) ──────────────────────────────────────────────

/** Normalize a note key; returns null when invalid. */
export function normalizeNoteKey(raw: string): string | null {
  const key = raw.trim().toLowerCase()
  return NOTE_KEY_RE.test(key) ? key : null
}

/** "#key" hashtag triggers found in a message (lowercased, deduped, in order). */
export function extractHashtags(text: string): string[] {
  const keys: string[] = []
  const re = /(?:^|\s)#([a-zA-Z0-9_-]{1,32})\b/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const key = normalizeNoteKey(m[1])
    if (key && !keys.includes(key)) keys.push(key)
  }
  return keys
}

/** "@username" mentions found in text (lowercased, deduped, in order). */
export function extractUsernames(text: string): string[] {
  const names: string[] = []
  const re = /(?:^|\s)@([a-zA-Z0-9_]{3,32})\b/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const name = m[1].toLowerCase()
    if (!names.includes(name)) names.push(name)
  }
  return names
}

export interface WelcomeVars {
  name: string
  userId: number
  chatTitle: string
  username?: string
}

/**
 * Render a welcome template. The template is treated as plain text (HTML is
 * escaped), then placeholders are substituted in a single pass so a member
 * whose name contains "{chat}" can't trigger a second round of replacement.
 */
export function renderWelcome(template: string, vars: WelcomeVars): string {
  const name = escapeHTML(vars.name)
  const mention = `<a href="tg://user?id=${vars.userId}">${name}</a>`
  const username = vars.username ? `@${escapeHTML(vars.username)}` : name
  const values: Record<string, string> = {
    mention,
    name,
    username,
    chat: escapeHTML(vars.chatTitle),
  }
  return escapeHTML(template).replace(/\{(mention|name|username|chat)\}/g, (_, key: string) => values[key])
}

// ─── Notes / filters (Firestore: group_notes, doc `${chatId}_${key}`) ────────

export interface Note {
  chatId: number
  key: string
  text: string
  by: number
  at: number
}

function noteDocId(chatId: number, key: string): string {
  return `${chatId}_${key}`
}

export async function saveNote(chatId: number, key: string, text: string, by: number): Promise<Note | null> {
  if (!db) return null
  const k = normalizeNoteKey(key)
  if (!k) return null
  const note: Note = { chatId, key: k, text: text.slice(0, MAX_NOTE_LEN), by, at: Date.now() }
  await db.collection('group_notes').doc(noteDocId(chatId, k)).set(note)
  return note
}

export async function getNote(chatId: number, key: string): Promise<Note | null> {
  if (!db) return null
  const k = normalizeNoteKey(key)
  if (!k) return null
  try {
    const doc = await db.collection('group_notes').doc(noteDocId(chatId, k)).get()
    return doc.exists ? (doc.data() as Note) : null
  } catch (error) {
    console.error('[grouptools] getNote failed:', error)
    return null
  }
}

export async function listNotes(chatId: number): Promise<Note[]> {
  if (!db) return []
  try {
    // Single-field equality — no composite index needed.
    const snap = await db.collection('group_notes').where('chatId', '==', chatId).get()
    return snap.docs
      .map(d => d.data() as Note)
      .sort((a, b) => a.key.localeCompare(b.key))
  } catch (error) {
    console.error('[grouptools] listNotes failed:', error)
    return []
  }
}

export async function deleteNote(chatId: number, key: string): Promise<boolean> {
  if (!db) return false
  const k = normalizeNoteKey(key)
  if (!k) return false
  try {
    const ref = db.collection('group_notes').doc(noteDocId(chatId, k))
    const doc = await ref.get()
    if (!doc.exists) return false
    await ref.delete()
    return true
  } catch (error) {
    console.error('[grouptools] deleteNote failed:', error)
    return false
  }
}

// ─── AFK (Firestore: afk, doc userId) ────────────────────────────────────────

export interface AfkState {
  userId: number
  username?: string // lowercased, for @mention lookups
  reason: string
  since: number
}

export async function setAfk(userId: number, username: string | undefined, reason: string): Promise<AfkState> {
  if (!db) throw new Error('AFK needs Firestore to be configured.')
  const state: AfkState = {
    userId,
    ...(username ? { username: username.toLowerCase() } : {}),
    reason: reason.slice(0, MAX_AFK_REASON_LEN),
    since: Date.now(),
  }
  await db.collection('afk').doc(String(userId)).set(state)
  return state
}

export async function getAfk(userId: number): Promise<AfkState | null> {
  if (!db) return null
  try {
    const doc = await db.collection('afk').doc(String(userId)).get()
    return doc.exists ? (doc.data() as AfkState) : null
  } catch (error) {
    console.error('[grouptools] getAfk failed:', error)
    return null
  }
}

export async function clearAfk(userId: number): Promise<boolean> {
  if (!db) return false
  try {
    const ref = db.collection('afk').doc(String(userId))
    const doc = await ref.get()
    if (!doc.exists) return false
    await ref.delete()
    return true
  } catch (error) {
    console.error('[grouptools] clearAfk failed:', error)
    return false
  }
}

export async function findAfkByUsername(username: string): Promise<AfkState | null> {
  if (!db) return null
  try {
    const snap = await db.collection('afk').where('username', '==', username.toLowerCase()).limit(1).get()
    return snap.empty ? null : (snap.docs[0].data() as AfkState)
  } catch (error) {
    console.error('[grouptools] findAfkByUsername failed:', error)
    return null
  }
}

// ─── Welcome config (Firestore: group_welcome, doc chatId) ───────────────────

export interface WelcomeConfig {
  enabled: boolean
  text: string
}

export async function getWelcomeConfig(chatId: number): Promise<WelcomeConfig> {
  const fallback: WelcomeConfig = { enabled: false, text: DEFAULT_WELCOME }
  if (!db) return fallback
  try {
    const doc = await db.collection('group_welcome').doc(String(chatId)).get()
    if (!doc.exists) return fallback
    const data = doc.data() as Partial<WelcomeConfig>
    return {
      enabled: data.enabled === true,
      text: typeof data.text === 'string' && data.text.trim() ? data.text : DEFAULT_WELCOME,
    }
  } catch (error) {
    console.error('[grouptools] getWelcomeConfig failed:', error)
    return fallback
  }
}

export async function setWelcomeConfig(chatId: number, patch: Partial<WelcomeConfig>): Promise<void> {
  if (!db) throw new Error('Welcome settings need Firestore to be configured.')
  await db.collection('group_welcome').doc(String(chatId)).set(patch, { merge: true })
}
