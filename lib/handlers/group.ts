// Group-side automations: welcome greetings, AFK auto-replies, and saved-note
// hashtag triggers (#key).
//
// MUST be registered before the chat catch-alls (registerChatHandlers) — this
// handler calls next() so addressed messages still reach the AI chat handler.

import type { Bot } from 'grammy'
import { isPrivateChat } from './helpers'
import { escapeHTML } from '../html'
import { formatDuration } from '../util'
import {
  extractHashtags, extractUsernames, renderWelcome,
  getWelcomeConfig, getNote, getAfk, clearAfk, findAfkByUsername,
  type AfkState,
} from '../grouptools'

function afkNotice(state: AfkState): string {
  const name = state.username
    ? `@${escapeHTML(state.username)}`
    : `User <code>${state.userId}</code>`
  const away = formatDuration(Date.now() - state.since)
  const reason = state.reason ? `\n💬 ${escapeHTML(state.reason)}` : ''
  return `💤 <b>${name}</b> is AFK (for ${away})${reason}`
}

export function registerGroupHandlers(bot: Bot): void {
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

  // ─── AFK pings + note hashtag triggers ────────────────────────────────────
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
    try {
      for (const key of extractHashtags(text)) {
        const note = await getNote(chatId, key)
        if (note) {
          await ctx.reply(`<b>#${escapeHTML(note.key)}</b>\n\n${escapeHTML(note.text)}`, {
            parse_mode: 'HTML',
            link_preview_options: { is_disabled: true },
          }).catch(() => {})
          break // one note per message — never spam a wall of saved notes
        }
      }
    } catch (err) {
      console.error('[group] note trigger failed:', err)
    }

    return next()
  })
}
