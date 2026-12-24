// Group-side automations: moderation (anti-link, anti-forward, service-message
// cleanup), welcome greetings, AFK auto-replies, saved-note hashtag triggers
// (#key) and keyword filters.
//
// MUST be registered before the chat catch-alls (registerChatHandlers) — every
// handler here calls next() so addressed messages still reach the AI chat
// handler.

import type { Bot, Context } from 'grammy'
import { isAdmin } from '../access'
import { isPrivateChat } from './helpers'
import { escapeHTML } from '../html'
import { formatDuration } from '../util'
import {
  extractHashtags, extractUsernames, renderWelcome,
  getWelcomeConfig, getNote, getAfk, clearAfk, findAfkByUsername,
  getGroupSettings, containsLink, isForwarded, isServiceMessage,
  listFilters, matchKeywordFilter,
  type AfkState,
} from '../grouptools'

// Telegram's synthetic account for anonymous group admins.
const ANONYMOUS_ADMIN_ID = 1087968824

function afkNotice(state: AfkState): string {
  const name = state.username
    ? `@${escapeHTML(state.username)}`
    : `User <code>${state.userId}</code>`
  const away = formatDuration(Date.now() - state.since)
  const reason = state.reason ? `\n💬 ${escapeHTML(state.reason)}` : ''
  return `💤 <b>${name}</b> is AFK (for ${away})${reason}`
}

async function isChatAdmin(ctx: Context, chatId: number, userId: number): Promise<boolean> {
  if (isAdmin(userId)) return true
  try {
    const member = await ctx.api.getChatMember(chatId, userId)
    return member.status === 'creator' || member.status === 'administrator'
  } catch {
    return false
  }
}

export function registerGroupHandlers(bot: Bot): void {
  // ─── Moderation (anti-link, anti-forward, service cleanup) ────────────────
  // Registered first so it sees every group message before the more specific
  // handlers below. Calls next() unless it deleted a non-service message.
  bot.on('message', async (ctx, next) => {
    if (isPrivateChat(ctx)) return next()
    if (ctx.from?.is_bot) return next()
    const message = ctx.message
    // Commands (including unknown ones) are handled elsewhere.
    if ('text' in message && message.text?.startsWith('/')) return next()

    let settings
    try {
      settings = await getGroupSettings(ctx.chat.id)
    } catch (err) {
      console.error('[group] moderation settings failed:', err)
      return next()
    }
    if (!settings.antiLink && !settings.antiForward && !settings.cleanService) return next()

    const service = isServiceMessage(message)
    const forwarded = isForwarded(message)
    const text = [
      'text' in message ? message.text ?? '' : '',
      'caption' in message ? message.caption ?? '' : '',
    ].join('\n')
    const entities: Array<{ type: string }> = []
    if ('entities' in message && message.entities) entities.push(...message.entities)
    if ('caption_entities' in message && message.caption_entities) entities.push(...message.caption_entities)
    const hasLink = containsLink(text, entities)

    const violation =
      (service && settings.cleanService) ||
      (!service && settings.antiLink && hasLink) ||
      (!service && settings.antiForward && forwarded)
    if (!violation) return next()

    // Never touch admins (group admins, bot admin, anonymous admins, channels).
    const senderId = ctx.from?.id
    if (senderId === undefined) return next()
    if (senderId === ANONYMOUS_ADMIN_ID) return next()
    if ('sender_chat' in message && message.sender_chat) return next()
    if (await isChatAdmin(ctx, ctx.chat.id, senderId)) return next()

    try {
      await ctx.deleteMessage()
    } catch (err) {
      // Usually missing "Delete messages" admin permission — don't break the flow.
      console.error('[group] moderation delete failed:', err)
      return next()
    }
    // Service messages still continue to the welcome handler below; a deleted
    // user message should not trigger AFK/notes/filters/AI replies.
    if (service) return next()
    return
  })

  // ─── Welcome new members ──────────────────────────────────────────────────
  bot.on('message:new_chat_members', async (ctx) => {
    const chat = ctx.chat
    if (chat.type === 'private') return
    try {
      const config = await getWelcomeConfig(chat.id)
      if (!config.enabled) return
      for (const member of ctx.message.new_chat_members) {
        if (member.is_bot) continue
        const text = renderWelcome(config.text, {
          name: member.first_name || member.username || 'friend',
          userId: member.id,
          username: member.username,
          chatTitle: chat.title ?? 'this chat',
        })
        await ctx.reply(text, {
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
        }).catch(() => {})
      }
    } catch (err) {
      console.error('[group] welcome failed:', err)
    }
  })

  // ─── AFK pings, note hashtags, keyword filters ────────────────────────────
  bot.on('message:text', async (ctx, next) => {
    if (isPrivateChat(ctx)) return next()
    if (ctx.from?.is_bot) return next()
    const text = ctx.message.text
    // Commands are handled by earlier handlers (unknown ones by chat.ts).
    if (text.startsWith('/')) return next()

    const chatId = ctx.chat.id
    const senderId = ctx.from?.id ?? 0
    const senderName = ctx.from?.first_name ?? 'there'
    const replyParams = { message_id: ctx.message.message_id }

    // Clear the sender's own AFK status — they're clearly back.
    try {
      const selfAfk = await getAfk(senderId)
      if (selfAfk) {
        await clearAfk(senderId)
        await ctx.reply(`👋 Welcome back, <b>${escapeHTML(senderName)}</b>!`, {
          parse_mode: 'HTML',
          reply_parameters: replyParams,
        }).catch(() => {})
      }
    } catch (err) {
      console.error('[group] AFK self-clear failed:', err)
    }

    // AFK pings: reply to an AFK user's message, @mention them, or a
    // text_mention entity (member picked from the list, no username needed).
    try {
      const targets: number[] = []
      const replied = ctx.message.reply_to_message?.from
      if (replied && !replied.is_bot && replied.id !== senderId) targets.push(replied.id)
      for (const entity of ctx.message.entities ?? []) {
        if (entity.type === 'text_mention' && entity.user && entity.user.id !== senderId) {
          targets.push(entity.user.id)
        }
      }

      const seen = new Set<number>()
      const notices: string[] = []
      for (const id of targets) {
        if (seen.has(id)) continue
        seen.add(id)
        const afk = await getAfk(id)
        if (afk) notices.push(afkNotice(afk))
      }
      for (const username of extractUsernames(text)) {
        if (ctx.me?.username && username === ctx.me.username.toLowerCase()) continue
        const afk = await findAfkByUsername(username)
        if (afk && afk.userId !== senderId && !seen.has(afk.userId)) {
          seen.add(afk.userId)
          notices.push(afkNotice(afk))
        }
      }
      if (notices.length > 0) {
        await ctx.reply(notices.join('\n\n'), {
          parse_mode: 'HTML',
          reply_parameters: replyParams,
          link_preview_options: { is_disabled: true },
        }).catch(() => {})
      }
    } catch (err) {
      console.error('[group] AFK ping check failed:', err)
    }

    // Saved note / filter hashtag triggers (#key).
    let repliedWithNote = false
    try {
      for (const key of extractHashtags(text)) {
        const note = await getNote(chatId, key)
        if (note) {
          await ctx.reply(`<b>#${escapeHTML(note.key)}</b>\n\n${escapeHTML(note.text)}`, {
            parse_mode: 'HTML',
            link_preview_options: { is_disabled: true },
          }).catch(() => {})
          repliedWithNote = true
          break // one note per message — never spam a wall of saved notes
        }
      }
    } catch (err) {
      console.error('[group] note trigger failed:', err)
    }

    // Keyword filters — longest matching keyword wins (listFilters sorts).
    if (!repliedWithNote) {
      try {
        const filters = await listFilters(chatId)
        const matched = matchKeywordFilter(text, filters)
        if (matched) {
          await ctx.reply(escapeHTML(matched.text), {
            parse_mode: 'HTML',
            reply_parameters: replyParams,
            link_preview_options: { is_disabled: true },
          }).catch(() => {})
        }
      } catch (err) {
        console.error('[group] keyword filter failed:', err)
      }
    }

    return next()
  })
}
