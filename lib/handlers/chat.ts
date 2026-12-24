// Catch-ALL handlers: plain text chat + inline queries.
//
// THIS MODULE MUST BE REGISTERED LAST. grammY stops at the first middleware
// that doesn't call next(), so anything registered after these catch-alls
// would never run — that exact bug previously made 14 commands dead.

import type { Bot } from 'grammy'
import { checkAccess, accessMessage } from '../access'
import { consumeAiQuota } from '../ratelimit'
import {
  editOrReply, notifyFirstActive,
  isPrivateChat, addressedToBot, stripBotMention, historyKey,
} from './helpers'
import { errMsg } from '../util'
import { escapeHTML, sanitizeHTML } from '../html'
import { t, getUserLang } from '../i18n'
import {
  chat,
  getHistory, appendExchange,
  setUserProvider,
  getPendingModelSelection, clearPendingModelSelection,
  type OnChunk,
} from '../ai'
import { trackUsage } from '../firebase'

// ─── Inline-query answer cache ───────────────────────────────────────────────
// Telegram kills an inline query after ~10s, and a full multi-provider AI
// call regularly blows that. Cache finished answers for a few minutes (keyed
// per user, since persona/model differ) so repeats answer instantly.
const INLINE_CACHE_TTL_MS = 5 * 60 * 1000
const INLINE_CACHE_CAP = 200
const INLINE_TIME_BUDGET_MS = 8_500
const inlineCache = new Map<string, { text: string; at: number }>()

function cachedInline(userId: number, prompt: string): string | null {
  const key = `${userId}:${prompt}`
  const hit = inlineCache.get(key)
  if (!hit) return null
  if (Date.now() - hit.at > INLINE_CACHE_TTL_MS) {
    inlineCache.delete(key)
    return null
  }
  return hit.text
}

function storeInline(userId: number, prompt: string, text: string): void {
  if (inlineCache.size >= INLINE_CACHE_CAP) {
    // Map preserves insertion order — evict the oldest entry.
    const oldest = inlineCache.keys().next().value
    if (oldest !== undefined) inlineCache.delete(oldest)
  }
  inlineCache.set(`${userId}:${prompt}`, { text, at: Date.now() })
}

function inlineResult(title: string, messageText: string, description: string, id: string) {
  return {
    type: 'article' as const,
    id,
    title: title.slice(0, 64),
    input_message_content: { message_text: messageText, parse_mode: 'HTML' as const },
    description: description.slice(0, 100),
  }
}

export function registerChatHandlers(bot: Bot): void {
  bot.on('message:text', async (ctx) => {
    const userId = ctx.from?.id ?? 0
    const inGroup = !isPrivateChat(ctx)

    // Group mode: only engage when explicitly addressed (reply to the bot or
    // @mention). Everything else in a group is someone else's conversation.
    if (inGroup && !addressedToBot(ctx)) return

    const status = await checkAccess(userId)
    const lang = await getUserLang(userId, ctx.from?.language_code)
    const denied = accessMessage(status, lang)
    if (denied) {
      await ctx.reply(denied).catch(() => {})
      return
    }

    let text = ctx.message.text
    if (inGroup) text = stripBotMention(ctx, text)
    if (!text) return

    // Number reply for /model mistral|openrouter — the pending list lives in
    // Firestore (tgbot_prefs.pendingModel), not in memory, so it survives
    // serverless cold starts and instance switches.
    const pending = await getPendingModelSelection(userId)
    if (pending) {
      const num = parseInt(text.trim(), 10)
      if (Number.isNaN(num) || num < 1 || num > pending.models.length) {
        await ctx.reply(`❌ Invalid. Pick 1–${pending.models.length}, or /model auto to cancel.`)
        return
      }
      const selected = pending.models[num - 1]
      await clearPendingModelSelection(userId)
      await setUserProvider(userId, pending.provider, selected)
      const label = pending.provider === 'mistral' ? 'Mistral model' : 'Model'
      await ctx.reply(
        `✅ <b>${label} selected!</b>\n\n<code>${escapeHTML(selected)}</code>\n\nAll messages will use this model now.`,
        { parse_mode: 'HTML' }
      )
      return
    }

    // Unknown commands fall through to here (they aren't registered anywhere).
    // Don't feed them to the AI — tell the user instead (private chats only;
    // in groups a stray /command that isn't ours is noise, not our business).
    if (text.startsWith('/')) {
      if (!inGroup) {
        await ctx.reply(t(lang, 'chat.unknownCommand')).catch(() => {})
      }
      return
    }

    const { ok, limit } = await consumeAiQuota(userId)
    if (!ok) {
      await ctx.reply(t(lang, 'chat.quotaReached', { limit })).catch(() => {})
      return
    }

    const msg = await ctx.reply('💭 Thinking...')
    try {
      const key = historyKey(ctx)
      const history = await getHistory(key)

      // Progressive streaming: edit the placeholder as tokens arrive instead
      // of going silent for up to 20s. Time-gated (~2s) to respect Telegram's
      // ~30 msg/s edit limits; failed edits (partial HTML mid-tag) are simply
      // skipped — the final edit always lands with the sanitized full text.
      let lastEdit = 0
      const onChunk: OnChunk = (partial) => {
        const now = Date.now()
        if (now - lastEdit < 2000) return
        lastEdit = now
        ctx.api.editMessageText(ctx.chat!.id, msg.message_id, `${sanitizeHTML(partial)} ▌`, {
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
        }).catch(() => {})
      }

      const result = await chat(text, [], userId, history, onChunk)
      await appendExchange(key, text, result)

      const isFirst = await trackUsage(userId)
      if (isFirst) await notifyFirstActive(bot, userId, 'sent their first message')

      await editOrReply(ctx, msg.message_id, result)
    } catch (err) {
      await editOrReply(ctx, msg.message_id, `❌ Failed: ${errMsg(err)}`)
    }
  })

  bot.on('inline_query', async (ctx) => {
    const userId = ctx.from?.id ?? 0
    const status = await checkAccess(userId)

    if (status !== 'ok') {
      return ctx.answerInlineQuery([{
        type: 'article',
        id: 'lock',
        title: status === 'banned' ? '🚫 Banned' : '⛔ Access Required',
        input_message_content: {
          message_text: status === 'banned'
            ? '🚫 You have been banned from using this bot.'
            : '⛔ You need access to use this bot. Send /start to request access.'
        },
        description: 'Access denied'
      }], { cache_time: 0 }).catch(() => {})
    }

    const query = ctx.inlineQuery.query.trim()
    if (!query) {
      return ctx.answerInlineQuery([{
        type: 'article',
        id: '0',
        title: 'Ask me anything!',
        input_message_content: { message_text: '💬 Type something after @botname' },
        description: 'e.g. @botname explain black holes'
      }], { cache_time: 0 }).catch(() => {})
    }

    const { ok } = await consumeAiQuota(userId)
    if (!ok) {
      return ctx.answerInlineQuery([{
        type: 'article',
        id: 'quota',
        title: '⛔ Daily limit reached',
        input_message_content: { message_text: '⛔ Daily AI limit reached. Try again after midnight UTC.' },
        description: 'Rate limited'
      }], { cache_time: 0 }).catch(() => {})
    }

    const isImage = query.startsWith('imagine ') || query.startsWith('img ')
    const prompt = isImage ? query.split(' ').slice(1).join(' ') : query

    try {
      if (isImage) {
        // Inline results must reference a URL — they can't carry uploaded
        // bytes — and image generation now bills through OpenRouter instead
        // of returning a public URL. Point users at /imagine, which uploads
        // the generated image directly.
        return ctx.answerInlineQuery([{
          type: 'article',
          id: 'imagine',
          title: '🎨 Image generation',
          input_message_content: {
            message_text: '🎨 Use <b>/imagine</b> in a chat with me: <code>/imagine a cat --anime</code>'
          },
          description: 'Send /imagine &lt;prompt&gt; to the bot'
        }], { cache_time: 0 }).catch(() => {})
      }

      // Cache hit → answer instantly, well inside Telegram's window.
      const cached = cachedInline(userId, prompt)
      if (cached) {
        return ctx.answerInlineQuery([inlineResult(query.slice(0, 60), cached, cached.slice(0, 100), 'c')],
          { cache_time: 0 }).catch(() => {})
      }

      const history = await getHistory(userId)
      // Hard time budget: Telegram drops the query after ~10s, so losing the
      // race must produce a useful fallback instead of a dead spinner.
      const result = await Promise.race([
        chat(prompt, [], userId, history),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('inline timeout')), INLINE_TIME_BUDGET_MS)
        ),
      ])
      storeInline(userId, prompt, result)
      return ctx.answerInlineQuery([inlineResult(query.slice(0, 60), result, result.slice(0, 100), '1')],
        { cache_time: 0 }).catch(() => {})
    } catch {
      return ctx.answerInlineQuery([{
        type: 'article',
        id: 'slow',
        title: '⌛ Still generating…',
        input_message_content: {
          message_text: '⌛ That took too long for inline mode — send the same message to me in a private chat instead.'
        },
        description: 'Open a private chat with the bot'
      }], { cache_time: 0 }).catch(() => {})
    }
  })
}
