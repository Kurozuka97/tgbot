// Catch-all media handlers. MUST be registered after all commands and before
// the chat catch-all — see helpers.ts for the ordering rules.

import type { Bot, Context } from 'grammy'
import { requireAccess } from '../access'
import { requireAiQuota, checkFlood } from '../ratelimit'
import { editOrReply, notifyFirstActive, isPrivateChat, addressedToBot } from './helpers'
import { errMsg, fetchFile } from '../util'
import { escapeHTML } from '../html'
import { chat, fileToGenerativePart } from '../ai'
import { transcribeAudio } from '../transcribe'
import { trackUsage } from '../firebase'

// Telegram's own getFile limit is 20 MB — voice notes live under it, and
// Whisper accepts up to 25 MB, so transcription gets the larger budget.
const MAX_VOICE_SIZE = 20 * 1024 * 1024

// In groups, media is only processed when the bot is explicitly addressed
// (reply or @mention) — otherwise every photo in a busy group would be fed
// to the AI. The /roastme caption is itself an explicit instruction, so it
// counts as addressing the bot.
function mediaAddressed(ctx: Context, caption: string): boolean {
  if (isPrivateChat(ctx)) return true
  if (addressedToBot(ctx)) return true
  return /^\/roastme(@\w+)?(\s|$)/.test(caption.trim())
}

// Analyze an image (or a document fed to the AI as a generative part).
async function analyzeMedia(
  bot: Bot,
  ctx: Context,
  userId: number,
  fileId: string,
  fileSize: number | undefined,
  caption: string,
  defaultPrompt: string,
  emoji: string,
): Promise<void> {
  const msg = await ctx.reply(`${emoji} Analyzing...`)
  try {
    const { buffer, mimeType } = await fetchFile(ctx.api, process.env.BOT_TOKEN!, fileId, fileSize)
    const part = fileToGenerativePart(buffer, mimeType)
    const result = await chat(caption || defaultPrompt, [part], userId)
    const isFirst = await trackUsage(userId)
    if (isFirst) await notifyFirstActive(bot, userId, 'is active for the first time')
    // Vision replies aren't part of text history (the model can't "continue"
    // an image analysis sensibly), matching the previous behavior.
    await editOrReply(ctx, msg.message_id, result)
  } catch (err) {
    await editOrReply(ctx, msg.message_id, `❌ Failed: ${errMsg(err)}`)
  }
}

export function registerMediaHandlers(bot: Bot): void {
  // ─── Voice messages → text (Groq Whisper, free) ────────────────────────────
  // Registered before the other media catch-alls; voice notes carry neither
  // `audio` nor `document`, so the lossless tagger above never claims them.
  bot.on('message:voice', async (ctx) => {
    // Addressed-check FIRST in groups — otherwise every stray voice note from
    // an unapproved user would get an "Unauthorized" reply.
    if (!mediaAddressed(ctx, ctx.message.caption ?? '')) return
    const userId = await requireAccess(ctx)
    if (userId === null) return
    if (!checkFlood(userId)) {
      return ctx.reply('⏳ Slow down — try again in a few seconds.').catch(() => {})
    }

    const voice = ctx.message.voice
    const msg = await ctx.reply('🎤 Transcribing...')
    try {
      const { buffer, mimeType } = await fetchFile(
        ctx.api, process.env.BOT_TOKEN!, voice.file_id, voice.file_size, MAX_VOICE_SIZE
      )
      const text = await transcribeAudio(buffer, mimeType || 'audio/ogg')
      await editOrReply(ctx, msg.message_id, `🎤 <b>Voice message:</b>\n\n${escapeHTML(text)}`)
    } catch (err) {
      await editOrReply(ctx, msg.message_id, `❌ ${errMsg(err)}`)
    }
  })

  bot.on('message:photo', async (ctx) => {
    const caption = ctx.message.caption ?? ''
    if (!mediaAddressed(ctx, caption)) return
    const userId = await requireAccess(ctx)
    if (userId === null) return
    if (!(await requireAiQuota(ctx, userId))) return

    // /roastme can't be a real command on a photo: grammY does not match
    // commands in captions, and this catch-all swallows photos anyway. So the
    // documented flow (send a photo with caption "/roastme") is handled here.
    if (/^\/roastme(@\w+)?(\s|$)/.test(caption.trim())) {
      const photo = ctx.message.photo.at(-1)
      if (!photo) return
      const msg = await ctx.reply('🔥 Analyzing...')
      try {
        const { buffer, mimeType } = await fetchFile(ctx.api, process.env.BOT_TOKEN!, photo.file_id, photo.file_size)
        const part = fileToGenerativePart(buffer, mimeType)
        const result = await chat(
          'Give a funny, savage but lighthearted roast based on what you see in this photo. Be creative and humorous, not cruel. Keep it to 3-5 sentences.',
          [part], userId
        )
        await editOrReply(ctx, msg.message_id, `🔥 ${result}`)
      } catch (err) {
        await editOrReply(ctx, msg.message_id, `❌ Failed: ${errMsg(err)}`)
      }
      return
    }

    const photo = ctx.message.photo.at(-1)
    if (!photo) return
    await analyzeMedia(
      bot, ctx, userId, photo.file_id, photo.file_size,
      caption, 'Describe this image in detail.', '🖼️'
    )
  })

  bot.on('message:document', async (ctx) => {
    if (!mediaAddressed(ctx, ctx.message.caption ?? '')) return
    const userId = await requireAccess(ctx)
    if (userId === null) return
    if (!(await requireAiQuota(ctx, userId))) return

    const doc = ctx.message.document
    await analyzeMedia(
      bot, ctx, userId, doc.file_id, doc.file_size,
      ctx.message.caption ?? '', 'Summarize the contents of this file.', '📄'
    )
  })
}
