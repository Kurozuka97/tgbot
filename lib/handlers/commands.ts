// User-facing commands. All of these MUST be registered before the catch-all
// handlers in media.ts / chat.ts — see helpers.ts for why.

import type { Bot, CallbackQueryContext, Context } from 'grammy'
import { InlineKeyboard, InputFile } from 'grammy'
import { userCommand, editOrReply, historyKey, isPrivateChat } from './helpers'
import { checkAccess, isAdmin } from '../access'
import { escapeHTML } from '../html'
import { errMsg, fetchUrl, formatDuration, parseDuration } from '../util'
import { evaluate } from 'mathjs'
import { searchRepos, formatRepo } from '../github'
import { searchWeb, formatSearchResults, fallbackPrompt } from '../search'
import {
  chat,
  getUserProvider, setUserProvider, getProviderModelList, isProviderConfigured, getZenModelList,
  MODEL_PROVIDER_ENV, type ModelProvider,
  getHistory, appendExchange, clearHistory,
  getPersona, setPersona, PERSONA_LIST,
  setPendingModelSelection, clearPendingModelSelection, getPendingModelSelection,
  generateImage,
} from '../ai'
import { addPendingUser } from '../firebase'
import { getWeather, formatWeather } from '../weather'
import { searchNews, formatHeadlineList } from '../news'
import { buildQuizPrompt, parseQuiz } from '../quiz'
import { addReminder, userReminders, cancelReminder } from '../reminders'
import { t, getUserLang, setUserLang, type Lang } from '../i18n'
import { emptyBoard, encodeBoard, decodeBoard, gameOver, botMove, applyMove, type Board } from '../games'
import { getQuotaStatus } from '../ratelimit'
import {
  normalizeNoteKey, saveNote, getNote, listNotes, deleteNote,
  setAfk, clearAfk, getAfk,
  getWelcomeConfig, setWelcomeConfig, MAX_WELCOME_LEN,
  parseFilterCommand, normalizeFilterKeyword, saveFilter, listFilters, deleteFilter,
  getGroupSettings, setGroupSetting, type GroupSettings,
} from '../grouptools'
import {
  isHelpCategory, helpMenuKeyboard, helpBackKeyboard, helpMenuText, helpPageText,
} from '../help'

// Provider labels/icons for the live model pickers.
const MODEL_PROVIDERS: Record<ModelProvider, { label: string; icon: string }> = {
  zen: { label: 'OpenCode Zen', icon: '🧠' },
  groq: { label: 'Groq', icon: '⚡' },
  mistral: { label: 'Mistral', icon: '🇫🇷' },
  openrouter: { label: 'OpenRouter', icon: '🔀' },
}

// Everything user-facing lives in lib/i18n.ts (English + Bahasa Melayu).
function formatWhen(ts: number): string {
  return new Date(ts).toLocaleString('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export function registerCommands(bot: Bot): void {
  // ─── /start — special: also the access-request entry point ─────────────────
  bot.command('start', async (ctx) => {
    const userId = ctx.from?.id ?? 0
    const username = ctx.from?.username
    const firstName = ctx.from?.first_name ?? 'Unknown'
    const languageCode = ctx.from?.language_code
    const admin = isAdmin(userId)
    const lang = await getUserLang(userId, languageCode)

    if (!admin && await checkAccess(userId) === 'banned') {
      return ctx.reply(t(lang, 'start.banned'))
    }

    const status = admin ? 'ok' : await checkAccess(userId)
    if (status === 'ok') {
      return ctx.reply(helpMenuText(lang), {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: helpMenuKeyboard(lang, admin) },
      })
    }
    if (status === 'maintenance') {
      // Previously maintenance made isAllowed() false, which dropped every
      // /start into the access-request flow and pinged the admin per user.
      return ctx.reply(t(lang, 'start.maintenance'))
    }

    const result = await addPendingUser({ userId, username, firstName, languageCode })

    if (!result.ok) {
      const wait = formatDuration(result.cooldownMs ?? 0)
      return ctx.reply(t(lang, 'start.cooldown', { wait }))
    }

    await ctx.reply(
      t(lang, 'start.welcome', { name: escapeHTML(firstName) }),
      { parse_mode: 'HTML' }
    )

    const userTag = username ? `@${username}` : firstName
    const keyboard = new InlineKeyboard()
      .text('✅ Approve', `approve:${userId}`)
      .text('❌ Reject', `reject:${userId}`)
      .row()
      .text('🚫 Ban', `ban:${userId}`)

    const adminId = Number(process.env.ADMIN_ID)
    if (Number.isFinite(adminId)) {
      try {
        await bot.api.sendMessage(
          adminId,
          `🔔 <b>New Access Request</b>\n\n` +
          `👤 Name: ${escapeHTML(userTag)}\n` +
          `🆔 ID: <code>${userId}</code>\n` +
          `🌐 Language: ${escapeHTML(languageCode ?? 'unknown')}`,
          { parse_mode: 'HTML', reply_markup: keyboard }
        )
      } catch (err) {
        console.error('[bot] failed to notify admin of access request:', err)
      }
    }
  })

  // /help stays unguarded — denied users need to see how to get access.
  // Menu with category buttons; `/help <category>` jumps straight to a page.
  bot.command('help', async (ctx) => {
    const userId = ctx.from?.id ?? 0
    const lang = await getUserLang(userId, ctx.from?.language_code)
    const admin = isAdmin(userId)
    const arg = ctx.match.trim().toLowerCase()
    if (arg) {
      if (!isHelpCategory(arg)) {
        return ctx.reply(t(lang, 'help.unknown'), { parse_mode: 'HTML' })
      }
      if (arg === 'admin' && !admin) {
        return ctx.reply('⛔ Admins only.')
      }
      return ctx.reply(helpPageText(lang, arg), {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: helpBackKeyboard(lang) },
      })
    }
    return ctx.reply(helpMenuText(lang), {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: helpMenuKeyboard(lang, admin) },
    })
  })

  // ─── /help category navigation (inline buttons) ────────────────────────────
  bot.callbackQuery('help:menu', async (ctx) => {
    const lang = await getUserLang(ctx.from.id, ctx.from.language_code)
    await ctx.answerCallbackQuery().catch(() => {})
    await ctx.editMessageText(helpMenuText(lang), {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: helpMenuKeyboard(lang, isAdmin(ctx.from.id)) },
    }).catch(() => {})
  })

  bot.callbackQuery(/^help:cat:([a-z]+)$/, async (ctx) => {
    const category = ctx.match[1]
    if (!isHelpCategory(category)) {
      return ctx.answerCallbackQuery({ text: '❌ Unknown category.', show_alert: true }).catch(() => {})
    }
    if (category === 'admin' && !isAdmin(ctx.from.id)) {
      return ctx.answerCallbackQuery({ text: '⛔ Admins only.', show_alert: true }).catch(() => {})
    }
    const lang = await getUserLang(ctx.from.id, ctx.from.language_code)
    await ctx.answerCallbackQuery().catch(() => {})
    await ctx.editMessageText(helpPageText(lang, category), {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: helpBackKeyboard(lang) },
    }).catch(() => {})
  })

  bot.callbackQuery('help:close', async (ctx) => {
    const lang = await getUserLang(ctx.from.id, ctx.from.language_code)
    await ctx.answerCallbackQuery().catch(() => {})
    // Empty inline_keyboard removes the buttons — mirror of the settings close.
    await ctx.editMessageText(t(lang, 'help.closed'), {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [] },
    }).catch(() => {})
  })

  // ─── AI commands ───────────────────────────────────────────────────────────

  userCommand(bot, 'search', { ai: true }, async (ctx, userId) => {
    const query = ctx.match.trim()
    if (!query) return ctx.reply('Usage: /search <query>')
    const msg = await ctx.reply('🔍 Searching the web...')
    let prompt: string
    try {
      const hits = await searchWeb(query)
      prompt = hits.length > 0 ? formatSearchResults(query, hits) : fallbackPrompt(query)
    } catch {
      prompt = fallbackPrompt(query)
    }
    const result = await chat(prompt, [], userId)
    await editOrReply(ctx, msg.message_id, result)
  })

  // Real data now — Open-Meteo geocoding + forecast, no AI quota consumed.
  // The previous implementation asked the LLM for "typical weather", which
  // was model knowledge: stale at best, wrong at worst.
  userCommand(bot, 'weather', { ai: false }, async (ctx) => {
    const city = ctx.match.trim()
    if (!city) return ctx.reply('Usage: /weather <city>\nExample: /weather Kuala Lumpur')
    const msg = await ctx.reply('🌤️ Checking weather...')
    try {
      const report = await getWeather(city)
      await editOrReply(ctx, msg.message_id, formatWeather(report))
    } catch (err) {
      await editOrReply(ctx, msg.message_id, `❌ ${errMsg(err)}`)
    }
  })

  userCommand(bot, 'translate', { ai: true }, async (ctx, userId) => {
    const args = ctx.match.trim()
    if (!args) return ctx.reply('Usage: /translate <lang> <text>\nExample: /translate ms Hello world')

    const spaceIdx = args.indexOf(' ')
    let lang: string, text: string
    if (spaceIdx === -1 || args.split(' ')[0].length > 5) {
      lang = 'English'; text = args
    } else {
      lang = args.slice(0, spaceIdx)
      text = args.slice(spaceIdx + 1).trim()
    }

    const langNames: Record<string, string> = {
      ms: 'Malay', zh: 'Chinese', ja: 'Japanese', ko: 'Korean',
      fr: 'French', de: 'German', ar: 'Arabic', es: 'Spanish',
      it: 'Italian', pt: 'Portuguese', ru: 'Russian', th: 'Thai',
      vi: 'Vietnamese', id: 'Indonesian', en: 'English'
    }
    const targetLang = langNames[lang.toLowerCase()] ?? lang
    const msg = await ctx.reply('🌐 Translating...')
    const result = await chat(
      `Translate the following text to ${targetLang}. Reply with only the translation, nothing else:\n\n${text}`,
      [], userId
    )
    await editOrReply(ctx, msg.message_id, `🌐 <b>${escapeHTML(targetLang)}:</b>\n${result}`)
  })

  userCommand(bot, 'summarize', { ai: true }, async (ctx, userId) => {
    const url = ctx.match.trim()
    if (!url) return ctx.reply('Usage: /summarize <url>')
    const msg = await ctx.reply('📄 Fetching and summarizing...')
    try {
      // fetchUrl validates the URL first (SSRF guard) and fetches with a timeout.
      const content = await fetchUrl(url)
      const result = await chat(
        `Summarize the following content in clear bullet points. Be concise:\n\n${content}`,
        [], userId
      )
      await editOrReply(ctx, msg.message_id, `📄 <b>Summary:</b>\n${result}`)
    } catch (err) {
      await editOrReply(ctx, msg.message_id, `❌ Failed: ${errMsg(err)}`)
    }
  })

  userCommand(bot, 'explain', { ai: true }, async (ctx, userId) => {
    const topic = ctx.match.trim()
    if (!topic) return ctx.reply('Usage: /explain <topic>')
    const msg = await ctx.reply('🧠 Thinking...')
    const result = await chat(
      `Explain "${topic}" in simple terms that anyone can understand. Be concise and use examples.`,
      [], userId
    )
    await editOrReply(ctx, msg.message_id, result)
  })

  userCommand(bot, 'roast', { ai: true }, async (ctx, userId) => {
    const topic = ctx.match.trim()
    if (!topic) return ctx.reply('Usage: /roast <topic or name>')
    const msg = await ctx.reply('🔥 Roasting...')
    const result = await chat(
      `Give a funny, savage but lighthearted roast about: "${topic}". Keep it humorous, not mean-spirited. 3-5 sentences.`,
      [], userId
    )
    await editOrReply(ctx, msg.message_id, `🔥 ${result}`)
  })

  userCommand(bot, 'quote', { ai: true }, async (ctx, userId) => {
    const msg = await ctx.reply('✨ Generating quote...')
    const result = await chat(
      'Generate one unique, powerful motivational quote. Format: "quote" — Author (or "Unknown"). Just the quote, nothing else.',
      [], userId
    )
    await editOrReply(ctx, msg.message_id, `✨ ${result}`)
  })

  userCommand(bot, 'debate', { ai: true }, async (ctx, userId) => {
    const topic = ctx.match.trim()
    if (!topic) return ctx.reply('Usage: /debate <topic>')
    const msg = await ctx.reply('⚖️ Preparing both sides...')
    const result = await chat(
      `Debate the topic: "${topic}". Present strong arguments FOR and AGAINST in a structured format. Label them clearly. Be balanced and thorough.`,
      [], userId
    )
    await editOrReply(ctx, msg.message_id, result)
  })

  userCommand(bot, 'story', { ai: true }, async (ctx, userId) => {
    const prompt = ctx.match.trim()
    if (!prompt) return ctx.reply('Usage: /story <prompt>')
    const msg = await ctx.reply('📖 Writing story...')
    const result = await chat(
      `Write a short, engaging story based on this prompt: "${prompt}". Keep it under 300 words. Make it interesting with a clear beginning, middle, and end.`,
      [], userId
    )
    await editOrReply(ctx, msg.message_id, result)
  })

  userCommand(bot, 'code', { ai: true }, async (ctx, userId) => {
    const desc = ctx.match.trim()
    if (!desc) return ctx.reply('Usage: /code <description>\nExample: /code fizzbuzz in python')
    const msg = await ctx.reply('💻 Generating code...')
    const result = await chat(
      `Generate clean, well-commented code for: "${desc}". Include a brief explanation of how it works.`,
      [], userId
    )
    await editOrReply(ctx, msg.message_id, result)
  })

  userCommand(bot, 'continue', { ai: true }, async (ctx, userId) => {
    const key = historyKey(ctx)
    const history = await getHistory(key)
    if (history.length === 0) return ctx.reply('💭 No conversation history to continue.')
    const msg = await ctx.reply('💭 Continuing...')
    const result = await chat('Continue from where you left off.', [], userId, history)
    await appendExchange(key, 'Continue from where you left off.', result)
    await editOrReply(ctx, msg.message_id, result)
  })

  // ─── Humor ─────────────────────────────────────────────────────────────────

  userCommand(bot, 'joke', { ai: true }, async (ctx, userId) => {
    const msg = await ctx.reply('😄 Generating joke...')
    const result = await chat(
      'Tell me one funny, clean, original joke. Just the joke, no intro or explanation.',
      [], userId
    )
    await editOrReply(ctx, msg.message_id, `😄 ${result}`)
  })

  userCommand(bot, 'darkjoke', { ai: true }, async (ctx, userId) => {
    const msg = await ctx.reply('😈 Generating dark joke...')
    const result = await chat(
      'Tell me one dark humour joke. Keep it edgy but not targeting real tragedies or specific groups. Just the joke, no intro.',
      [], userId
    )
    await editOrReply(ctx, msg.message_id, `😈 ${result}`)
  })

  userCommand(bot, 'dadjoke', { ai: true }, async (ctx, userId) => {
    const msg = await ctx.reply('👨 Generating dad joke...')
    const result = await chat(
      'Tell me one classic corny dad joke with a punchline. Just the joke, no intro or explanation.',
      [], userId
    )
    await editOrReply(ctx, msg.message_id, `👨 ${result}`)
  })

  // ─── Settings ──────────────────────────────────────────────────────────────

  userCommand(bot, 'persona', { ai: false }, async (ctx, userId) => {
    const arg = ctx.match.trim().toLowerCase()

    if (!arg) {
      const current = await getPersona(userId)
      const list = PERSONA_LIST.map(p => `• <code>${p}</code>`).join('\n')
      return ctx.reply(
        `🎭 <b>Persona Settings</b>\n\nCurrent: <code>${escapeHTML(current)}</code>\n\n<b>Available:</b>\n${list}\n\nUsage: /persona &lt;name&gt;`,
        { parse_mode: 'HTML' }
      )
    }

    if (!PERSONA_LIST.includes(arg)) {
      return ctx.reply(
        `❌ Unknown persona. Available: ${PERSONA_LIST.map(p => `<code>${p}</code>`).join(', ')}`,
        { parse_mode: 'HTML' }
      )
    }

    await setPersona(userId, arg)
    await ctx.reply(
      `🎭 Persona set to <b>${escapeHTML(arg)}</b>\n<i>Conversation memory was cleared so the new persona starts fresh.</i>`,
      { parse_mode: 'HTML' }
    )
  })

  userCommand(bot, 'clear', { ai: false }, async (ctx) => {
    await clearHistory(historyKey(ctx))
    await ctx.reply('🗑️ Conversation memory cleared.')
  })

  // ─── Live AI model pickers (shared by /model and /settings) ────────────────
  // Provider catalogs are fetched live with the configured API key on every
  // open; buttons carry only an index into the Firestore-stored pending list
  // (callback_data is capped at 64 bytes, model ids can be long).

  async function buildModelMenu(userId: number): Promise<{ text: string; kb: InlineKeyboard }> {
    const pref = await getUserProvider(userId)
    const cur = pref.model
      ? `${escapeHTML(pref.provider)} → <code>${escapeHTML(pref.model)}</code>`
      : `<code>${escapeHTML(pref.provider)}</code>`
    const kb = new InlineKeyboard()
    kb.text(`${pref.provider === 'auto' ? '✅ ' : ''}🔄 Auto fallback`, 'pm:auto').row()
    const btn = (p: ModelProvider) =>
      kb.text(
        `${pref.provider === p ? '✅ ' : ''}${MODEL_PROVIDERS[p].icon} ${MODEL_PROVIDERS[p].label}`,
        `pm:list:${p}`
      )
    btn('zen'); btn('groq'); kb.row()
    btn('mistral'); btn('openrouter'); kb.row()
    return {
      text: `🤖 <b>AI Model</b>\n\nCurrent: ${cur}\n\nTap a provider to load its live model list and pick a model.`,
      kb,
    }
  }

  async function buildModelList(
    userId: number,
    provider: ModelProvider,
    back: string,
  ): Promise<{ text: string; kb: InlineKeyboard }> {
    const models = await getProviderModelList(provider)
    await setPendingModelSelection(userId, provider, models)
    const meta = MODEL_PROVIDERS[provider]
    const kb = new InlineKeyboard()
    models.forEach((m, i) => {
      const label = m.length > 52 ? `${m.slice(0, 49)}…` : m
      kb.text(label, `pm:pick:${provider}:${i}`).row()
    })
    kb.text('⬅️ Back', back)
    const warn = isProviderConfigured(provider)
      ? ''
      : `\n\n⚠️ <b>${MODEL_PROVIDER_ENV[provider]}</b> is not set on the server — add it in Vercel env vars before using this provider.`
    return {
      text: `${meta.icon} <b>${meta.label}</b> — ${models.length} live model${models.length === 1 ? '' : 's'}\n\nTap a model to use it.${warn}`,
      kb,
    }
  }

  async function loadModelListInto(
    ctx: CallbackQueryContext<Context>,
    provider: ModelProvider,
    back: string,
  ): Promise<void> {
    try {
      const { text, kb } = await buildModelList(ctx.from.id, provider, back)
      await ctx.answerCallbackQuery().catch(() => {})
      await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb }).catch(() => {})
    } catch (err) {
      const plain = (err instanceof Error ? err.message : String(err)).slice(0, 170)
      await ctx.answerCallbackQuery({ text: `❌ ${plain}`, show_alert: true }).catch(() => {})
      await ctx.editMessageText(
        `${MODEL_PROVIDERS[provider].icon} <b>${MODEL_PROVIDERS[provider].label}</b>\n\n❌ Failed to load live models: ${errMsg(err)}`,
        { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text('⬅️ Back', back) }
      ).catch(() => {})
    }
  }

  userCommand(bot, 'model', { ai: false }, async (ctx, userId) => {
    const arg = ctx.match.trim().toLowerCase()

    if (!arg) {
      const { text, kb } = await buildModelMenu(userId)
      return ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb })
    }

    if (arg === 'auto') {
      await clearPendingModelSelection(userId)
      await setUserProvider(userId, 'auto')
      return ctx.reply(
        '✅ Provider set to <b>auto</b>\n🔄 Automatic fallback: Zen → Groq → Mistral → OpenRouter',
        { parse_mode: 'HTML' }
      )
    }

    if (arg === 'zen' || arg === 'groq' || arg === 'mistral' || arg === 'openrouter') {
      try {
        const { text, kb } = await buildModelList(userId, arg, 'pm:menu')
        return ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb })
      } catch (err) {
        return ctx.reply(`❌ Failed to load live models: ${errMsg(err)}`, { parse_mode: 'HTML' })
      }
    }

    return ctx.reply('❌ Invalid option. Choose: auto, zen, groq, mistral, openrouter')
  })

  bot.callbackQuery('pm:menu', async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const { text, kb } = await buildModelMenu(ctx.from.id)
    await ctx.answerCallbackQuery().catch(() => {})
    await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb }).catch(() => {})
  })

  bot.callbackQuery('pm:auto', async (ctx) => {
    if (!(await settingsGate(ctx))) return
    await clearPendingModelSelection(ctx.from.id)
    await setUserProvider(ctx.from.id, 'auto')
    await ctx.answerCallbackQuery({ text: '✅ Saved' }).catch(() => {})
    await ctx.editMessageText(
      '✅ Provider set to <b>auto</b>\n🔄 Automatic fallback: Zen → Groq → Mistral → OpenRouter',
      { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text('🔄 Change model', 'pm:menu') }
    ).catch(() => {})
  })

  bot.callbackQuery(/^pm:list:(zen|groq|mistral|openrouter)$/, async (ctx) => {
    if (!(await settingsGate(ctx))) return
    await loadModelListInto(ctx, ctx.match[1] as ModelProvider, 'pm:menu')
  })

  bot.callbackQuery(/^pm:pick:(zen|groq|mistral|openrouter):(\d+)$/, async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const provider = ctx.match[1] as ModelProvider
    const idx = Number(ctx.match[2])
    const pending = await getPendingModelSelection(ctx.from.id)
    const model = pending && pending.provider === provider ? pending.models?.[idx] : undefined
    if (!pending || pending.provider !== provider || typeof model !== 'string') {
      await ctx.answerCallbackQuery({ text: '⌛ List expired — reopen /model.', show_alert: true }).catch(() => {})
      return
    }
    const meta = MODEL_PROVIDERS[provider] ?? { icon: '🤖', label: String(provider) }
    await clearPendingModelSelection(ctx.from.id)
    await setUserProvider(ctx.from.id, provider, model)
    await ctx.answerCallbackQuery({ text: '✅ Selected' }).catch(() => {})
    await ctx.editMessageText(
      `✅ Provider set to <b>${escapeHTML(String(provider))}</b>\n\n${meta.icon} <code>${escapeHTML(model)}</code>\n\nAll messages will use this model now.`,
      { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text('🔄 Change model', 'pm:menu') }
    ).catch(() => {})
  })

  // Legacy zen:<model> buttons from older /model zen messages.
  bot.callbackQuery(/^zen:(.+)$/, async (ctx) => {
    const userId = ctx.from?.id ?? 0
    const model = ctx.match[1]
    if (!isAdmin(userId) && await checkAccess(userId) !== 'ok') {
      return ctx.answerCallbackQuery({ text: '🚫 No access.', show_alert: true }).catch(() => {})
    }
    const models = await getZenModelList()
    if (!models.includes(model)) {
      return ctx.answerCallbackQuery({ text: '❌ Model no longer available.', show_alert: true }).catch(() => {})
    }
    await clearPendingModelSelection(userId)
    await setUserProvider(userId, 'zen', model)
    await ctx.answerCallbackQuery({ text: '✅ Selected' }).catch(() => {})
    await ctx.editMessageText(
      `✅ Provider set to <b>zen</b> → <code>${escapeHTML(model)}</code>`,
      { parse_mode: 'HTML' }
    ).catch(() => {})
  })

  // ─── Image generation ──────────────────────────────────────────────────────

  userCommand(bot, 'sticker', { ai: false }, async (ctx) => {
    const prompt = ctx.match.trim()
    if (!prompt) return ctx.reply('Usage: /sticker <prompt>')
    try {
      const stickerPrompt = `${prompt}, sticker art style, bold outlines, vibrant colors, white background, cute kawaii style`
      const { buffer } = await generateImage(stickerPrompt, { resolution: '512' })
      await ctx.replyWithPhoto(new InputFile(buffer, 'sticker.jpg'), { caption: `🎭 ${prompt}` })
    } catch (err) {
      await ctx.reply(`❌ Failed: ${errMsg(err)}`, { parse_mode: 'HTML' })
    }
  })

  userCommand(bot, 'imagine', { ai: false }, async (ctx) => {
    let prompt = ctx.match.trim()
    if (!prompt) return ctx.reply('Usage: /imagine <prompt> [--anime|--realistic|--pixel|--painting|--sketch]')

    const styleMap: Record<string, string> = {
      '--anime': 'anime art style, cel shaded, vibrant',
      '--realistic': 'photorealistic, 8k, hyperdetailed, cinematic lighting',
      '--pixel': 'pixel art, 16-bit retro game style',
      '--painting': 'oil painting, classical art style, brushstrokes visible',
      '--sketch': 'pencil sketch, hand drawn, black and white'
    }

    let styleLabel = ''
    let style = ''
    for (const [flag, s] of Object.entries(styleMap)) {
      if (prompt.includes(flag)) {
        prompt = prompt.replace(flag, '')
        style = s
        styleLabel = ` (${flag.replace('--', '')})`
        break
      }
    }
    // Flag removal can leave stray commas/spacing — "/imagine --anime" would
    // otherwise become ", anime art style…". Keep legitimate internal commas
    // ("/imagine cat, wearing hat") intact.
    prompt = prompt
      .replace(/^[\s,]+/, '')
      .replace(/[\s,]+$/, '')
      .replace(/,{2,}/g, ',')
      .replace(/\s{2,}/g, ' ')
      .trim()
    const displayPrompt = prompt
    if (style) prompt = prompt ? `${prompt}, ${style}` : style

    const msg = await ctx.reply('🎨 Generating image...')
    try {
      const { buffer } = await generateImage(prompt)
      await ctx.api.deleteMessage(ctx.chat.id, msg.message_id).catch(() => {})
      await ctx.replyWithPhoto(new InputFile(buffer, 'image.jpg'), {
        caption: `🎨 ${displayPrompt || style}${styleLabel}`
      })
    } catch (err) {
      // The loading message may already be deleted — nested catch so the
      // failure to edit it doesn't swallow the real error message.
      try {
        await ctx.api.editMessageText(ctx.chat.id, msg.message_id, `❌ Failed: ${errMsg(err)}`, { parse_mode: 'HTML' })
      } catch {
        await ctx.reply(`❌ Failed: ${errMsg(err)}`, { parse_mode: 'HTML' })
      }
    }
  })

  // /roastme as a text command can't carry a photo (and grammY doesn't match
  // commands in captions), so it just points at the working flow — the actual
  // roast happens in the photo handler when the caption is "/roastme".
  userCommand(bot, 'roastme', { ai: false }, async (ctx) => {
    return ctx.reply('📸 Send a photo with the caption /roastme to get roasted!')
  })

  // ─── Utility ───────────────────────────────────────────────────────────────

  userCommand(bot, 'qr', { ai: false }, async (ctx) => {
    const text = ctx.match.trim()
    if (!text) return ctx.reply('Usage: /qr <text or url>')
    const msg = await ctx.reply('📱 Generating QR code...')
    try {
      const url = `https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(text)}`
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
      if (!res.ok) throw new Error('Failed to generate QR')
      const buffer = Buffer.from(await res.arrayBuffer())
      await ctx.api.deleteMessage(ctx.chat.id, msg.message_id)
      await ctx.replyWithPhoto(new InputFile(buffer, 'qr.png'), { caption: `📱 QR Code for: ${text}` })
    } catch (err) {
      try {
        await ctx.api.editMessageText(ctx.chat.id, msg.message_id, `❌ Failed: ${errMsg(err)}`, { parse_mode: 'HTML' })
      } catch {
        await ctx.reply(`❌ Failed: ${errMsg(err)}`, { parse_mode: 'HTML' })
      }
    }
  })

  userCommand(bot, 'calc', { ai: false }, async (ctx) => {
    const expr = ctx.match.trim()
    if (!expr) return ctx.reply('Usage: /calc <expression>\nExample: /calc 2 + 2 * 10')
    try {
      const result = evaluate(expr)
      await ctx.reply(
        `🧮 <code>${escapeHTML(expr)}</code> = <b>${escapeHTML(result)}</b>`,
        { parse_mode: 'HTML' }
      )
    } catch {
      await ctx.reply('❌ Invalid expression. Example: /calc 100 * 1.06')
    }
  })

  userCommand(bot, 'shorten', { ai: false }, async (ctx) => {
    const url = ctx.match.trim()
    if (!url) return ctx.reply('Usage: /shorten <url>')
    const msg = await ctx.reply('🔗 Shortening...')
    try {
      const res = await fetch(
        `https://tinyurl.com/api-create.php?url=${encodeURIComponent(url)}`,
        { signal: AbortSignal.timeout(10_000) }
      )
      if (!res.ok) throw new Error('TinyURL failed')
      const short = (await res.text()).trim()
      await editOrReply(ctx, msg.message_id, `🔗 ${escapeHTML(short)}`)
    } catch (err) {
      await editOrReply(ctx, msg.message_id, `❌ Failed: ${errMsg(err)}`)
    }
  })

  userCommand(bot, 'currency', { ai: false }, async (ctx) => {
    const args = ctx.match.trim().split(/\s+/)
    if (args.length < 3) return ctx.reply('Usage: /currency <amount> <from> <to>\nExample: /currency 100 USD MYR')
    const [amountRaw, from, to] = args
    const amount = Number.parseFloat(amountRaw)
    if (!Number.isFinite(amount)) return ctx.reply('❌ Invalid amount. Example: /currency 100 USD MYR')

    const msg = await ctx.reply('💱 Converting...')
    try {
      const res = await fetch(
        `https://open.er-api.com/v6/latest/${encodeURIComponent(from.toUpperCase())}`,
        { signal: AbortSignal.timeout(10_000) }
      )
      if (!res.ok) throw new Error('API failed')
      const data = await res.json()
      const rate = data.rates?.[to.toUpperCase()]
      if (!rate) throw new Error(`Unknown currency: ${to.toUpperCase()}`)
      const result = (amount * rate).toFixed(2)
      await editOrReply(ctx, msg.message_id,
        `💱 <b>${escapeHTML(amountRaw)} ${escapeHTML(from.toUpperCase())}</b> = <b>${result} ${escapeHTML(to.toUpperCase())}</b>\n` +
        `<i>Rate: 1 ${escapeHTML(from.toUpperCase())} = ${rate} ${escapeHTML(to.toUpperCase())}</i>`
      )
    } catch (err) {
      await editOrReply(ctx, msg.message_id, `❌ Failed: ${errMsg(err)}`)
    }
  })

  // No external API: IANA timezone data ships with Node via Intl.
  userCommand(bot, 'time', { ai: false }, async (ctx) => {
    const city = ctx.match.trim()
    if (!city) return ctx.reply('Usage: /time <city>\nExample: /time Tokyo')
    try {
      const zones: string[] = (Intl as any).supportedValuesOf('timeZone')
      const needle = city.toLowerCase().replace(/\s+/g, '_')
      const match =
        zones.find(z => z.split('/').pop()?.toLowerCase() === needle) ??
        zones.find(z => z.toLowerCase().includes(needle))
      if (!match) return ctx.reply(`❌ Unknown city/timezone: ${escapeHTML(city)}`, { parse_mode: 'HTML' })
      const now = new Date()
      const formatted = now.toLocaleString('en-MY', { timeZone: match, dateStyle: 'full', timeStyle: 'short' })
      await ctx.reply(`🕐 <b>${escapeHTML(match)}</b>\n${escapeHTML(formatted)}`, { parse_mode: 'HTML' })
    } catch (err) {
      await ctx.reply(`❌ Failed: ${errMsg(err)}`, { parse_mode: 'HTML' })
    }
  })

  userCommand(bot, 'encode', { ai: false }, async (ctx) => {
    const input = ctx.match.trim()
    if (!input) return ctx.reply('Usage: /encode <text>')
    const b64 = Buffer.from(input).toString('base64')
    const url = encodeURIComponent(input)
    await ctx.reply(
      `🔐 <b>Encoded:</b>\n\n<b>Base64:</b>\n<code>${escapeHTML(b64)}</code>\n\n<b>URL:</b>\n<code>${escapeHTML(url)}</code>`,
      { parse_mode: 'HTML' }
    )
  })

  userCommand(bot, 'hash', { ai: false }, async (ctx) => {
    const input = ctx.match.trim()
    if (!input) return ctx.reply('Usage: /hash <text>')
    const { createHash } = await import('crypto')
    const md5 = createHash('md5').update(input).digest('hex')
    const sha256 = createHash('sha256').update(input).digest('hex')
    await ctx.reply(
      `#️⃣ <b>Hashes:</b>\n\n<b>MD5:</b>\n<code>${md5}</code>\n\n<b>SHA256:</b>\n<code>${sha256}</code>`,
      { parse_mode: 'HTML' }
    )
  })

  userCommand(bot, 'github', { ai: false }, async (ctx) => {
    const raw = ctx.match.trim()
    if (!raw) return ctx.reply(
      'Usage: /github <query> [count]\nExample: /github music player cli 15\n' +
      '(count defaults to 10, max 30 — the search itself always covers all of GitHub, this just controls how many results get shown)'
    )

    // Optional trailing number sets how many results to show, e.g. "music player 15".
    const tokens = raw.split(/\s+/)
    const last = tokens[tokens.length - 1]
    let count = 10
    let query = raw
    if (/^\d+$/.test(last) && tokens.length > 1) {
      count = Math.min(30, Math.max(1, parseInt(last, 10)))
      query = tokens.slice(0, -1).join(' ')
    }

    const msg = await ctx.reply('🔍 Searching GitHub...')
    try {
      const repos = await searchRepos(query, count)
      if (repos.length === 0) {
        return editOrReply(ctx, msg.message_id, `❌ No repos found for: ${escapeHTML(query)}`)
      }
      const body = repos.map(formatRepo).join('\n\n')
      await editOrReply(ctx, msg.message_id,
        `🐙 <b>GitHub results for "${escapeHTML(query)}" (${repos.length}):</b>\n\n${body}`
      )
    } catch (err) {
      await editOrReply(ctx, msg.message_id, `❌ Failed: ${errMsg(err)}`)
    }
  })

  // ─── News (Google News RSS + AI summary) ───────────────────────────────────

  userCommand(bot, 'news', { ai: true }, async (ctx, userId) => {
    const query = ctx.match.trim()
    if (!query) return ctx.reply('Usage: /news <topic>\nExample: /news malaysia economy')
    const msg = await ctx.reply('📰 Fetching news...')
    try {
      const items = await searchNews(query)
      if (items.length === 0) {
        return editOrReply(ctx, msg.message_id, `❌ No news found for: ${escapeHTML(query)}`)
      }
      const headlines = formatHeadlineList(query, items)
      const result = await chat(
        `Here are today's top news headlines about "${query}" (titles and links are already HTML-escaped):\n\n${headlines}\n\n` +
        `Write a brief, neutral summary of the situation based ONLY on these headlines — 2-4 short bullets. ` +
        `Keep the existing <a href="..."> links exactly as they are. If the headlines look old or irrelevant, say so in one line.`,
        [], userId
      )
      // Provider failure strings start with ❌ — fall back to the raw list
      // instead of showing the user an error when the headlines are fine.
      if (result.startsWith('❌')) {
        return editOrReply(ctx, msg.message_id, headlines)
      }
      await editOrReply(ctx, msg.message_id, `📰 <b>News: ${escapeHTML(query)}</b>\n\n${result}`)
    } catch (err) {
      await editOrReply(ctx, msg.message_id, `❌ Failed: ${errMsg(err)}`)
    }
  })

  // ─── Quiz (AI-generated Telegram poll) ─────────────────────────────────────

  userCommand(bot, 'quiz', { ai: true }, async (ctx, userId) => {
    const topic = ctx.match.trim()
    if (!topic) return ctx.reply('Usage: /quiz <topic>\nExample: /quiz world capitals')
    const msg = await ctx.reply('🧠 Creating quiz...')
    try {
      const raw = await chat(buildQuizPrompt(topic), [], userId)
      const quiz = parseQuiz(raw)
      if (!quiz) {
        return editOrReply(ctx, msg.message_id, '❌ Couldn\'t build a quiz — try again or pick another topic.')
      }
      await ctx.api.deleteMessage(ctx.chat.id, msg.message_id).catch(() => {})
      await ctx.replyWithPoll(quiz.question, quiz.options, {
        type: 'quiz',
        is_anonymous: false,
        // Bot API 9.6 renamed correct_option_id → correct_option_ids (a list).
        correct_option_ids: [quiz.answer],
        ...(quiz.explanation ? { explanation: quiz.explanation } : {}),
      })
    } catch (err) {
      await editOrReply(ctx, msg.message_id, `❌ Failed: ${errMsg(err)}`)
    }
  })

  // ─── Reminders ─────────────────────────────────────────────────────────────

  userCommand(bot, 'remind', { ai: false }, async (ctx, userId) => {
    const raw = ctx.match.trim()
    const m = raw.match(/^(\S+)\s+([\s\S]+)$/)
    if (!m) {
      return ctx.reply(
        'Usage: /remind <time> <text>\n' +
        'Example: /remind 30m Take out the trash\n\n' +
        'Formats: 45s, 10m, 2h, 1d, 1h30m (max 30 days)'
      )
    }
    const ms = parseDuration(m[1])
    if (ms === null) {
      return ctx.reply('❌ Invalid time. Use formats like 45s, 10m, 2h, 1d, 1h30m.')
    }
    if (ms > 30 * 86_400_000) return ctx.reply('❌ Maximum reminder lead time is 30 days.')

    try {
      await addReminder({ userId, chatId: ctx.chat.id, text: m[2], dueAt: Date.now() + ms })
      await ctx.reply(
        `⏰ <b>Reminder set</b> — ${escapeHTML(formatWhen(Date.now() + ms))}\n\n${escapeHTML(m[2])}`,
        { parse_mode: 'HTML' }
      )
    } catch (err) {
      await ctx.reply(`❌ Failed: ${errMsg(err)}`, { parse_mode: 'HTML' })
    }
  })

  userCommand(bot, 'reminders', { ai: false }, async (ctx, userId) => {
    const list = await userReminders(userId)
    if (list.length === 0) return ctx.reply('⏰ No upcoming reminders.')

    const lines = list.map((r, i) =>
      `${i + 1}. ${escapeHTML(r.text)}\n   <i>${escapeHTML(formatWhen(r.dueAt))}</i>`
    )
    const kb = new InlineKeyboard()
    for (const r of list) {
      kb.text(`❌ ${r.text.slice(0, 30)}`, `rc:${r.id}`).row()
    }
    return ctx.reply(
      `⏰ <b>Upcoming reminders:</b>\n\n${lines.join('\n\n')}`,
      { parse_mode: 'HTML', reply_markup: kb }
    )
  })

  bot.callbackQuery(/^rc:(\w+)$/, async (ctx) => {
    const userId = ctx.from?.id ?? 0
    if (!isAdmin(userId) && await checkAccess(userId) !== 'ok') {
      return ctx.answerCallbackQuery({ text: '🚫 No access.', show_alert: true })
    }
    const cancelled = await cancelReminder(userId, ctx.match[1])
    await ctx.answerCallbackQuery({
      text: cancelled ? '❌ Reminder cancelled.' : '⚠️ Reminder not found.',
    }).catch(() => {})
    if (cancelled) {
      await ctx.editMessageText('❌ Reminder cancelled.').catch(() => {})
    }
  })

  // ─── Games ─────────────────────────────────────────────────────────────────

  const GAME_MARKS = ['⬜', '❌', '⭕']

  function boardKeyboard(board: Board): InlineKeyboard {
    // Game over → single button; a stale square click just gets an alert.
    if (gameOver(board) !== null) {
      return new InlineKeyboard().text('🔄 New game', `ttt:${encodeBoard(board)}:9`)
    }
    const kb = new InlineKeyboard()
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const i = row * 3 + col
        kb.text(GAME_MARKS[board[i]], `ttt:${encodeBoard(board)}:${i}`)
      }
      kb.row()
    }
    return kb
  }

  function gameStatus(board: Board): string {
    const result = gameOver(board)
    if (result === 1) return '❌ <b>You win!</b> Well played.'
    if (result === 2) return '⭕ <b>I win!</b> Better luck next time.'
    if (result === 'draw') return "🤝 It's a draw."
    return 'Your move — tap a square. (You are ❌, I am ⭕)'
  }

  userCommand(bot, 'game', { ai: false }, async (ctx) => {
    const board = emptyBoard()
    return ctx.reply(
      `🎮 <b>Tic-Tac-Toe</b>\n\n${gameStatus(board)}`,
      { parse_mode: 'HTML', reply_markup: boardKeyboard(board) }
    )
  })

  // Board state rides inside the callback data — no server-side game state,
  // so it survives serverless cold starts (see lib/games.ts).
  bot.callbackQuery(/^ttt:([012]{9}):(\d)$/, async (ctx) => {
    const userId = ctx.from?.id ?? 0
    if (!isAdmin(userId) && await checkAccess(userId) !== 'ok') {
      return ctx.answerCallbackQuery({ text: '🚫 No access.', show_alert: true })
    }
    const board = decodeBoard(ctx.match[1])
    const idx = Number(ctx.match[2])
    if (!board) return ctx.answerCallbackQuery({ text: '❌ Invalid board.', show_alert: true })

    // "New game" button.
    if (idx === 9) {
      const fresh = emptyBoard()
      await ctx.answerCallbackQuery().catch(() => {})
      return ctx.editMessageText(
        `🎮 <b>Tic-Tac-Toe</b>\n\n${gameStatus(fresh)}`,
        { parse_mode: 'HTML', reply_markup: boardKeyboard(fresh) }
      ).catch(() => {})
    }

    if (gameOver(board) !== null) {
      return ctx.answerCallbackQuery({ text: '🏁 Game over — tap New game.', show_alert: false })
    }

    const afterHuman = applyMove(board, idx, 1)
    if (!afterHuman) {
      return ctx.answerCallbackQuery({ text: '⛔ That square is taken.', show_alert: false })
    }

    // The human might have just won (or drawn) — only then skip the bot move.
    let finalBoard = afterHuman
    if (gameOver(finalBoard) === null) {
      finalBoard = applyMove(finalBoard, botMove(finalBoard), 2) ?? finalBoard
    }

    await ctx.answerCallbackQuery().catch(() => {})
    await ctx.editMessageText(
      `🎮 <b>Tic-Tac-Toe</b>\n\n${gameStatus(finalBoard)}`,
      { parse_mode: 'HTML', reply_markup: boardKeyboard(finalBoard) }
    ).catch(() => {})
  })

  userCommand(bot, 'rps', { ai: false }, async (ctx) => {
    const EMOJI: Record<string, string> = { rock: '🪨', paper: '📄', scissors: '✂️' }
    // Malay aliases so /rps gunting works too.
    const ALIASES: Record<string, string> = {
      batu: 'rock', kertas: 'paper', gunting: 'scissors',
      r: 'rock', p: 'paper', s: 'scissors',
    }
    const raw = ctx.match.trim().toLowerCase()
    const you = EMOJI[raw] ? raw : ALIASES[raw]
    if (!you) return ctx.reply('Usage: /rps <rock|paper|scissors>\nAliases: batu, kertas, gunting')

    const options = Object.keys(EMOJI)
    const me = options[Math.floor(Math.random() * options.length)]

    let outcome: string
    if (you === me) {
      outcome = "🤝 It's a draw!"
    } else if (
      (you === 'rock' && me === 'scissors') ||
      (you === 'paper' && me === 'rock') ||
      (you === 'scissors' && me === 'paper')
    ) {
      outcome = '🎉 You win!'
    } else {
      outcome = '😅 I win!'
    }
    return ctx.reply(`You: ${EMOJI[you]} vs Me: ${EMOJI[me]}\n\n${outcome}`)
  })

  // ─── Language ──────────────────────────────────────────────────────────────

  userCommand(bot, 'lang', { ai: false }, async (ctx, userId) => {
    const arg = ctx.match.trim().toLowerCase()
    if (!arg) {
      const current = await getUserLang(userId, ctx.from?.language_code)
      return ctx.reply(
        `🌐 Current language: <b>${current === 'ms' ? 'Bahasa Melayu' : 'English'}</b>\n\nUsage: /lang en | /lang ms`,
        { parse_mode: 'HTML' }
      )
    }
    if (arg !== 'en' && arg !== 'ms') return ctx.reply('❌ Choose: /lang en or /lang ms')
    await setUserLang(userId, arg)
    return ctx.reply(
      t(arg, 'settings.langSet', { name: arg === 'ms' ? 'Bahasa Melayu' : 'English' }),
      { parse_mode: 'HTML' }
    )
  })

  // ─── Settings panel ────────────────────────────────────────────────────────

  function settingsKeyboard(): InlineKeyboard {
    return new InlineKeyboard()
      .text('🎭 Persona', 'st:persona')
      .text('🤖 Model', 'st:model')
      .row()
      .text('📊 Quota', 'st:quota')
      .text('🗑️ Clear memory', 'st:clear')
      .row()
      .text('🌐 Language', 'st:lang')
      .text('❌ Close', 'st:close')
  }

  // Shared gate for every settings callback: same access rules as commands.
  // Replies with the denial and returns false when access is missing.
  async function settingsGate(ctx: CallbackQueryContext<Context>): Promise<boolean> {
    const userId = ctx.from.id
    if (!isAdmin(userId) && await checkAccess(userId) !== 'ok') {
      await ctx.answerCallbackQuery({ text: '🚫 No access.', show_alert: true }).catch(() => {})
      return false
    }
    return true
  }

  userCommand(bot, 'settings', { ai: false }, async (ctx, userId) => {
    const lang = await getUserLang(userId, ctx.from?.language_code)
    return ctx.reply(t(lang, 'settings.title'), {
      parse_mode: 'HTML',
      reply_markup: settingsKeyboard(),
    })
  })

  bot.callbackQuery('st:main', async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const lang = await getUserLang(ctx.from.id, ctx.from.language_code)
    await ctx.answerCallbackQuery().catch(() => {})
    await ctx.editMessageText(t(lang, 'settings.title'), {
      parse_mode: 'HTML',
      reply_markup: settingsKeyboard(),
    }).catch(() => {})
  })

  bot.callbackQuery('st:persona', async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const current = await getPersona(ctx.from.id)
    const kb = new InlineKeyboard()
    for (const p of PERSONA_LIST) {
      kb.text(`${p === current ? '✅ ' : ''}${p}`, `st:p:${p}`).row()
    }
    kb.text('⬅️ Back', 'st:main')
    await ctx.answerCallbackQuery().catch(() => {})
    await ctx.editMessageText(
      `🎭 <b>Persona</b>\n\nCurrent: <code>${escapeHTML(current)}</code>\nPick a persona:`,
      { parse_mode: 'HTML', reply_markup: kb }
    ).catch(() => {})
  })

  bot.callbackQuery(/^st:p:([a-z0-9_]+)$/, async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const persona = ctx.match[1]
    if (!PERSONA_LIST.includes(persona)) {
      return ctx.answerCallbackQuery({ text: '❌ Unknown persona.', show_alert: true })
    }
    await setPersona(ctx.from.id, persona)
    const lang = await getUserLang(ctx.from.id, ctx.from.language_code)
    await ctx.answerCallbackQuery({ text: '✅ Saved' }).catch(() => {})
    await ctx.editMessageText(t(lang, 'settings.personaSet', { name: persona }), {
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().text('⬅️ Back', 'st:main'),
    }).catch(() => {})
  })

  bot.callbackQuery('st:model', async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const kb = new InlineKeyboard()
      .text('🔄 auto (recommended)', 'st:m:auto')
      .row()
      .text('🧠 zen…', 'st:m:zen')
      .text('⚡ groq…', 'st:m:groq')
      .row()
      .text('🇫🇷 mistral…', 'st:m:mistral')
      .text('🔀 openrouter…', 'st:m:openrouter')
      .row()
      .text('⬅️ Back', 'st:main')
    await ctx.answerCallbackQuery().catch(() => {})
    await ctx.editMessageText('🤖 <b>AI Model</b>\n\nPick a provider — its live model list opens next:', {
      parse_mode: 'HTML',
      reply_markup: kb,
    }).catch(() => {})
  })

  async function setModelFromPanel(ctx: CallbackQueryContext<Context>, provider: string, label: string): Promise<void> {
    await clearPendingModelSelection(ctx.from.id)
    await setUserProvider(ctx.from.id, provider)
    const lang = await getUserLang(ctx.from.id, ctx.from.language_code)
    await ctx.answerCallbackQuery({ text: '✅ Saved' }).catch(() => {})
    await ctx.editMessageText(t(lang, 'settings.modelSet', { name: label }), {
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().text('⬅️ Back', 'st:model'),
    }).catch(() => {})
  }

  bot.callbackQuery('st:m:auto', async (ctx) => {
    if (!(await settingsGate(ctx))) return
    await setModelFromPanel(ctx, 'auto', 'auto')
  })

  bot.callbackQuery(/^st:m:(zen|groq|mistral|openrouter)$/, async (ctx) => {
    if (!(await settingsGate(ctx))) return
    await loadModelListInto(ctx, ctx.match[1] as ModelProvider, 'st:model')
  })

  bot.callbackQuery('st:quota', async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const lang = await getUserLang(ctx.from.id, ctx.from.language_code)
    const status = await getQuotaStatus(ctx.from.id)
    const text = status.unlimited
      ? t(lang, 'settings.quotaUnlimited')
      : t(lang, 'settings.quota', { used: status.used, limit: status.limit })
    await ctx.answerCallbackQuery({ text }).catch(() => {})
  })

  bot.callbackQuery('st:clear', async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const lang = await getUserLang(ctx.from.id, ctx.from.language_code)
    await clearHistory(historyKey(ctx))
    await ctx.answerCallbackQuery({ text: t(lang, 'settings.cleared') }).catch(() => {})
  })

  bot.callbackQuery('st:lang', async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const kb = new InlineKeyboard()
      .text('🇬🇧 English', 'st:l:en')
      .text('🇲🇾 Bahasa Melayu', 'st:l:ms')
      .row()
      .text('⬅️ Back', 'st:main')
    await ctx.answerCallbackQuery().catch(() => {})
    await ctx.editMessageText('🌐 <b>Language</b>\n\nPilih bahasa / Choose a language:', {
      parse_mode: 'HTML',
      reply_markup: kb,
    }).catch(() => {})
  })

  bot.callbackQuery(/^st:l:(en|ms)$/, async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const chosen = ctx.match[1] as Lang
    await setUserLang(ctx.from.id, chosen)
    const name = chosen === 'ms' ? 'Bahasa Melayu' : 'English'
    await ctx.answerCallbackQuery({ text: '✅ Saved' }).catch(() => {})
    await ctx.editMessageText(t(chosen, 'settings.langSet', { name }), {
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().text('⬅️ Back', 'st:main'),
    }).catch(() => {})
  })

  bot.callbackQuery('st:close', async (ctx) => {
    if (!(await settingsGate(ctx))) return
    const lang = await getUserLang(ctx.from.id, ctx.from.language_code)
    await ctx.answerCallbackQuery().catch(() => {})
    // Empty inline_keyboard removes the buttons from the message.
    await ctx.editMessageText(t(lang, 'settings.closed'), {
      reply_markup: { inline_keyboard: [] },
    }).catch(() => {})
  })

  // ─── Group tools (Ultroid-inspired: AFK, notes/filters, welcome) ──────────

  userCommand(bot, 'afk', { ai: false }, async (ctx, userId) => {
    const arg = ctx.match.trim()
    if (arg.toLowerCase() === 'off' || arg.toLowerCase() === 'back') {
      const was = await clearAfk(userId)
      return ctx.reply(was ? '✅ AFK cleared — welcome back!' : 'ℹ️ You are not AFK.')
    }
    try {
      const state = await setAfk(userId, ctx.from?.username, arg)
      return ctx.reply(
        `💤 <b>AFK set</b>${state.reason ? `\n💬 ${escapeHTML(state.reason)}` : ''}\n\n` +
        `Anyone who @mentions you or replies to your messages in this group will be told you're away. ` +
        `Send any message or /afk off to clear it.`,
        { parse_mode: 'HTML' }
      )
    } catch (err) {
      return ctx.reply(`❌ Failed: ${errMsg(err)}`)
    }
  })

  userCommand(bot, 'save', { ai: false }, async (ctx) => {
    // Inline: /save <key> <text>   Reply: reply to a message with /save <key>
    const raw = ctx.match.trim()
    const m = raw.match(/^(\S+)(?:\s+([\s\S]+))?$/)
    if (!m) {
      return ctx.reply(
        'Usage: /save <key> <text> — or reply to a message with /save <key>\n' +
        'Example: /save rules Be nice to everyone'
      )
    }
    const key = normalizeNoteKey(m[1])
    if (!key) {
      return ctx.reply('❌ Invalid key. Use 1–32 characters: letters, numbers, _ or -.')
    }
    const replied = ctx.message?.reply_to_message
    const repliedText = replied?.text ?? replied?.caption ?? ''
    const text = (m[2] ?? repliedText).trim()
    if (!text) return ctx.reply('❌ Nothing to save — add text or reply to a message.')
    const saved = await saveNote(ctx.chat.id, key, text, ctx.from?.id ?? 0)
    if (!saved) return ctx.reply('❌ Could not save the note (storage unavailable).')
    return ctx.reply(
      `✅ Saved note <code>#${escapeHTML(key)}</code> for this chat.\n\n` +
      `Trigger it by sending <code>#${escapeHTML(key)}</code> anywhere in this chat.`,
      { parse_mode: 'HTML' }
    )
  })

  userCommand(bot, 'get', { ai: false }, async (ctx) => {
    const key = normalizeNoteKey(ctx.match.trim())
    if (!key) return ctx.reply('Usage: /get <key>\nExample: /get rules')
    const note = await getNote(ctx.chat.id, key)
    if (!note) {
      return ctx.reply(`❌ No note named <code>#${escapeHTML(key)}</code> in this chat.`, { parse_mode: 'HTML' })
    }
    return ctx.reply(
      `<b>#${escapeHTML(note.key)}</b>\n\n${escapeHTML(note.text)}`,
      { parse_mode: 'HTML', link_preview_options: { is_disabled: true } }
    )
  })

  userCommand(bot, 'notes', { ai: false }, async (ctx) => {
    const list = await listNotes(ctx.chat.id)
    if (list.length === 0) {
      return ctx.reply('📝 No saved notes in this chat. Save one with /save <key> <text>.')
    }
    const lines = list.map(n => `• <code>#${escapeHTML(n.key)}</code>`)
    return ctx.reply(`📝 <b>Saved notes in this chat:</b>\n\n${lines.join('\n')}`, { parse_mode: 'HTML' })
  })

  userCommand(bot, 'delnote', { ai: false }, async (ctx) => {
    const key = normalizeNoteKey(ctx.match.trim())
    if (!key) return ctx.reply('Usage: /delnote <key>')
    const removed = await deleteNote(ctx.chat.id, key)
    return ctx.reply(
      removed
        ? `✅ Deleted note <code>#${escapeHTML(key)}</code>.`
        : `❌ No note named <code>#${escapeHTML(key)}</code> in this chat.`,
      { parse_mode: 'HTML' }
    )
  })

  // Group-admin (or bot-admin) check for per-group settings.
  async function isGroupAdminOrAdmin(ctx: Context, userId: number): Promise<boolean> {
    if (isAdmin(userId)) return true
    if (!ctx.chat || ctx.chat.type === 'private') return false
    try {
      const member = await ctx.api.getChatMember(ctx.chat.id, userId)
      return member.status === 'creator' || member.status === 'administrator'
    } catch {
      return false
    }
  }

  userCommand(bot, 'welcome', { ai: false }, async (ctx, userId) => {
    if (isPrivateChat(ctx)) return ctx.reply('👥 Use /welcome in a group chat — it greets new members there.')
    const arg = ctx.match.trim().toLowerCase()
    const config = await getWelcomeConfig(ctx.chat.id)

    if (arg === 'on' || arg === 'off') {
      if (!(await isGroupAdminOrAdmin(ctx, userId))) {
        return ctx.reply('⛔ Only group admins can change welcome settings.')
      }
      await setWelcomeConfig(ctx.chat.id, { enabled: arg === 'on' })
      return ctx.reply(arg === 'on' ? '✅ Welcome messages enabled for this group.' : '✅ Welcome messages disabled.')
    }

    return ctx.reply(
      `👋 <b>Welcome messages:</b> ${config.enabled ? '🟢 on' : '🔴 off'}\n\n` +
      `<b>Template:</b>\n${escapeHTML(config.text)}\n\n` +
      `Placeholders: <code>{mention}</code> <code>{name}</code> <code>{username}</code> <code>{chat}</code>\n` +
      `Change: /setwelcome &lt;text&gt; · Toggle: /welcome on|off`,
      { parse_mode: 'HTML' }
    )
  })

  userCommand(bot, 'setwelcome', { ai: false }, async (ctx, userId) => {
    if (isPrivateChat(ctx)) return ctx.reply('👥 Use /setwelcome in a group chat.')
    if (!(await isGroupAdminOrAdmin(ctx, userId))) {
      return ctx.reply('⛔ Only group admins can change welcome settings.')
    }
    const replied = ctx.message?.reply_to_message?.text ?? ''
    const text = (ctx.match.trim() || replied).trim()
    if (!text) {
      return ctx.reply(
        'Usage: /setwelcome <text>\n' +
        'Placeholders: {mention} {name} {username} {chat}\n' +
        'Example: /setwelcome 👋 Welcome to {chat}, {name}!'
      )
    }
    if (text.length > MAX_WELCOME_LEN) {
      return ctx.reply(`❌ Too long — max ${MAX_WELCOME_LEN} characters.`)
    }
    await setWelcomeConfig(ctx.chat.id, { text, enabled: true })
    return ctx.reply(
      `✅ Welcome message saved and enabled.\n\n<b>Preview (placeholders raw):</b>\n${escapeHTML(text)}`,
      { parse_mode: 'HTML' }
    )
  })

  userCommand(bot, 'id', { ai: false }, async (ctx) => {
    const lines = [`🆔 <b>Chat:</b> <code>${ctx.chat.id}</code>`]
    if (ctx.from) lines.push(`👤 <b>You:</b> <code>${ctx.from.id}</code>`)
    lines.push(`💬 <b>Message:</b> <code>${ctx.message?.message_id ?? '-'}</code>`)
    const replied = ctx.message?.reply_to_message?.from
    if (replied) {
      lines.push(`↪️ <b>Replied user:</b> <code>${replied.id}</code> (${escapeHTML(replied.first_name ?? '')})`)
    }
    return ctx.reply(lines.join('\n'), { parse_mode: 'HTML' })
  })

  userCommand(bot, 'info', { ai: false }, async (ctx) => {
    const arg = ctx.match.trim()
    let target: {
      id: number
      first_name?: string
      last_name?: string
      username?: string
      is_bot?: boolean
      bio?: string
    } | null = null

    try {
      const replied = ctx.message?.reply_to_message?.from
      if (replied) {
        target = {
          id: replied.id,
          first_name: replied.first_name,
          last_name: replied.last_name,
          username: replied.username,
          is_bot: replied.is_bot,
        }
      } else if (arg) {
        const query = /^-?\d+$/.test(arg) ? Number(arg) : arg
        const chat = await ctx.api.getChat(query)
        if (chat.type !== 'private') {
          return ctx.reply(
            `🏠 <b>${escapeHTML(chat.title ?? 'Chat')}</b>\n` +
            `🆔 <code>${chat.id}</code>\n` +
            `👥 Type: ${chat.type}` +
            (chat.username ? `\n🔗 @${escapeHTML(chat.username)}` : ''),
            { parse_mode: 'HTML' }
          )
        }
        target = {
          id: chat.id,
          first_name: chat.first_name,
          last_name: chat.last_name,
          username: chat.username,
          is_bot: (chat as { is_bot?: boolean }).is_bot,
          bio: chat.bio,
        }
      } else if (ctx.from) {
        target = {
          id: ctx.from.id,
          first_name: ctx.from.first_name,
          last_name: ctx.from.last_name,
          username: ctx.from.username,
          is_bot: ctx.from.is_bot,
        }
      }
    } catch (err) {
      return ctx.reply(`❌ Lookup failed: ${errMsg(err)}`)
    }

    if (!target) return ctx.reply('Usage: /info [@username | id] — or reply to a message')

    const name = [target.first_name, target.last_name].filter(Boolean).join(' ')
    const lines = [
      `👤 <b>${escapeHTML(name || 'Unknown')}</b>`,
      `🆔 ID: <code>${target.id}</code>`,
      target.username ? `🔗 Username: @${escapeHTML(target.username)}` : '',
      target.is_bot ? '🤖 Bot account' : '',
      target.bio ? `📝 Bio: ${escapeHTML(target.bio)}` : '',
    ].filter(Boolean)

    // AFK state is only known for users whose Firestore record exists.
    const afk = await getAfk(target.id)
    if (afk) lines.push(`💤 Currently AFK${afk.reason ? `: ${escapeHTML(afk.reason)}` : ''}`)

    return ctx.reply(lines.join('\n'), { parse_mode: 'HTML' })
  })

  userCommand(bot, 'ping', { ai: false }, async (ctx) => {
    const started = Date.now()
    const msg = await ctx.reply('🏓 Pong!')
    const ms = Date.now() - started
    const uptime = formatDuration(process.uptime() * 1000)
    await ctx.api.editMessageText(
      ctx.chat.id,
      msg.message_id,
      `🏓 <b>Pong!</b>\n⏱️ Round-trip: ${ms} ms\n⏳ Instance uptime: ${uptime}`,
      { parse_mode: 'HTML' }
    ).catch(() => {})
  })

  // ─── Keyword filters (Ultroid-inspired: /filter keyword reply) ───────────

  userCommand(bot, 'filter', { ai: false }, async (ctx, userId) => {
    if (!isPrivateChat(ctx) && !(await isGroupAdminOrAdmin(ctx, userId))) {
      return ctx.reply('⛔ Only group admins can add filters.')
    }
    const { keyword: rawKeyword, text: rawText } = parseFilterCommand(ctx.match)
    const keyword = normalizeFilterKeyword(rawKeyword)
    if (!keyword) {
      return ctx.reply(
        'Usage: /filter <keyword> <reply text> — or reply to a message with /filter <keyword>\n' +
        'Use quotes for phrases: /filter "good morning" Morning everyone!\n' +
        'Keywords: 1–64 characters, case-insensitive.'
      )
    }
    const replied = ctx.message?.reply_to_message
    const repliedText = replied?.text ?? replied?.caption ?? ''
    const text = (rawText || repliedText).trim()
    if (!text) return ctx.reply('❌ Nothing to reply with — add text or reply to a message.')
    const saved = await saveFilter(ctx.chat.id, keyword, text, ctx.from?.id ?? 0)
    if (!saved) return ctx.reply('❌ Could not save the filter (storage unavailable).')
    return ctx.reply(
      `✅ Filter saved for <code>${escapeHTML(keyword)}</code>.\n\n` +
      `Any message containing that keyword in this chat will trigger the reply.`,
      { parse_mode: 'HTML' }
    )
  })

  userCommand(bot, 'filters', { ai: false }, async (ctx) => {
    const list = await listFilters(ctx.chat.id)
    if (list.length === 0) {
      return ctx.reply('🔍 No keyword filters in this chat. Add one with /filter <keyword> <reply text>.')
    }
    const lines = list.map(f => `• <code>${escapeHTML(f.keyword)}</code> — ${escapeHTML(f.text.slice(0, 60))}${f.text.length > 60 ? '…' : ''}`)
    return ctx.reply(`🔍 <b>Keyword filters in this chat:</b>\n\n${lines.join('\n')}`, { parse_mode: 'HTML' })
  })

  userCommand(bot, 'delfilter', { ai: false }, async (ctx, userId) => {
    if (!isPrivateChat(ctx) && !(await isGroupAdminOrAdmin(ctx, userId))) {
      return ctx.reply('⛔ Only group admins can delete filters.')
    }
    const keyword = normalizeFilterKeyword(ctx.match)
    if (!keyword) return ctx.reply('Usage: /delfilter <keyword>')
    const removed = await deleteFilter(ctx.chat.id, keyword)
    return ctx.reply(
      removed
        ? `✅ Deleted filter <code>${escapeHTML(keyword)}</code>.`
        : `❌ No filter named <code>${escapeHTML(keyword)}</code> in this chat.`,
      { parse_mode: 'HTML' }
    )
  })

  // ─── Moderation toggles (Ultroid-inspired: anti-link / anti-forward / ────
  //     service cleanup) — group admins only.

  const moderationToggles: Array<{
    key: keyof GroupSettings
    label: string
  }> = [
    { key: 'antiLink', label: 'Anti-link' },
    { key: 'antiForward', label: 'Anti-forward' },
    { key: 'cleanService', label: 'Clean service messages' },
  ]

  for (const { key, label } of moderationToggles) {
    const cmd = key === 'antiLink' ? 'antilink' : key === 'antiForward' ? 'antiforward' : 'cleanservice'
    userCommand(bot, cmd, { ai: false }, async (ctx, userId) => {
      if (isPrivateChat(ctx)) return ctx.reply(`👥 Use /${cmd} in a group chat.`)
      const arg = ctx.match.trim().toLowerCase()
      if (arg === 'on' || arg === 'off') {
        if (!(await isGroupAdminOrAdmin(ctx, userId))) {
          return ctx.reply('⛔ Only group admins can change moderation settings.')
        }
        try {
          await setGroupSetting(ctx.chat.id, { [key]: arg === 'on' } as Partial<GroupSettings>)
        } catch (err) {
          return ctx.reply(`❌ Failed: ${errMsg(err)}`)
        }
        return ctx.reply(
          arg === 'on'
            ? `✅ ${label} enabled for this group.`
            : `✅ ${label} disabled for this group.`
        )
      }
      const settings = await getGroupSettings(ctx.chat.id)
      return ctx.reply(
        `🛡️ <b>${label}:</b> ${settings[key] ? '🟢 on' : '🔴 off'}\n\nToggle: /${cmd} on|off`,
        { parse_mode: 'HTML' }
      )
    })
  }

  userCommand(bot, 'moderation', { ai: false }, async (ctx) => {
    if (isPrivateChat(ctx)) return ctx.reply('👥 Use /moderation in a group chat.')
    const settings = await getGroupSettings(ctx.chat.id)
    const lines = moderationToggles.map(({ key, label }) => {
      const cmd = key === 'antiLink' ? 'antilink' : key === 'antiForward' ? 'antiforward' : 'cleanservice'
      return `• ${label}: ${settings[key] ? '🟢 on' : '🔴 off'} — /${cmd} on|off`
    })
    return ctx.reply(
      `🛡️ <b>Moderation settings for this group</b>\n\n${lines.join('\n')}\n\n` +
      `Admins are never affected. The bot needs <b>Delete messages</b> admin permission to enforce these.`,
      { parse_mode: 'HTML' }
    )
  })
}
