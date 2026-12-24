// UI language support (English / Bahasa Melayu).
//
// Scope: the strings users see most — help, the /start flow, access-gated
// replies, quota notices and the settings panel. Usage lines (/calc <expr>
// etc.) stay English to keep this dictionary maintainable.
//
// Language resolution order:
//   1. explicit /lang override (tgbot_prefs.lang)
//   2. Telegram client language_code (ms* → Malay, else English)

import { db } from './firebase'

export type Lang = 'en' | 'ms'
export const LANGS: Lang[] = ['en', 'ms']

const EN: Record<string, string> = {
  // ── /help ────────────────────────────────────────────────────────────────
  'help.user': `<b>Available Commands:</b>

<b>AI:</b>
/search &lt;query&gt; — live web search + AI answer
/translate &lt;lang&gt; &lt;text&gt; — e.g. /translate ms hello
/summarize &lt;url&gt; — summarize a webpage
/explain &lt;topic&gt; — explain anything simply
/roast &lt;topic&gt; — roast anything 🔥
/roastme — send a photo with /roastme as the caption
/debate &lt;topic&gt; — AI argues both sides
/story &lt;prompt&gt; — generate a short story
/code &lt;description&gt; — generate code
/quote — motivational quote
/news &lt;topic&gt; — latest news + AI summary
/quiz &lt;topic&gt; — multiple-choice quiz
/model — switch AI provider
/persona — switch AI personality
/settings — settings panel ⚙️
/continue — continue last response
/clear — clear conversation memory

<b>Fun &amp; Games:</b>
/joke — random joke 😄
/darkjoke — dark humour 😈
/dadjoke — corny dad joke 👨
/game — tic-tac-toe vs bot ❌⭕
/rps &lt;rock|paper|scissors&gt; — rock paper scissors

<b>Image:</b>
/imagine &lt;prompt&gt; [--anime|--realistic|--pixel|--painting|--sketch]
/sticker &lt;prompt&gt; — generate sticker
🎤 voice messages are transcribed automatically

<b>Utility:</b>
/weather &lt;city&gt; — real-time weather
/qr &lt;text&gt; — generate QR code
/calc &lt;expression&gt; — calculator
/shorten &lt;url&gt; — shorten a URL
/currency &lt;amount&gt; &lt;from&gt; &lt;to&gt; — convert currency
/time &lt;city&gt; — current time anywhere
/encode &lt;text&gt; — Base64 &amp; URL encode
/hash &lt;text&gt; — MD5 &amp; SHA256 hash
/github &lt;query&gt; [count] — search GitHub repos (default 10, max 30)
/remind &lt;time&gt; &lt;text&gt; — e.g. /remind 30m take out the trash
/reminders — list &amp; cancel reminders
/lang en|ms — change UI language

<b>Group Tools:</b>
/afk &lt;reason&gt; — set AFK status (auto-reply on mention/reply)
/save &lt;key&gt; &lt;text&gt; — save a note/filter for this chat
/notes — list saved notes
/get &lt;key&gt; — show a saved note
/delnote &lt;key&gt; — delete a saved note
/filter &lt;keyword&gt; &lt;text&gt; — auto-reply when the keyword is mentioned (group admins)
/filters — list keyword filters
/delfilter &lt;keyword&gt; — delete a keyword filter
/antilink on|off — delete links from non-admins (group admins)
/antiforward on|off — delete forwarded messages from non-admins (group admins)
/cleanservice on|off — auto-delete service messages (group admins)
/moderation — show moderation settings
/welcome on|off — toggle welcome messages (group admins)
/setwelcome &lt;text&gt; — set welcome text ({name} {mention} {chat} {username})
/id — show chat &amp; user IDs
/info — user info (reply, @username or id)
/ping — check bot responsiveness

<b>Inline:</b>
@botname &lt;query&gt; — AI anywhere
@botname imagine — image generation hint`,

  'help.admin': `<b>👑 Admin:</b>
/admin — pending requests
/users — list approved users
/allow &lt;id&gt; — approve user
/revoke &lt;id&gt; — remove access
/ban &lt;id&gt; — permanent ban
/unban &lt;id&gt; — unban user
/logs — audit log
/broadcast &lt;message&gt; — message all users
/stats — usage statistics
/maintenance on|off — lock/unlock bot`,

  // ── /start flow ──────────────────────────────────────────────────────────
  'start.welcome': `👋 Hey <b>{name}</b>!

Your access request has been sent to the admin. You'll be notified once approved. ⏳`,
  'start.cooldown': `⏳ You already have a pending request.

Please wait {wait} before requesting again.`,
  'start.maintenance': `🔧 Under maintenance — please check back later.`,
  'start.banned': `🚫 You have been banned from using this bot.`,

  // ── Access gate ──────────────────────────────────────────────────────────
  'access.banned': `🚫 You have been banned from using this bot.`,
  'access.maintenance': `🔧 Under maintenance — please check back later.`,
  'access.denied': `⛔ Unauthorized. Send /start to request access.`,

  // ── Chat ─────────────────────────────────────────────────────────────────
  'chat.unknownCommand': `❌ Unknown command — see /help.`,
  'chat.quotaReached': `⛔ Daily AI limit reached ({limit}/day). Try again after midnight UTC.`,

  // ── Settings panel ───────────────────────────────────────────────────────
  'settings.title': `⚙️ <b>Settings</b>

Tap a button to configure your bot.`,
  'settings.quota': `📊 Used {used} of {limit} AI calls today`,
  'settings.quotaUnlimited': `📊 Unlimited AI calls (admin)`,
  'settings.cleared': `🗑️ Conversation memory cleared.`,
  'settings.personaSet': `🎭 Persona set to <b>{name}</b>`,
  'settings.modelSet': `✅ Model set to <b>{name}</b>`,
  'settings.langSet': `🌐 Language set to <b>{name}</b>`,
  'settings.closed': `✅ Closed.`,
}

const MS: Record<string, string> = {
  // ── /help ────────────────────────────────────────────────────────────────
  'help.user': `<b>Senarai Arahan:</b>

<b>AI:</b>
/search &lt;query&gt; — carian web langsung + jawapan AI
/translate &lt;lang&gt; &lt;text&gt; — contoh: /translate en hello
/summarize &lt;url&gt; — ringkasan sesuatu laman web
/explain &lt;topic&gt; — terangkan apa-aja dengan mudah
/roast &lt;topic&gt; — roast apa-aja 🔥
/roastme — hantar foto dengan kapsyen /roastme
/debate &lt;topic&gt; — AI berhujah dua pihak
/story &lt;prompt&gt; — hasilkan cerita pendek
/code &lt;description&gt; — hasilkan kod
/quote — kata-kata semangat
/news &lt;topik&gt; — berita terkini + ringkasan AI
/quiz &lt;topik&gt; — kuiz pelbagai pilihan
/model — tukar provider AI
/persona — tukar personaliti AI
/settings — papan tetapan ⚙️
/continue — sambung jawapan terakhir
/clear — bersihkan ingatan perbualan

<b>Hiburan &amp; Permainan:</b>
/joke — jenaka rawak 😄
/darkjoke — jenaka gelap 😈
/dadjoke — jenaka bapa 👨
/game — tic-tac-toe lawan bot ❌⭕
/rps &lt;rock|paper|scissors&gt; — batu gunting kertas

<b>Gambar:</b>
/imagine &lt;prompt&gt; [--anime|--realistic|--pixel|--painting|--sketch]
/sticker &lt;prompt&gt; — hasilkan sticker
🎤 mesej suara akan ditranskrip automatik

<b>Utiliti:</b>
/weather &lt;city&gt; — cuaca masa nyata
/qr &lt;text&gt; — jana kod QR
/calc &lt;expression&gt; — kalkulator
/shorten &lt;url&gt; — pendekkan URL
/currency &lt;amount&gt; &lt;from&gt; &lt;to&gt; — tukaran mata wang
/time &lt;city&gt; — masa semasa di mana-mana
/encode &lt;text&gt; — Base64 &amp; URL encode
/hash &lt;text&gt; — hash MD5 &amp; SHA256
/github &lt;query&gt; [count] — carian repo GitHub (default 10, maks 30)
/remind &lt;masa&gt; &lt;teks&gt; — contoh: /remind 30m buang sampah
/reminders — senarai &amp; batal peringatan
/lang en|ms — tukar bahasa UI

<b>Alatan Kumpulan:</b>
/afk &lt;sebab&gt; — tetapkan status AFK (balas automatik bila disebut/dibalas)
/save &lt;kunci&gt; &lt;teks&gt; — simpan nota/filter untuk sembang ini
/notes — senarai nota tersimpan
/get &lt;kunci&gt; — papar nota tersimpan
/delnote &lt;kunci&gt; — padam nota tersimpan
/filter &lt;kata kunci&gt; &lt;teks&gt; — balas automatik bila kata kunci disebut (admin kumpulan)
/filters — senarai penapis kata kunci
/delfilter &lt;kata kunci&gt; — padam penapis kata kunci
/antilink on|off — padam pautan daripada bukan admin (admin kumpulan)
/antiforward on|off — padam mesej yang diteruskan daripada bukan admin (admin kumpulan)
/cleanservice on|off — padam automatik mesej servis (admin kumpulan)
/moderation — tunjuk tetapan moderasi
/welcome on|off — togol mesej aluan (admin kumpulan)
/setwelcome &lt;teks&gt; — tetapkan teks aluan ({name} {mention} {chat} {username})
/id — tunjuk ID sembang &amp; pengguna
/info — maklumat pengguna (balas, @nama atau id)
/ping — semak sambutan bot

<b>Inline:</b>
@botname &lt;query&gt; — AI di mana-mana
@botname imagine — penjanaan gambar`,

  'help.admin': `<b>👑 Admin:</b>
/admin — permintaan menunggu
/users — senarai pengguna diluluskan
/allow &lt;id&gt; — luluskan pengguna
/revoke &lt;id&gt; — tarik akses
/ban &lt;id&gt; — sekatan kekal
/unban &lt;id&gt; — buang sekatan
/logs — log audit
/broadcast &lt;message&gt; — hantar mesej ke semua pengguna
/stats — statistik penggunaan
/maintenance on|off — kunci/buka bot`,

  // ── /start flow ──────────────────────────────────────────────────────────
  'start.welcome': `👋 Hai <b>{name}</b>!

Permintaan akses anda telah dihantar kepada admin. Anda akan dimaklumkan setelah diluluskan. ⏳`,
  'start.cooldown': `⏳ Permintaan anda masih dalam pertimbangan.

Sila tunggu {wait} sebelum memohon semula.`,
  'start.maintenance': `🔧 Sedang penyelenggaraan — sila cuba sebentar lagi.`,
  'start.banned': `🚫 Anda telah disekat daripada menggunakan bot ini.`,

  // ── Access gate ──────────────────────────────────────────────────────────
  'access.banned': `🚫 Anda telah disekat daripada menggunakan bot ini.`,
  'access.maintenance': `🔧 Sedang penyelenggaraan — sila cuba sebentar lagi.`,
  'access.denied': `⛔ Tidak dibenarkan. Hantar /start untuk memohon akses.`,

  // ── Chat ─────────────────────────────────────────────────────────────────
  'chat.unknownCommand': `❌ Arahan tidak dikenali — lihat /help.`,
  'chat.quotaReached': `⛔ Had AI harian dicapai ({limit}/hari). Cuba lagi selepas tengah malam UTC.`,

  // ── Settings panel ───────────────────────────────────────────────────────
  'settings.title': `⚙️ <b>Tetapan</b>

Tekan butang untuk mengubah tetapan bot anda.`,
  'settings.quota': `📊 {used} daripada {limit} panggilan AI digunakan hari ini`,
  'settings.quotaUnlimited': `📊 Panggilan AI tanpa had (admin)`,
  'settings.cleared': `🗑️ Ingatan perbualan telah dibersihkan.`,
  'settings.personaSet': `🎭 Persona ditetapkan kepada <b>{name}</b>`,
  'settings.modelSet': `✅ Model ditetapkan kepada <b>{name}</b>`,
  'settings.langSet': `🌐 Bahasa ditetapkan kepada <b>{name}</b>`,
  'settings.closed': `✅ Ditutup.`,
}

const DICTS: Record<Lang, Record<string, string>> = { en: EN, ms: MS }

/** All translation keys — used by tests to verify MS covers everything EN has. */
export function translationKeys(): string[] {
  return Object.keys(EN)
}

/** Keys present in English but missing from Malay (should always be empty). */
export function missingMsKeys(): string[] {
  return Object.keys(EN).filter(k => !(k in MS))
}

/** Telegram language_code → UI language (anything starting with "ms"). */
export function detectLang(languageCode?: string | null): Lang {
  return languageCode?.toLowerCase().startsWith('ms') ? 'ms' : 'en'
}

/** Translate a key; {param} placeholders are substituted. */
export function t(lang: Lang, key: string, params?: Record<string, string | number>): string {
  let text = DICTS[lang][key] ?? EN[key] ?? key
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.split(`{${name}}`).join(String(value))
    }
  }
  return text
}

// Per-user language with a short in-memory cache: it's read on every gated
// reply, and tgbot_prefs is already read for persona/model anyway.
const CACHE_TTL_MS = 60_000
const langCache = new Map<number, { lang: Lang; at: number }>()

/** Explicit /lang override → Telegram language_code → English. */
export async function getUserLang(userId: number, languageCode?: string | null): Promise<Lang> {
  const cached = langCache.get(userId)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.lang

  let lang = detectLang(languageCode)
  try {
    if (db) {
      const doc = await db.collection('tgbot_prefs').doc(String(userId)).get()
      const override = doc.data()?.lang
      if (override === 'en' || override === 'ms') lang = override
    }
  } catch {
    // fall back to the detected language
  }
  langCache.set(userId, { lang, at: Date.now() })
  return lang
}

export async function setUserLang(userId: number, lang: Lang): Promise<void> {
  langCache.set(userId, { lang, at: Date.now() })
  if (!db) return
  await db.collection('tgbot_prefs').doc(String(userId)).set({ lang }, { merge: true })
}
