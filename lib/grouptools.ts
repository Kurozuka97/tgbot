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

// ─── Keyword filters (Firestore: group_filters, doc `${chatId}_${keyword}`) ──

export const MAX_FILTER_KEYWORD_LEN = 64
export const MAX_FILTER_TEXT_LEN = 1000

export interface KeywordFilter {
  chatId: number
  keyword: string // stored normalized: lowercase, single spaces
  text: string
  by: number
  at: number
}

/** Normalize a filter keyword; returns null when empty or too long. */
export function normalizeFilterKeyword(raw: string): string | null {
  const keyword = raw.trim().toLowerCase().replace(/\s+/g, ' ')
  if (keyword.length === 0 || keyword.length > MAX_FILTER_KEYWORD_LEN) return null
  return keyword
}

/**
 * Parse `/filter ...` arguments. Supports:
 *   /filter hello Hi there!            → keyword "hello", text "Hi there!"
 *   /filter "good morning" Morning!    → keyword "good morning", text "Morning!"
 * When no text follows, callers fall back to the replied-to message.
 */
export function parseFilterCommand(raw: string): { keyword: string; text: string } {
  const trimmed = raw.trim()
  const quoted = trimmed.match(/^"([^"]+)"\s*([\s\S]*)$/) ?? trimmed.match(/^'([^']+)'\s*([\s\S]*)$/)
  if (quoted) return { keyword: quoted[1], text: quoted[2].trim() }
  const m = trimmed.match(/^(\S+)\s*([\s\S]*)$/)
  if (!m) return { keyword: '', text: '' }
  return { keyword: m[1], text: m[2].trim() }
}

export function filterDocId(chatId: number, keyword: string): string {
  // encodeURIComponent keeps arbitrary keywords safe as a Firestore doc id.
  return `${chatId}_${encodeURIComponent(keyword)}`
}

/** Filter with the longest keyword that appears (case-insensitive) in the text. */
export function matchKeywordFilter<T extends { keyword: string; text: string }>(
  text: string,
  filters: ReadonlyArray<T>,
): T | null {
  const haystack = text.toLowerCase()
  let best: T | null = null
  for (const f of filters) {
    if (haystack.includes(f.keyword) && (!best || f.keyword.length > best.keyword.length)) {
      best = f
    }
  }
  return best
}

export async function saveFilter(chatId: number, keywordRaw: string, text: string, by: number): Promise<KeywordFilter | null> {
  if (!db) return null
  const keyword = normalizeFilterKeyword(keywordRaw)
  if (!keyword) return null
  const filter: KeywordFilter = {
    chatId,
    keyword,
    text: text.slice(0, MAX_FILTER_TEXT_LEN),
    by,
    at: Date.now(),
  }
  await db.collection('group_filters').doc(filterDocId(chatId, keyword)).set(filter)
  filtersCache.delete(chatId)
  return filter
}

// Per-instance cache: group messages would otherwise cost one Firestore query
// each. 30s TTL keeps multiple serverless instances reasonably fresh; local
// writes invalidate immediately.
const FILTER_CACHE_TTL_MS = 30_000
const filtersCache = new Map<number, { items: KeywordFilter[]; at: number }>()

export async function listFilters(chatId: number): Promise<KeywordFilter[]> {
  if (!db) return []
  const cached = filtersCache.get(chatId)
  if (cached && Date.now() - cached.at < FILTER_CACHE_TTL_MS) return cached.items
  try {
    // Single-field equality — no composite index needed.
    const snap = await db.collection('group_filters').where('chatId', '==', chatId).get()
    const items = snap.docs
      .map(d => d.data() as KeywordFilter)
      // Longest keyword first → the most specific filter wins.
      .sort((a, b) => b.keyword.length - a.keyword.length || a.keyword.localeCompare(b.keyword))
    filtersCache.set(chatId, { items, at: Date.now() })
    return items
  } catch (error) {
    console.error('[grouptools] listFilters failed:', error)
    return []
  }
}

export async function deleteFilter(chatId: number, keywordRaw: string): Promise<boolean> {
  if (!db) return false
  const keyword = normalizeFilterKeyword(keywordRaw)
  if (!keyword) return false
  try {
    const ref = db.collection('group_filters').doc(filterDocId(chatId, keyword))
    const doc = await ref.get()
    if (!doc.exists) return false
    await ref.delete()
    filtersCache.delete(chatId)
    return true
  } catch (error) {
    console.error('[grouptools] deleteFilter failed:', error)
    return false
  }
}

// ─── Moderation settings (Firestore: group_settings, doc chatId) ────────────

export interface GroupSettings {
  antiLink: boolean
  antiForward: boolean
  cleanService: boolean
}

const DEFAULT_SETTINGS: GroupSettings = { antiLink: false, antiForward: false, cleanService: false }
const SETTINGS_CACHE_TTL_MS = 30_000
const settingsCache = new Map<number, { value: GroupSettings; at: number }>()

export async function getGroupSettings(chatId: number): Promise<GroupSettings> {
  if (!db) return DEFAULT_SETTINGS
  const cached = settingsCache.get(chatId)
  if (cached && Date.now() - cached.at < SETTINGS_CACHE_TTL_MS) return cached.value
  try {
    const doc = await db.collection('group_settings').doc(String(chatId)).get()
    const d = (doc.exists ? doc.data() : {}) as Partial<GroupSettings>
    const value: GroupSettings = {
      antiLink: d.antiLink === true,
      antiForward: d.antiForward === true,
      cleanService: d.cleanService === true,
    }
    settingsCache.set(chatId, { value, at: Date.now() })
    return value
  } catch (error) {
    console.error('[grouptools] getGroupSettings failed:', error)
    return DEFAULT_SETTINGS
  }
}

export async function setGroupSetting(chatId: number, patch: Partial<GroupSettings>): Promise<void> {
  if (!db) throw new Error('Group settings need Firestore to be configured.')
  await db.collection('group_settings').doc(String(chatId)).set(patch, { merge: true })
  settingsCache.delete(chatId)
}

// ─── Moderation detectors (pure, unit-tested) ────────────────────────────────

const LINK_ENTITY_TYPES = new Set(['url', 'text_link'])

/** True when text/entities contain a link (Telegram entities + plain fallback). */
export function containsLink(
  text: string,
  entities?: ReadonlyArray<{ type: string }>,
): boolean {
  if (entities) {
    for (const entity of entities) {
      if (LINK_ENTITY_TYPES.has(entity.type)) return true
    }
  }
  // Fallback for links Telegram didn't flag as entities (or captions/plain text).
  return /(?:^|\s)(?:https?:\/\/|www\.|t\.me\/|telegram\.me\/|telegram\.dog\/)/i.test(text)
}

/** True when the message is a forward (new forward_origin or legacy fields). */
export function isForwarded(message: object): boolean {
  const m = message as Record<string, unknown>
  return Boolean(m.forward_origin || m.forward_from || m.forward_from_chat || m.forward_sender_name)
}

// Service-message fields bots can receive in groups (join/leave/title/pin…).
const SERVICE_MESSAGE_FIELDS = [
  'new_chat_members', 'left_chat_member', 'new_chat_title', 'new_chat_photo',
  'delete_chat_photo', 'group_chat_created', 'supergroup_chat_created',
  'channel_chat_created', 'migrate_to_chat_id', 'migrate_from_chat_id',
  'pinned_message', 'message_auto_delete_timer_changed', 'video_chat_scheduled',
  'video_chat_started', 'video_chat_ended', 'video_chat_participants_invited',
  'forum_topic_created', 'forum_topic_edited', 'forum_topic_closed',
  'forum_topic_reopened', 'general_forum_topic_hidden', 'general_forum_topic_unhidden',
]

export function isServiceMessage(message: object): boolean {
  const m = message as Record<string, unknown>
  return SERVICE_MESSAGE_FIELDS.some(field => field in m)
}
