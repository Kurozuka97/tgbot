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
  // ── /help menu & pages ───────────────────────────────────────────────────
  'help.menu': `📖 <b>Help Menu</b>

Choose a category:

🤖 <b>AI</b> — chat, search, translate, roast, news, quiz
🎮 <b>Fun &amp; Games</b> — jokes, tic-tac-toe, rock-paper-scissors
🎨 <b>Image</b> — generate images &amp; stickers
🛠️ <b>Utility</b> — weather, time, calculator, reminders, more
⚙️ <b>Settings</b> — model, persona, language, memory
👥 <b>Group Tools</b> — notes, filters, AFK, moderation, welcome
✨ <b>Inline</b> — use the bot in any chat

Tap a category below 👇
Or type <code>/help &lt;category&gt;</code>, e.g. <code>/help ai</code>`,
  'help.unknown': `❓ Unknown category — send /help to see the menu.`,
  'help.back': `⬅️ Back`,
  'help.close': `❌ Close`,
  'help.closed': `✅ Help closed. Send /help anytime.`,
  'help.btn.ai': `🤖 AI`,
  'help.btn.fun': `🎮 Fun & Games`,
  'help.btn.image': `🎨 Image`,
  'help.btn.utility': `🛠️ Utility`,
  'help.btn.settings': `⚙️ Settings`,
  'help.btn.groups': `👥 Groups`,
  'help.btn.inline': `✨ Inline`,
  'help.btn.admin': `👑 Admin`,

  'help.cat.ai': `🤖 <b>AI</b>

<code>/search &lt;query&gt;</code> — live web search + AI answer
<code>/translate &lt;lang&gt; &lt;text&gt;</code> — e.g. <code>/translate ms hello</code>
<code>/summarize &lt;url&gt;</code> — summarize a webpage
<code>/explain &lt;topic&gt;</code> — explain anything simply
<code>/roast &lt;topic&gt;</code> — roast anything 🔥
<code>/roastme</code> — send a photo with /roastme as the caption
<code>/debate &lt;topic&gt;</code> — AI argues both sides
<code>/story &lt;prompt&gt;</code> — generate a short story
<code>/code &lt;description&gt;</code> — generate code
<code>/quote</code> — motivational quote
<code>/news &lt;topic&gt;</code> — latest news + AI summary
<code>/quiz &lt;topic&gt;</code> — multiple-choice quiz
<code>/continue</code> — continue the last response
<code>/clear</code> — clear conversation memory`,

  'help.cat.fun': `🎮 <b>Fun &amp; Games</b>

<code>/joke</code> — random joke 😄
<code>/darkjoke</code> — dark humour 😈
<code>/dadjoke</code> — corny dad joke 👨
<code>/game</code> — tic-tac-toe vs the bot ❌⭕
<code>/rps &lt;rock|paper|scissors&gt;</code> — rock, paper, scissors`,

  'help.cat.image': `🎨 <b>Image</b>

<code>/imagine &lt;prompt&gt;</code> — generate an image
Styles: <code>--anime</code> <code>--realistic</code> <code>--pixel</code> <code>--painting</code> <code>--sketch</code>
<code>/sticker &lt;prompt&gt;</code> — generate a sticker

🎤 Voice messages are transcribed automatically.`,

  'help.cat.utility': `🛠️ <b>Utility</b>

<code>/weather &lt;city&gt;</code> — real-time weather
<code>/time &lt;city&gt;</code> — current time anywhere
<code>/calc &lt;expression&gt;</code> — calculator
<code>/qr &lt;text&gt;</code> — generate a QR code
<code>/shorten &lt;url&gt;</code> — shorten a URL
<code>/currency &lt;amount&gt; &lt;from&gt; &lt;to&gt;</code> — convert currency
<code>/encode &lt;text&gt;</code> — Base64 &amp; URL encode
<code>/hash &lt;text&gt;</code> — MD5 &amp; SHA256 hash
<code>/github &lt;query&gt; [count]</code> — search GitHub repos (default 10, max 30)
<code>/remind &lt;time&gt; &lt;text&gt;</code> — e.g. <code>/remind 30m take out the trash</code>
<code>/reminders</code> — list &amp; cancel reminders`,

  'help.cat.settings': `⚙️ <b>Settings</b>

<code>/settings</code> — open the settings panel
<code>/model</code> — fetch live models &amp; tap to pick provider/model
<code>/persona</code> — switch AI personality
<code>/lang en|ms</code> — change UI language`,

  'help.cat.groups': `👥 <b>Group Tools</b>

<b>Notes</b>
<code>/save &lt;key&gt; &lt;text&gt;</code> — save a note (or reply + <code>/save &lt;key&gt;</code>)
<code>/get &lt;key&gt;</code> — show a saved note
<code>/notes</code> — list saved notes
<code>/delnote &lt;key&gt;</code> — delete a saved note
Send <code>#key</code> anywhere in the chat to trigger a note.

<b>Keyword Filters</b> <i>(group admins)</i>
<code>/filter &lt;keyword&gt; &lt;text&gt;</code> — auto-reply when the keyword appears
<code>/filters</code> — list keyword filters
<code>/delfilter &lt;keyword&gt;</code> — delete a keyword filter

<b>AFK</b>
<code>/afk [reason]</code> — set AFK status (<code>/afk off</code> to clear)

<b>Moderation</b> <i>(group admins)</i>
<code>/antilink on|off</code> — delete links from non-admins
<code>/antiforward on|off</code> — delete forwarded messages from non-admins
<code>/cleanservice on|off</code> — auto-delete service messages
<code>/moderation</code> — show moderation settings

<b>Welcome</b> <i>(group admins)</i>
<code>/welcome on|off</code> — toggle welcome messages
<code>/setwelcome &lt;text&gt;</code> — set welcome text; placeholders: <code>{name}</code> <code>{mention}</code> <code>{username}</code> <code>{chat}</code>

<b>Info</b>
<code>/id</code> — show chat &amp; user IDs
<code>/info [@user|id]</code> — user info (or reply to a message)
<code>/ping</code> — check bot responsiveness`,

  'help.cat.inline': `✨ <b>Inline Mode</b>

Use the bot in any chat without adding it — type <code>@botname &lt;query&gt;</code>:

<code>@botname &lt;query&gt;</code> — AI answer anywhere
<code>@botname imagine &lt;prompt&gt;</code> — image prompt (uses /imagine)`,

  'help.cat.admin': `👑 <b>Admin</b>

<code>/admin</code> — pending access requests
<code>/users</code> — list approved users
<code>/allow &lt;id&gt;</code> — approve a user
<code>/revoke &lt;id&gt;</code> — remove access
<code>/ban &lt;id&gt;</code> — permanently ban a user
<code>/unban &lt;id&gt;</code> — unban a user
<code>/logs</code> — audit log
<code>/broadcast &lt;message&gt;</code> — message all users
<code>/stats</code> — usage statistics
<code>/maintenance on|off</code> — lock/unlock the bot
<code>/aistatus</code> — test every AI provider (keys, live models, errors)`,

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
  // ── /help menu & pages ───────────────────────────────────────────────────
  'help.menu': `📖 <b>Menu Bantuan</b>

Pilih kategori:

🤖 <b>AI</b> — sembang, carian, terjemah, roast, berita, kuiz
🎮 <b>Hiburan &amp; Permainan</b> — jenaka, tic-tac-toe, batu gunting kertas
🎨 <b>Gambar</b> — jana gambar &amp; stiker
🛠️ <b>Utiliti</b> — cuaca, masa, kalkulator, peringatan, lain-lain
⚙️ <b>Tetapan</b> — model, persona, bahasa, ingatan
👥 <b>Alatan Kumpulan</b> — nota, penapis, AFK, moderasi, aluan
✨ <b>Inline</b> — guna bot dalam mana-mana sembang

Tekan kategori di bawah 👇
Atau taip <code>/help &lt;kategori&gt;</code>, contohnya <code>/help ai</code>`,
  'help.unknown': `❓ Kategori tidak dikenali — hantar /help untuk melihat menu.`,
  'help.back': `⬅️ Kembali`,
  'help.close': `❌ Tutup`,
  'help.closed': `✅ Bantuan ditutup. Hantar /help bila-bila masa.`,
  'help.btn.ai': `🤖 AI`,
  'help.btn.fun': `🎮 Hiburan`,
  'help.btn.image': `🎨 Gambar`,
  'help.btn.utility': `🛠️ Utiliti`,
  'help.btn.settings': `⚙️ Tetapan`,
  'help.btn.groups': `👥 Kumpulan`,
  'help.btn.inline': `✨ Inline`,
  'help.btn.admin': `👑 Admin`,

  'help.cat.ai': `🤖 <b>AI</b>

<code>/search &lt;query&gt;</code> — carian web langsung + jawapan AI
<code>/translate &lt;lang&gt; &lt;text&gt;</code> — contoh: <code>/translate en hello</code>
<code>/summarize &lt;url&gt;</code> — ringkasan sesuatu laman web
<code>/explain &lt;topic&gt;</code> — terangkan apa-aja dengan mudah
<code>/roast &lt;topic&gt;</code> — roast apa-aja 🔥
<code>/roastme</code> — hantar foto dengan kapsyen /roastme
<code>/debate &lt;topic&gt;</code> — AI berhujah dua pihak
<code>/story &lt;prompt&gt;</code> — hasilkan cerita pendek
<code>/code &lt;description&gt;</code> — hasilkan kod
<code>/quote</code> — kata-kata semangat
<code>/news &lt;topic&gt;</code> — berita terkini + ringkasan AI
<code>/quiz &lt;topic&gt;</code> — kuiz pelbagai pilihan
<code>/continue</code> — sambung jawapan terakhir
<code>/clear</code> — bersihkan ingatan perbualan`,

  'help.cat.fun': `🎮 <b>Hiburan &amp; Permainan</b>

<code>/joke</code> — jenaka rawak 😄
<code>/darkjoke</code> — jenaka gelap 😈
<code>/dadjoke</code> — jenaka bapa 👨
<code>/game</code> — tic-tac-toe lawan bot ❌⭕
<code>/rps &lt;rock|paper|scissors&gt;</code> — batu gunting kertas`,

  'help.cat.image': `🎨 <b>Gambar</b>

<code>/imagine &lt;prompt&gt;</code> — hasilkan gambar
Gaya: <code>--anime</code> <code>--realistic</code> <code>--pixel</code> <code>--painting</code> <code>--sketch</code>
<code>/sticker &lt;prompt&gt;</code> — hasilkan stiker

🎤 Mesej suara akan ditranskrip automatik.`,

  'help.cat.utility': `🛠️ <b>Utiliti</b>

<code>/weather &lt;city&gt;</code> — cuaca masa nyata
<code>/time &lt;city&gt;</code> — masa semasa di mana-mana
<code>/calc &lt;expression&gt;</code> — kalkulator
<code>/qr &lt;text&gt;</code> — jana kod QR
<code>/shorten &lt;url&gt;</code> — pendekkan URL
<code>/currency &lt;amount&gt; &lt;from&gt; &lt;to&gt;</code> — tukaran mata wang
<code>/encode &lt;text&gt;</code> — Base64 &amp; URL encode
<code>/hash &lt;text&gt;</code> — hash MD5 &amp; SHA256
<code>/github &lt;query&gt; [count]</code> — carian repo GitHub (default 10, maks 30)
<code>/remind &lt;time&gt; &lt;text&gt;</code> — contoh: <code>/remind 30m buang sampah</code>
<code>/reminders</code> — senarai &amp; batal peringatan`,

  'help.cat.settings': `⚙️ <b>Tetapan</b>

<code>/settings</code> — buka papan tetapan
<code>/model</code> — ambil model langsung &amp; ketik untuk pilih penyedia/model
<code>/persona</code> — tukar personaliti AI
<code>/lang en|ms</code> — tukar bahasa UI`,

  'help.cat.groups': `👥 <b>Alatan Kumpulan</b>

<b>Nota</b>
<code>/save &lt;key&gt; &lt;text&gt;</code> — simpan nota (atau balas + <code>/save &lt;key&gt;</code>)
<code>/get &lt;key&gt;</code> — papar nota tersimpan
<code>/notes</code> — senarai nota tersimpan
<code>/delnote &lt;key&gt;</code> — padam nota tersimpan
Hantar <code>#key</code> di mana-mana dalam sembang untuk mencetuskan nota.

<b>Penapis Kata Kunci</b> <i>(admin kumpulan)</i>
<code>/filter &lt;keyword&gt; &lt;text&gt;</code> — balas automatik bila kata kunci muncul
<code>/filters</code> — senarai penapis kata kunci
<code>/delfilter &lt;keyword&gt;</code> — padam penapis kata kunci

<b>AFK</b>
<code>/afk [sebab]</code> — tetapkan status AFK (<code>/afk off</code> untuk buang)

<b>Moderasi</b> <i>(admin kumpulan)</i>
<code>/antilink on|off</code> — padam pautan daripada bukan admin
<code>/antiforward on|off</code> — padam mesej diteruskan daripada bukan admin
<code>/cleanservice on|off</code> — padam automatik mesej servis
<code>/moderation</code> — tunjuk tetapan moderasi

<b>Aluan</b> <i>(admin kumpulan)</i>
<code>/welcome on|off</code> — togol mesej aluan
<code>/setwelcome &lt;text&gt;</code> — tetapkan teks aluan; pemegang tempat: <code>{name}</code> <code>{mention}</code> <code>{username}</code> <code>{chat}</code>

<b>Maklumat</b>
<code>/id</code> — tunjuk ID sembang &amp; pengguna
<code>/info [@user|id]</code> — maklumat pengguna (atau balas mesej)
<code>/ping</code> — semak sambutan bot`,

  'help.cat.inline': `✨ <b>Mod Inline</b>

Guna bot dalam mana-mana sembang tanpa menambahnya — taip <code>@botname &lt;query&gt;</code>:

<code>@botname &lt;query&gt;</code> — jawapan AI di mana-mana
<code>@botname imagine &lt;prompt&gt;</code> — gesaan gambar (guna /imagine)`,

  'help.cat.admin': `👑 <b>Admin</b>

<code>/admin</code> — permintaan akses menunggu
<code>/users</code> — senarai pengguna diluluskan
<code>/allow &lt;id&gt;</code> — luluskan pengguna
<code>/revoke &lt;id&gt;</code> — tarik akses
<code>/ban &lt;id&gt;</code> — sekatan kekal
<code>/unban &lt;id&gt;</code> — buang sekatan
<code>/logs</code> — log audit
<code>/broadcast &lt;message&gt;</code> — hantar mesej ke semua pengguna
<code>/stats</code> — statistik penggunaan
<code>/maintenance on|off</code> — kunci/buka bot
<code>/aistatus</code> — uji semua penyedia AI (kunci, model langsung, ralat)`,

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
