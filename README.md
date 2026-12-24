# TG Bot — Multipurpose AI Telegram Bot

Next.js 14 (App Router, route handlers only) + [grammY](https://grammy.dev) +
Google Firestore + Groq / Mistral / OpenRouter AI providers. Deploys to Vercel.

## Features

- 💬 Free-form AI chat with per-user history, personas, and provider switching
- 🔌 **Live model pickers** — `/model` (or `/settings → Model`) fetches each provider's model catalog live with its API key and shows tap-to-pick inline buttons; retired models roll over automatically to the next live model
- 🌊 **Streaming answers** — long replies edit into the chat as tokens arrive instead of going silent
- 🔍 Live web search (`/search`) — DuckDuckGo HTML, no API key needed
- 📄 Page summarization, code/story/debate generators
- 🎨 Image generation (`/imagine`, `/sticker`) — **free via Gemini API tier** (~500 images/day, key from [AI Studio](https://aistudio.google.com/apikey)), or paid via OpenRouter (~$0.01–0.04/image)
- 🖼️ Photo/document analysis (vision), `/roastme` via caption
- 🎤 **Voice messages → text** (Groq Whisper, free)
- 📰 **News** (`/news`) via Google News RSS + AI summary, no API key
- 🧠 **Quizzes** (`/quiz <topic>`) as native Telegram polls with explanations
- ⏰ **Reminders** (`/remind 30m …`, `/reminders`) delivered opportunistically + daily cron backstop
- 🎮 **Games**: tic-tac-toe (`/game`) and rock-paper-scissors (`/rps`)
- 🌐 **English / Bahasa Melayu UI** (`/lang`, follows your Telegram language by default)
- ⚙️ **Interactive `/settings` panel** — persona, model, quota, memory, language in one button menu
- 🗂️ **Categorized `/help`** — button menu with AI, Fun & Games, Image, Utility, Settings, Group Tools, Inline (+ Admin) pages, Back / Close buttons, and `/help <category>` shortcuts
- 👥 **Group chat mode** — @mention or reply to the bot in groups; per-chat shared memory
- 🧰 **Group tools** — notes (`/save`, `#key` auto-reply), keyword filters (`/filter`), AFK auto-reply (`/afk`), welcome messages (`/setwelcome`), moderation (`/antilink`, `/antiforward`, `/cleanservice`), plus `/id`, `/info`, `/ping`
- 🎮 Fun & utility: jokes, QR, calculator, URL shortener, currency, time,
  Base64/URL encode, MD5/SHA256 hash, GitHub search
- 🌤️ Real-time weather (`/weather`) via Open-Meteo — free, no API key
- 🔀 Inline mode: `@bot <query>` and `@bot imagine <prompt>` anywhere (with answer caching to beat the 10s inline window)
- 🔒 Admin approval queue, bans, maintenance mode, audit log
- 📊 Per-user daily AI quota (Firestore counter), `/stats`, `/broadcast`
- 🛡️ Flood control on utility commands, webhook retry dedupe, SSRF-guarded URL fetching
- ✅ Test suite (Vitest) + GitHub Actions CI (lint, typecheck, test, build)

## Setup

### 1. Clone & install

```bash
git clone <your-repo>
cd tgbot
npm install
```

### 2. Environment variables

Copy `.env.example` to `.env.local` and fill in the values. Minimum viable
config: `BOT_TOKEN`, `ADMIN_ID`, `WEBHOOK_SECRET`, one AI provider key, and
Firestore credentials.

| Variable | Required | Purpose |
| --- | --- | --- |
| `BOT_TOKEN` | yes | Telegram bot token from @BotFather |
| `ADMIN_ID` | yes | Your numeric Telegram user ID |
| `WEBHOOK_SECRET` | yes | Random secret (`openssl rand -hex 32`) validated per request |
| `GROQ_API_KEY` / `MISTRAL_API_KEY` / `OPENROUTER_API_KEY` | one of | AI chat providers (model lists fetched live) |
| `OPENCODE_ZEN_API_KEY` | no | Free Zen models for `/model zen` (model list fetched live) |
| `GEMINI_API_KEY` | no (free images) | `/imagine` + `/sticker` via Gemini free tier — get a key at [AI Studio](https://aistudio.google.com/apikey), ~500 images/day, no credit card |
| `OPENROUTER_API_KEY` | alt for images | Paid image fallback (~$0.01–0.04/image) when `GEMINI_API_KEY` is unset |
| `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` | yes | Firestore service account |
| `GITHUB_TOKEN` | no | Higher GitHub search rate limits |
| `DAILY_AI_LIMIT` | no | Per-user AI calls/day (default `50`) |
| `LOSSLESS_FETCH_TIMEOUT` | no | Timeout ms for lossless file fetch (default `20000`) |
| `CRON_SECRET` | no | Protects `/api/cron/reminders` — Vercel Cron sends it as a Bearer token (`openssl rand -hex 32`) |

> **Voice transcription** reuses `GROQ_API_KEY` (Whisper is free on Groq's
> tier) — no extra key needed.
>
> **Model names are not hardcoded.** `/model` and `/settings → Model` fetch the
> live model catalog from each provider (Groq, Mistral, OpenRouter free chat
> models, OpenCode Zen free models) and show tap-to-pick inline buttons. If a
> picked model is retired or rate-limited, chat falls back to the next live
> model. Run `/aistatus` in Telegram as admin to test every provider and see
> the exact error (missing key, HTTP 429, etc.).

### 3. Deploy to Vercel

```bash
npx vercel deploy
```

Add every env var in Vercel Dashboard → Settings → Environment Variables.

### 4. Set the Telegram webhook

```bash
curl "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook?url=https://<your-app>.vercel.app/api/webhook&secret_token=<WEBHOOK_SECRET>"
```

`/api/webhook` verifies the `X-Telegram-Bot-Api-Secret-Token` header against
`WEBHOOK_SECRET` using a constant-time comparison before doing anything else.

## Local dev

```bash
npm run dev
ngrok http 3000
# then set the webhook to the ngrok URL, as above
```

## Scripts

```bash
npm run build      # production build (works without env vars set)
npm run lint       # ESLint (next/core-web-vitals)
npm run typecheck  # tsc --noEmit
npm test           # Vitest unit tests (pure logic: parsers, sanitizers, games…)
npm run test:watch # Vitest in watch mode
```

## Project layout

```
app/api/webhook/route.ts   webhook entry: secret check → bot.handleUpdate
app/api/cron/reminders/    daily backstop for reminder delivery (CRON_SECRET)
lib/bot.ts                 getBot(): builds the grammY Bot, wires handlers
lib/handlers/              helpers, group, commands, admin, media, chat (catch-alls)
lib/ai.ts                  provider clients, streaming (SSE), history, personas
lib/firebase.ts            Firestore: users, approvals, bans, stats, logs
lib/access.ts              access gate (approval / ban / maintenance)
lib/ratelimit.ts           daily AI quota + command flood control
lib/search.ts              DuckDuckGo web search
lib/news.ts                Google News RSS fetch + parser
lib/weather.ts             Open-Meteo geocoding + current weather
lib/quiz.ts                AI quiz prompt + strict-JSON parser
lib/reminders.ts           Firestore reminders + delivery pass
lib/grouptools.ts          notes/filters, AFK state, welcome config (Firestore)
lib/games.ts               stateless tic-tac-toe logic (board in callback data)
lib/i18n.ts                English / Bahasa Melayu strings + language prefs
lib/help.ts                categorized /help pages + inline keyboard navigation
lib/transcribe.ts          voice message → text via Groq Whisper
lib/html.ts                AI-output HTML sanitizer for Telegram
lib/util.ts                fetch helpers, URL/SSRF validation, duration parsing
lib/__tests__/             Vitest unit tests
.github/workflows/ci.yml   CI: lint → typecheck → test → build
```

### Group chat mode

In groups the bot only engages when explicitly addressed — reply to one of its
messages or @mention it. Conversation memory is **per chat** in groups
(shared transcript), while persona/model/quota stay per user. Commands work
normally; unapproved users are ignored silently instead of spamming denials.

### Group tools

Ultroid-inspired group utilities, implemented from scratch for grammY +
Firestore (no code copied from Ultroid, whose AGPL-3.0 license would otherwise
apply to this project):

| Feature | Commands | Notes |
|---|---|---|
| **Notes** | `/save <key> <text>` (or reply + `/save <key>`), `/get <key>`, `/notes`, `/delnote <key>` | Scoped per chat. Sending `#key` anywhere in the chat auto-replies with the saved note. Keys: `a-z 0-9 _ -`, max 32 chars |
| **Keyword filters** | `/filter <keyword> <text>` (or reply + `/filter <keyword>`), `/filters`, `/delfilter <keyword>` | Group admins (or bot admin). Any message containing the keyword gets the reply; longest matching keyword wins; case-insensitive. Quote phrases: `/filter "good morning" Hi!` |
| **AFK** | `/afk [reason]`, `/afk off` | In groups, replying to or @mentioning an AFK user gets an auto-reply. The AFK user's next message clears it. |
| **Moderation** | `/antilink on\|off`, `/antiforward on\|off`, `/cleanservice on\|off`, `/moderation` | Group admins only. Deletes matching messages from non-admins (links, forwards, service messages like join/leave/title/pin). Admins are never affected. |
| **Welcome** | `/welcome on\|off`, `/setwelcome <text>` | Group admins only. Placeholders: `{mention}`, `{name}`, `{username}`, `{chat}`. Greets `new_chat_members`. |
| **Info / health** | `/id`, `/info [@user\|id]` (or reply), `/ping` | `/info` shows ID, username, bio (when available) and AFK state |

> **Privacy mode:** the `#key` auto-replies, keyword filters, moderation and
> AFK pings need the bot to see ordinary group messages. Disable privacy mode
> in @BotFather (`/setprivacy` → Disable) or make the bot a group admin.
>
> **Moderation permission:** to delete messages the bot must be a group admin
> with the **Delete messages** permission — otherwise deletions fail silently
> and are logged server-side.

### Reminder delivery

Telegram can't push reminders to a bot, so delivery works in three layers:

1. **Opportunistic** (primary) — every webhook update checks for due
   reminders, throttled to once per 30s per instance.
2. **Daily cron** — `vercel.json` schedules `/api/cron/reminders` at 00:00
   UTC as a backstop (Vercel Hobby only allows daily crons).
3. **On demand** — listing `/reminders` also surfaces what's already due.

Delivered reminders are deleted from Firestore; failures retry up to 3 times.

### Handler registration order matters

grammY runs middleware in registration order and stops at the first handler
that does not call `next()`. The catch-alls in `lib/handlers/chat.ts` and
`lib/handlers/media.ts` accept everything, so they **must be registered last**:
in `lib/bot.ts` the order is catch → lossless → admin → commands → media →
chat. Registering a new command after the catch-alls will silently shadow it.

## Access control

- Users start unapproved; `/start` puts them in an admin approval queue.
- `/allow <id>` approves (and un-bans), `/revoke <id>` removes access,
  `/ban <id>` / `/unban <id>` control permanent bans.
- `/maintenance on|off` locks the bot for everyone except the admin.
- `/aistatus` tests every AI provider (API key present, live model list, tiny
  completion call) and reports the exact error per provider — use it first
  when chat says "All AI providers unavailable".
- Admin gets an extra 👑 Admin category in `/help` (button + `/help admin`).
