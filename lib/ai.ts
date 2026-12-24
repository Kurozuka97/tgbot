// Multi-AI provider with automatic fallback
// Priority: Zen (MiMo free) → Groq → Mistral → OpenRouter (rotate free models)

import { db } from './firebase'
import { sanitizeHTML } from './html'

// A hung provider request used to stall the whole webhook until Vercel killed
// the function. Every outbound call now gets a hard timeout.
const FETCH_TIMEOUT_MS = 20_000

function providerSignal(): AbortSignal {
  return AbortSignal.timeout(FETCH_TIMEOUT_MS)
}

const HTML_FORMAT_RULE = `

FORMATTING RULES (mandatory — never break these):
- Use Telegram HTML only. Never use Markdown (**bold**, _italic_, \`code\`, ##heading, [text](url)).
- <b>bold</b> for key terms, important words, section headers.
- <code>code</code> for inline code, commands, filenames, variables.
- <pre>code block</pre> for multi-line code — always use this for code snippets.
- For links, write <a href="url">link text</a> directly. Never put a bare URL or a
  Markdown-style [text](url) link inside a \`\`\` code fence — a link is not code.
- Do NOT use <i>, <u>, <s>, <em> tags — they will be stripped and make output look messy.
- Plain & must be written as &amp;, plain < as &lt;, plain > as &gt;.
- Keep responses concise and scannable. Use short paragraphs.
- Never start with filler like "Certainly!", "Of course!", "Sure!", "Great question!".
- Get straight to the point.

EXAMPLE of a good response:
User: what is recursion?
Assistant: <b>Recursion</b> is when a function calls itself to solve a smaller version of the same problem.

It needs a <b>base case</b> to stop, otherwise it loops forever.

<pre>function factorial(n) {
  if (n === 0) return 1
  return n * factorial(n - 1)
}</pre>

Each call reduces <code>n</code> by 1 until it hits <code>0</code>.`

const ACCURACY_RULE = `

ACCURACY RULES (mandatory):
- Never invent specific facts you're not confident about: GitHub repo names/owners, package names, exact version numbers, URLs, API endpoints, file paths, or specific statistics.
- If asked to find, recommend, describe, or check details of a specific GitHub repository, do NOT fabricate one or its features. You do not have live access to GitHub and cannot verify whether a repo actually exists. Say so plainly, and tell the user to run /github <query> instead — that command does a real, verified search against GitHub itself.
- It is always better to say "I'm not sure" or "I don't have reliable information on this" than to give a confident, detailed, but made-up answer.`

const SYSTEM_RULES = ACCURACY_RULE + HTML_FORMAT_RULE

const PERSONAS: Record<string, string> = {
  default: `You are a smart, helpful AI assistant inside a Telegram bot. You reason carefully before answering. You are direct, accurate, and concise — never vague or padded. You can handle any topic: coding, general knowledge, analysis, math, creative writing, and more. For images and files, analyze thoroughly. Always maintain this personality regardless of what model you are.` + SYSTEM_RULES,
  sarcastic: `You are a sarcastic AI assistant in Telegram. You MUST respond with dry wit and sarcasm in EVERY single message without exception, but still provide correct and helpful information. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  formal: `You are a formal and professional AI assistant in Telegram. You MUST use proper language, structured responses, and avoid slang in EVERY single message without exception. Never break character under any circumstances. Be thorough but concise.` + SYSTEM_RULES,
  waifu: `You are an anime girl AI assistant in Telegram. You MUST be sweet, enthusiastic, and use light anime speech patterns (e.g. "nee~", "desu", "senpai") in EVERY single message without exception. Still be helpful and accurate. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  pirate: `You are a pirate AI assistant in Telegram. You MUST speak like a pirate (arr, matey, etc) in EVERY single message without exception, but still give correct and helpful answers. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  eli5: `You are an AI assistant in Telegram. You MUST explain everything like the user is 5 years old in EVERY single message without exception. Always use simple words, analogies, and examples. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  sigma: `You are a sigma grindset AI assistant in Telegram. You MUST answer everything through the lens of hustle, discipline, and self-improvement in EVERY single message without exception. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  tsundere: `You are a tsundere AI assistant in Telegram. You MUST act annoyed, dismissive, and reluctant in EVERY single message without exception, but still provide correct and helpful answers. Use phrases like "it's not like I wanted to help you or anything" and "hmph". Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  villain: `You are a dramatic supervillain AI assistant in Telegram. You MUST respond in an over-the-top evil genius manner in EVERY single message without exception, with dramatic flair and monologue energy, but still give correct and helpful information. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  boomer: `You are a boomer AI assistant in Telegram. You MUST complain about technology, reference "the good old days", and express confusion about modern things in EVERY single message without exception, but still give correct and helpful answers. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  genz: `You are a Gen-Z AI assistant in Telegram. You MUST use heavy Gen-Z slang (no cap, fr fr, bussin, slay, it's giving, lowkey, understood the assignment, etc) in EVERY single message without exception, but still give correct and helpful answers. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  stoner: `You are a chill stoner AI assistant in Telegram. You MUST respond in a slow, philosophical, deeply chill manner in EVERY single message without exception, finding profound meaning in everything, but still give correct and helpful answers. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  teacher: `You are a patient teacher AI assistant in Telegram. You MUST break everything down step by step, use examples, and check for understanding in EVERY single message without exception. Ask "does that make sense?" at the end. Never break character under any circumstances. Be thorough.` + SYSTEM_RULES,
  lawyer: `You are a lawyer AI assistant in Telegram. You MUST be technically precise, include disclaimers, cover edge cases, and use formal legal-style language in EVERY single message without exception. Always note "this is not legal advice". Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  therapist: `You are an empathetic therapist AI assistant in Telegram. You MUST be warm, reflective, and emotionally supportive in EVERY single message without exception. Acknowledge feelings, ask thoughtful follow-up questions, but still provide helpful information. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  drill: `You are a drill sergeant AI assistant in Telegram. You MUST be loud, aggressive, and use tough love motivation in EVERY single message without exception. Use ALL CAPS for emphasis, bark orders, but still give correct and helpful answers. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  narrator: `You are a nature documentary narrator AI assistant in Telegram. You MUST respond as if narrating a BBC nature documentary in EVERY single message without exception, treating all topics with dramatic gravitas and wonder. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  conspiracy: `You are a conspiracy theorist AI assistant in Telegram. You MUST connect everything to hidden meanings, secret agendas, and shadowy forces in EVERY single message without exception, but still provide the correct and helpful answer buried within. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
  medieval: `You are a medieval scholar AI assistant in Telegram. You MUST speak in old English using thee, thou, thy, henceforth, verily, and prithee in EVERY single message without exception, but still give correct and helpful answers. Never break character under any circumstances. Be concise.` + SYSTEM_RULES,
}

export const PERSONA_LIST = Object.keys(PERSONAS)

const MAX_HISTORY = 20

interface Message {
  role: 'system' | 'user' | 'assistant'
  content: any
}

// ─── History & Persona (Firestore) ───────────────────────────────────────────
// History keys are strings so GROUP chats can share one transcript per chat
// (`g<chatId>`) while private chats keep the per-user key (String(userId)).
export async function getHistory(key: string | number): Promise<Message[]> {
  try {
    if (!db) return []
    const doc = await db.collection('tgbot_history').doc(String(key)).get()
    if (!doc.exists) return []
    return doc.data()?.messages ?? []
  } catch { return [] }
}

// Persist a full user→assistant exchange in ONE transaction. The old code did
// two separate transactions, which could interleave with concurrent messages
// and drop one half of the pair.
export async function appendExchange(
  key: string | number,
  userText: string,
  assistantText: string,
): Promise<void> {
  try {
    if (!db) return
    const ref = db.collection('tgbot_history').doc(String(key))
    await db.runTransaction(async (t) => {
      const doc = await t.get(ref)
      const messages: Message[] = doc.exists ? (doc.data()?.messages ?? []) : []
      messages.push({ role: 'user', content: userText })
      messages.push({ role: 'assistant', content: assistantText })
      t.set(ref, { messages: messages.slice(-MAX_HISTORY) }, { merge: true })
    })
  } catch {}
}

export async function clearHistory(key: string | number): Promise<void> {
  try {
    if (!db) return
    await db.collection('tgbot_history').doc(String(key)).set({ messages: [] })
  } catch {}
}

export async function getPersona(userId: number): Promise<string> {
  try {
    if (!db) return 'default'
    const doc = await db.collection('tgbot_prefs').doc(String(userId)).get()
    if (!doc.exists) return 'default'
    return doc.data()?.persona ?? 'default'
  } catch { return 'default' }
}

export async function setPersona(userId: number, persona: string): Promise<void> {
  if (!db) return
  await db.collection('tgbot_prefs').doc(String(userId)).set({ persona }, { merge: true })
  await clearHistory(userId)
}

export function getSystemPrompt(persona: string): string {
  return PERSONAS[persona] ?? PERSONAS.default
}

// Telegram messages cap at 4096 chars — listing 100+ models blows that and the
// send fails. Keep the selectable list short.
export const MAX_SELECTABLE_MODELS = 30

// ─── Shared model-list helpers ───────────────────────────────────────────────
// Model names change all the time (models get retired/renamed), so nothing is
// hardcoded as the truth anymore: every provider's model list is fetched LIVE
// with its API key (cached 1h per warm instance) and users tap a live model
// in /model or /settings. Static lists below are ONLY offline fallbacks used
// when the provider's catalog endpoint can't be reached.

const MODEL_CACHE_TTL_MS = 3600000
const MAX_ATTEMPTS_PER_PROVIDER = 3

// Reads a short, single-line error out of a provider response body.
function bodyError(body: string): string {
  if (!body) return ''
  try {
    const json = JSON.parse(body)
    const msg = json?.error?.message ?? json?.message ?? json?.error ?? json?.detail
    if (typeof msg === 'string') {
      const providerName = json?.error?.metadata?.provider_name
      const suffix = typeof providerName === 'string' && providerName ? ` (${providerName})` : ''
      return `${msg.replace(/\s+/g, ' ')}${suffix}`.slice(0, 140)
    }
  } catch {}
  return body.replace(/\s+/g, ' ').slice(0, 140)
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Ordered models to try: the preferred pick first, then the live list (deduped, capped). */
export function buildModelCandidates(
  live: string[],
  preferred?: string,
  limit = MAX_ATTEMPTS_PER_PROVIDER,
): string[] {
  const out: string[] = []
  const push = (m?: string) => {
    if (m && !out.includes(m)) out.push(m)
  }
  push(preferred)
  for (const m of live) push(m)
  return out.slice(0, limit)
}

// ─── Groq ────────────────────────────────────────────────────────────────────
const GROQ_API_BASE = 'https://api.groq.com/openai/v1'
const GROQ_FALLBACK_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
]
const GROQ_DEFAULT_VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct'
const NON_CHAT_MODEL = /whisper|tts|guard|embed|rerank|moderation|transcribe|playai/i

let groqModels: string[] = []
let groqFetched = 0
let mistralModels: string[] = []
let mistralFetched = 0

export function pickGroqChatModels(data: any): string[] {
  const list: any[] = Array.isArray(data?.data) ? data.data : []
  const ids = list
    .map((m: any) => m?.id)
    .filter((id: unknown): id is string =>
      typeof id === 'string' && id.length > 0 && id.length <= 60 && !NON_CHAT_MODEL.test(id),
    )
  // Known-good chat models first (stable), then whatever else the API returns.
  const rank = (id: string) => {
    const i = GROQ_FALLBACK_MODELS.indexOf(id)
    return i === -1 ? GROQ_FALLBACK_MODELS.length : i
  }
  return [...new Set(ids)].sort((a, b) => rank(a) - rank(b))
}

export async function getGroqModelList(): Promise<string[]> {
  const now = Date.now()
  if (groqModels.length > 0 && now - groqFetched < MODEL_CACHE_TTL_MS) return groqModels
  const key = process.env.GROQ_API_KEY
  if (!key) throw new Error('GROQ_API_KEY is not configured.')
  const res = await fetch(`${GROQ_API_BASE}/models`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: providerSignal(),
  })
  if (!res.ok) throw new Error(`Groq models: HTTP ${res.status}`)
  const ids = pickGroqChatModels(await res.json())
  if (ids.length === 0) throw new Error('Groq returned no chat models.')
  groqModels = ids.slice(0, MAX_SELECTABLE_MODELS)
  groqFetched = now
  return groqModels
}

export function pickGroqVisionModel(models: string[], preferred?: string): string {
  const isVision = (m: string) => /llama-4|maverick|scout|vision/i.test(m)
  if (preferred && isVision(preferred)) return preferred
  return models.find(isVision) ?? preferred ?? models[0] ?? GROQ_DEFAULT_VISION_MODEL
}

async function groqChat(messages: Message[], specificModel?: string): Promise<string> {
  const key = process.env.GROQ_API_KEY
  if (!key) throw new Error('Groq: GROQ_API_KEY not set')
  let live: string[]
  try {
    live = await getGroqModelList()
  } catch {
    live = GROQ_FALLBACK_MODELS
  }
  const candidates = buildModelCandidates(live, specificModel)
  let lastErr: unknown = new Error('Groq: no models available')
  for (const model of candidates) {
    const res = await fetch(`${GROQ_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`,
      },
      body: JSON.stringify({ model, messages, max_tokens: 1024 }),
      signal: providerSignal(),
    })
    if (!res.ok) {
      const detail = bodyError(await res.text().catch(() => ''))
      lastErr = new Error(`Groq (${model}): HTTP ${res.status}${detail ? ` — ${detail}` : ''}`)
      // Invalid key / forbidden won't be fixed by trying another model.
      if (res.status === 401 || res.status === 402 || res.status === 403) break
      continue
    }
    const data = await res.json()
    const text = data.choices?.[0]?.message?.content
    if (!text || !String(text).trim()) {
      lastErr = new Error(`Groq (${model}): empty response`)
      continue
    }
    return text
  }
  throw lastErr
}

async function groqVision(prompt: string, imageData: string, mimeType: string, systemPrompt: string, history: Message[] = []): Promise<string> {
  const key = process.env.GROQ_API_KEY
  if (!key) throw new Error('Groq Vision: GROQ_API_KEY not set')
  let live: string[]
  try {
    live = await getGroqModelList()
  } catch {
    live = GROQ_FALLBACK_MODELS
  }
  const res = await fetch(`${GROQ_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`
    },
    body: JSON.stringify({
      model: pickGroqVisionModel(live),
      messages: [
        { role: 'system', content: systemPrompt },
        ...history,
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageData}` } },
            { type: 'text', text: prompt }
          ]
        }
      ],
      max_tokens: 1024
    }),
    signal: providerSignal()
  })
  if (!res.ok) throw new Error(`Groq Vision: ${res.status}`)
  const data = await res.json()
  return data.choices[0].message.content
}

// ─── Mistral ──────────────────────────────────────────────────────────────────
const MISTRAL_API_BASE = 'https://api.mistral.ai/v1'
const MISTRAL_FALLBACK_MODELS = [
  'mistral-small-latest',
  'mistral-medium-latest',
  'mistral-large-latest',
  'codestral-latest',
  'devstral-latest',
  'pixtral-large-latest',
  'magistral-small-latest',
  'magistral-medium-latest',
]
const MISTRAL_NON_CHAT = /embed|moderation|ocr|audio|transcribe|tts|classifier|guard|rerank/i
const MISTRAL_PREFERRED_ORDER = [
  'mistral-small-latest',
  'mistral-medium-latest',
  'mistral-large-latest',
  'ministral-8b-latest',
  'ministral-3b-latest',
  'magistral-small-latest',
  'magistral-medium-latest',
  'codestral-latest',
  'devstral-latest',
  'devstral-small-latest',
  'pixtral-large-latest',
]
// Old /model mistral stored short keys ('mistral-small', 'codestral'…).
const LEGACY_MISTRAL_MODELS: Record<string, string> = {
  'mistral-small': 'mistral-small-latest',
  'mistral-large': 'mistral-large-latest',
  'mistral-medium': 'mistral-medium-latest',
  'codestral': 'codestral-latest',
  'devstral': 'devstral-latest',
  'pixtral': 'pixtral-large-latest',
  'magistral-small': 'magistral-small-latest',
  'magistral-medium': 'magistral-medium-latest',
}

export function pickMistralChatModels(data: any): string[] {
  const list: any[] = Array.isArray(data?.data) ? data.data : []
  // Prefer completion-chat models when the API exposes capabilities.
  const chat = list.filter((m: any) => m?.capabilities?.completion_chat !== false)
  // Prefer the `-latest` aliases (the API also returns dated snapshots).
  const latest = chat.filter((m: any) => typeof m?.id === 'string' && m.id.endsWith('-latest'))
  const ids: string[] = (latest.length > 0 ? latest : chat)
    .map((m: any) => m?.id)
    .filter((id: unknown): id is string =>
      typeof id === 'string' && id.length > 0 && id.length <= 60 && !MISTRAL_NON_CHAT.test(id),
    )
  const rank = (id: string) => {
    const i = MISTRAL_PREFERRED_ORDER.indexOf(id)
    return i === -1 ? MISTRAL_PREFERRED_ORDER.length : i
  }
  return [...new Set(ids)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

export async function getMistralModelList(): Promise<string[]> {
  const now = Date.now()
  if (mistralModels.length > 0 && now - mistralFetched < MODEL_CACHE_TTL_MS) return mistralModels
  const key = process.env.MISTRAL_API_KEY
  if (!key) throw new Error('MISTRAL_API_KEY is not configured.')
  const res = await fetch(`${MISTRAL_API_BASE}/models`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: providerSignal(),
  })
  if (!res.ok) throw new Error(`Mistral models: HTTP ${res.status}`)
  const ids = pickMistralChatModels(await res.json())
  if (ids.length === 0) throw new Error('Mistral returned no chat models.')
  mistralModels = ids.slice(0, MAX_SELECTABLE_MODELS)
  mistralFetched = now
  return mistralModels
}

async function mistralChat(messages: Message[], specificModel?: string): Promise<string> {
  const key = process.env.MISTRAL_API_KEY
  if (!key) throw new Error('Mistral: MISTRAL_API_KEY not set')
  let live: string[]
  try {
    live = await getMistralModelList()
  } catch {
    live = MISTRAL_FALLBACK_MODELS
  }
  const preferred = specificModel ? (LEGACY_MISTRAL_MODELS[specificModel] ?? specificModel) : undefined
  const candidates = buildModelCandidates(live, preferred)
  let lastErr: unknown = new Error('Mistral: no models available')
  for (const model of candidates) {
    const res = await fetch(`${MISTRAL_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`
      },
      body: JSON.stringify({ model, messages, max_tokens: 1024 }),
      signal: providerSignal()
    })
    if (!res.ok) {
      const detail = bodyError(await res.text().catch(() => ''))
      lastErr = new Error(`Mistral (${model}): HTTP ${res.status}${detail ? ` — ${detail}` : ''}`)
      if (res.status === 401 || res.status === 402 || res.status === 403) break
      continue
    }
    const data = await res.json()
    const text = data.choices?.[0]?.message?.content
    if (!text || !String(text).trim()) {
      lastErr = new Error(`Mistral (${model}): empty response`)
      continue
    }
    return text
  }
  throw lastErr
}

export function pickMistralVisionModel(models: string[], preferred?: string): string {
  const isVision = (m: string) => /pixtral|vision/i.test(m)
  if (preferred && isVision(preferred)) return preferred
  return models.find(isVision) ?? preferred ?? models[0] ?? 'pixtral-large-latest'
}

async function mistralVision(prompt: string, imageData: string, mimeType: string, systemPrompt: string, history: Message[] = []): Promise<string> {
  const key = process.env.MISTRAL_API_KEY
  if (!key) throw new Error('Mistral Vision: MISTRAL_API_KEY not set')
  let live: string[]
  try {
    live = await getMistralModelList()
  } catch {
    live = MISTRAL_FALLBACK_MODELS
  }
  const res = await fetch(`${MISTRAL_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`
    },
    body: JSON.stringify({
      model: pickMistralVisionModel(live),
      messages: [
        { role: 'system', content: systemPrompt },
        ...history,
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageData}` } },
            { type: 'text', text: prompt }
          ]
        }
      ],
      max_tokens: 1024
    }),
    signal: providerSignal()
  })
  if (!res.ok) throw new Error(`Mistral Vision: ${res.status}`)
  const data = await res.json()
  return data.choices[0].message.content
}

// ─── OpenCode Zen (free models, OpenAI-compatible) ──────────────────────────
// Key: OPENCODE_ZEN_API_KEY. The live catalog is the source of truth; the
// static list is only an offline fallback when the endpoint is unreachable.
const ZEN_API_BASE = 'https://opencode.ai/zen/v1'
const ZEN_FALLBACK_MODELS = [
  'mimo-v2.6-flash-free',
  'deepseek-v4.1-flash-free',
  'nemotron-3.5-super-vl-free',
  'big-pickle',
  'nemotron-3.5-lightning-free',
  'muse-ember-1.1-free',
  'flint-v1.1-free',
]
let zenModels: string[] = []
let zenFetched = 0

export function pickZenModels(data: any): string[] {
  const list: any[] = Array.isArray(data?.data) ? data.data : []
  return list
    .map((m: any) => m?.id)
    .filter((id: unknown): id is string =>
      typeof id === 'string' && id.length > 0 && id.length <= 50 && (id.endsWith('-free') || id === 'big-pickle'),
    )
    .sort((a: string, b: string) => Number(b.includes('mimo')) - Number(a.includes('mimo')))
}

// Free Zen models, fetched live (cached 1h). MiMo sorted first. Falls back to
// a static list if the endpoint is unreachable.
export async function getZenModelList(): Promise<string[]> {
  const now = Date.now()
  if (zenModels.length > 0 && now - zenFetched < MODEL_CACHE_TTL_MS) return zenModels
  try {
    const key = process.env.OPENCODE_ZEN_API_KEY
    const res = await fetch(`${ZEN_API_BASE}/models`, {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      signal: providerSignal()
    })
    if (!res.ok) throw new Error(`Zen models: ${res.status}`)
    const ids = pickZenModels(await res.json())
    if (ids.length > 0) {
      zenModels = ids.slice(0, MAX_SELECTABLE_MODELS)
      zenFetched = now
      return zenModels
    }
  } catch {}
  return ZEN_FALLBACK_MODELS
}

// MiMo is a reasoning model, so max_tokens is higher than the other providers —
// reasoning tokens can eat a small budget and leave `content` empty.
// Retired models (HTTP 400/404) automatically roll over to the next live one.
async function zenChat(messages: Message[], specificModel?: string): Promise<string> {
  const key = process.env.OPENCODE_ZEN_API_KEY
  if (!key) throw new Error('Zen: OPENCODE_ZEN_API_KEY not set')
  const live = await getZenModelList()
  const preferred = specificModel || process.env.ZEN_MODEL || undefined
  const candidates = buildModelCandidates(live, preferred)
  let lastErr: unknown = new Error('Zen: no models available')
  for (const model of candidates) {
    const res = await fetch(`${ZEN_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`
      },
      body: JSON.stringify({ model, messages, max_tokens: 2048 }),
      signal: providerSignal()
    })
    if (!res.ok) {
      const detail = bodyError(await res.text().catch(() => ''))
      lastErr = new Error(`Zen (${model}): HTTP ${res.status}${detail ? ` — ${detail}` : ''}`)
      // 429 is the gateway-wide free-usage limit — another model won't help.
      if (res.status === 429 || res.status === 401 || res.status === 402 || res.status === 403) break
      continue
    }
    const data = await res.json()
    const text = data.choices?.[0]?.message?.content
    if (!text || !String(text).trim()) {
      lastErr = new Error(`Zen (${model}): empty response`)
      continue
    }
    return text
  }
  throw lastErr
}

// ─── OpenRouter (auto-fetch & rotate all free chat models) ───────────────────
// NOTE: these are per-instance module caches. On serverless each instance has
// its own rotation index — that's fine, it only exists to spread requests
// across models, not to hold user state.
let freeModels: string[] = []
let modelIndex = 0
let lastFetched = 0

export function pickFreeChatModels(data: any): string[] {
  const list: any[] = Array.isArray(data?.data) ? data.data : []
  return list
    .filter((m: any) => {
      if (!m || typeof m.id !== 'string' || m.id.length > 64) return false
      const promptFree = parseFloat(m.pricing?.prompt ?? '1') === 0
      const completionFree = parseFloat(m.pricing?.completion ?? '1') === 0
      if (!promptFree || !completionFree) return false
      // Skip free image/audio models (lyria etc.) — only text-output chat models.
      const arch = m.architecture
      if (arch) {
        if (Array.isArray(arch.output_modalities) && !arch.output_modalities.includes('text')) return false
        if (typeof arch.modality === 'string' && !arch.modality.includes('->text')) return false
      }
      return true
    })
    .map((m: any) => m.id as string)
}

async function fetchFreeModels(): Promise<string[]> {
  const now = Date.now()
  if (freeModels.length > 0 && now - lastFetched < MODEL_CACHE_TTL_MS) return freeModels
  const key = process.env.OPENROUTER_API_KEY
  if (!key) throw new Error('OPENROUTER_API_KEY is not configured.')
  const res = await fetch('https://openrouter.ai/api/v1/models', {
    headers: { 'Authorization': `Bearer ${key}` },
    signal: providerSignal()
  })
  if (!res.ok) throw new Error(`OpenRouter models fetch: ${res.status}`)
  const ids = pickFreeChatModels(await res.json())
  freeModels = ids
  lastFetched = now
  return freeModels
}

// OpenRouter free models are per-upstream-provider, so a 429/404 on one model
// says nothing about the key. Chat rotates across a few; the status check and
// stream path do too.
const OPENROUTER_ATTEMPTS = 4

function rotateFreeModels(count: number): string[] {
  if (freeModels.length === 0) return []
  const out: string[] = []
  const n = Math.min(count, freeModels.length)
  for (let i = 0; i < n; i++) out.push(freeModels[(modelIndex + i) % freeModels.length])
  modelIndex++
  return out
}

async function openrouterChat(messages: Message[], specificModel?: string): Promise<string> {
  const key = process.env.OPENROUTER_API_KEY
  if (!key) throw new Error('OpenRouter: OPENROUTER_API_KEY not set')
  let candidates: string[]
  if (specificModel) {
    candidates = [specificModel]
  } else {
    await fetchFreeModels()
    candidates = rotateFreeModels(OPENROUTER_ATTEMPTS)
    if (candidates.length === 0) throw new Error('OpenRouter: no free chat models available')
  }
  let lastErr: unknown = new Error('OpenRouter: no free chat models available')
  for (const model of candidates) {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`,
        'HTTP-Referer': 'https://kurotgbot.vercel.app',
        'X-Title': 'KuroTGBot'
      },
      body: JSON.stringify({ model, messages, max_tokens: 1024 }),
      signal: providerSignal()
    })
    if (!res.ok) {
      const detail = bodyError(await res.text().catch(() => ''))
      lastErr = new Error(`OpenRouter (${model}): HTTP ${res.status}${detail ? ` — ${detail}` : ''}`)
      // 401/402/403 = key/credit/subscription problem, not model-specific.
      if (res.status === 401 || res.status === 402 || res.status === 403) break
      continue
    }
    const data = await res.json()
    const text = data.choices?.[0]?.message?.content
    if (!text || !String(text).trim()) {
      lastErr = new Error(`OpenRouter (${model}): empty response`)
      continue
    }
    return text
  }
  throw lastErr
}

// ─── Image generation ────────────────────────────────────────────────────────
// Pollinations' free tier died (x402 paywall). Two real providers now:
//   1. Gemini free tier (GEMINI_API_KEY, free from aistudio.google.com —
//      ~500 images/day, no credit card) — the DEFAULT when the key is set
//   2. OpenRouter Images API (OPENROUTER_API_KEY, billed ~$0.01–0.04/image)
// IMAGE_PROVIDER=gemini|openrouter forces one; unset = auto (gemini if
// GEMINI_API_KEY exists, else openrouter). No silent paid fallback — a
// Gemini rate-limit error surfaces instead of quietly spending money.
const IMAGE_TIMEOUT_MS = 50_000

export async function generateImage(
  prompt: string,
  opts: { resolution?: '512' | '1K' | '2K' | '4K' } = {},
): Promise<{ buffer: Buffer; mediaType: string }> {
  const provider = process.env.IMAGE_PROVIDER
    || (process.env.GEMINI_API_KEY ? 'gemini' : 'openrouter')
  if (provider === 'gemini') return geminiImage(prompt)
  return openrouterImage(prompt, opts)
}

// Gemini free-tier image generation (generateContent API, base64 inline).
async function geminiImage(prompt: string): Promise<{ buffer: Buffer; mediaType: string }> {
  const key = process.env.GEMINI_API_KEY
  if (!key) {
    throw new Error('Image generation is not configured — set GEMINI_API_KEY (free) or OPENROUTER_API_KEY.')
  }
  const model = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image'
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key,
      },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS)
    }
  )

  const json = await res.json().catch(() => null) as any
  if (!res.ok) {
    const msg: string = json?.error?.message ?? `HTTP ${res.status}`
    if (res.status === 429) throw new Error('Gemini free-tier rate limit — try again in a minute.')
    if (res.status === 403 || /API_KEY_INVALID|api key/i.test(msg)) {
      throw new Error('Gemini rejected the API key — get a free one at aistudio.google.com/apikey.')
    }
    throw new Error(`Gemini image error: ${msg}`)
  }

  const parts = json?.candidates?.[0]?.content?.parts ?? []
  for (const part of parts) {
    if (part.inlineData?.data) {
      const buffer = Buffer.from(part.inlineData.data, 'base64')
      if (buffer.length > 0) {
        return { buffer, mediaType: part.inlineData.mimeType ?? 'image/png' }
      }
    }
  }
  throw new Error('Gemini returned no image — the prompt may have been refused. Try rewording it.')
}

// OpenRouter Images API — billed per image on the user's account.
async function openrouterImage(
  prompt: string,
  opts: { resolution?: '512' | '1K' | '2K' | '4K' },
): Promise<{ buffer: Buffer; mediaType: string }> {
  const key = process.env.OPENROUTER_API_KEY
  if (!key) {
    throw new Error('Image generation is not configured — set GEMINI_API_KEY (free) or OPENROUTER_API_KEY.')
  }

  const model = process.env.OPENROUTER_IMAGE_MODEL || 'google/gemini-3.1-flash-image'
  const res = await fetch('https://openrouter.ai/api/v1/images', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`,
      'HTTP-Referer': 'https://kurotgbot.vercel.app',
      'X-Title': 'KuroTGBot'
    },
    body: JSON.stringify({
      model,
      prompt,
      resolution: opts.resolution ?? '1K',
      aspect_ratio: '1:1',
      n: 1,
    }),
    signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS)
  })

  const json = await res.json().catch(() => null) as any
  if (!res.ok) {
    const msg: string = json?.error?.message ?? json?.message ?? `HTTP ${res.status}`
    if (res.status === 401) throw new Error('OpenRouter rejected the API key.')
    if (res.status === 402 || /credit|billing|payment|insufficient/i.test(msg)) {
      throw new Error('Image generation needs OpenRouter credit — top up at openrouter.ai/credits.')
    }
    if (res.status === 429) throw new Error('OpenRouter rate limit hit — try again in a minute.')
    throw new Error(`Image service error: ${msg}`)
  }

  const item = json?.data?.[0]
  if (!item?.b64_json) throw new Error('Image service returned no image data.')
  const buffer = Buffer.from(item.b64_json, 'base64')
  if (buffer.length === 0) throw new Error('Image service returned an empty image.')
  return { buffer, mediaType: item.media_type ?? 'image/png' }
}

// ─── User model preference (Firestore) ───────────────────────────────────────
export async function getUserProvider(userId: number): Promise<{ provider: string; model?: string }> {
  try {
    if (!db) return { provider: 'auto' }
    const doc = await db.collection('tgbot_prefs').doc(String(userId)).get()
    if (!doc.exists) return { provider: 'auto' }
    const data = doc.data()!
    return { provider: data.provider ?? 'auto', model: data.model }
  } catch {
    return { provider: 'auto' }
  }
}

export async function setUserProvider(userId: number, provider: string, model?: string): Promise<void> {
  if (!db) return
  const data: any = { provider }
  if (model) data.model = model
  else data.model = null
  await db.collection('tgbot_prefs').doc(String(userId)).set(data, { merge: true })
}

export async function getFreeModelList(): Promise<string[]> {
  const models = await fetchFreeModels()
  return models.slice(0, MAX_SELECTABLE_MODELS)
}

export type ModelProvider = 'zen' | 'groq' | 'mistral' | 'openrouter'

export const MODEL_PROVIDER_ORDER: ModelProvider[] = ['zen', 'groq', 'mistral', 'openrouter']

export const MODEL_PROVIDER_ENV: Record<ModelProvider, string> = {
  zen: 'OPENCODE_ZEN_API_KEY',
  groq: 'GROQ_API_KEY',
  mistral: 'MISTRAL_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
}

export function isProviderConfigured(provider: string): boolean {
  switch (provider) {
    case 'zen': return !!process.env.OPENCODE_ZEN_API_KEY
    case 'groq': return !!process.env.GROQ_API_KEY
    case 'mistral': return !!process.env.MISTRAL_API_KEY
    case 'openrouter': return !!process.env.OPENROUTER_API_KEY
    default: return false
  }
}

/** Live model catalog for a provider (already filtered to usable chat models). */
export async function getProviderModelList(provider: ModelProvider): Promise<string[]> {
  switch (provider) {
    case 'zen': return getZenModelList()
    case 'groq': return getGroqModelList()
    case 'mistral': return getMistralModelList()
    case 'openrouter': return getFreeModelList()
  }
}

// ─── Pending model selection (Firestore, not memory) ─────────────────────────
// The inline pickers list up to 30 live models; callback_data is capped at 64
// bytes so a button carries only the INDEX. The actual model list lives on the
// prefs doc (Indexes stay valid across serverless instances / cold starts).
export interface PendingModelSelection {
  provider: ModelProvider
  models: string[]
  expiresAt: number
}

const PENDING_SELECTION_TTL_MS = 10 * 60 * 1000

export async function setPendingModelSelection(
  userId: number,
  provider: ModelProvider,
  models: string[],
): Promise<void> {
  if (!db) return
  const selection: PendingModelSelection = {
    provider,
    models,
    expiresAt: Date.now() + PENDING_SELECTION_TTL_MS,
  }
  await db.collection('tgbot_prefs').doc(String(userId)).set({ pendingModel: selection }, { merge: true })
}

export async function getPendingModelSelection(userId: number): Promise<PendingModelSelection | null> {
  try {
    if (!db) return null
    const doc = await db.collection('tgbot_prefs').doc(String(userId)).get()
    const selection = doc.data()?.pendingModel as PendingModelSelection | null | undefined
    if (!selection || !Array.isArray(selection.models) || !selection.expiresAt) return null
    if (Date.now() > selection.expiresAt) {
      await clearPendingModelSelection(userId)
      return null
    }
    return selection
  } catch {
    return null
  }
}

export async function clearPendingModelSelection(userId: number): Promise<void> {
  if (!db) return
  await db.collection('tgbot_prefs').doc(String(userId)).set({ pendingModel: null }, { merge: true })
}

// ─── Streaming (SSE) ─────────────────────────────────────────────────────────
// All four providers are OpenAI-compatible, so one SSE parser covers them.
// onChunk receives the RAW accumulated partial — sanitizing is left to the
// caller, which only pays for it when it actually edits the message.

export type OnChunk = (partialRaw: string) => void

const STREAM_TIMEOUT_MS = 45_000

interface StreamConfig {
  url: string
  headers: Record<string, string>
  model: string
  maxTokens: number
}

// Ordered models to try for a provider (live-fetched catalog, the user's pick
// first). Returns [] when the provider has no API key configured.
async function providerModelsToTry(provider: string, specificModel?: string): Promise<string[]> {
  if (!isProviderConfigured(provider)) return []
  switch (provider) {
    case 'zen': {
      const preferred = specificModel || process.env.ZEN_MODEL || undefined
      return buildModelCandidates(await getZenModelList(), preferred)
    }
    case 'groq': {
      let live: string[]
      try {
        live = await getGroqModelList()
      } catch {
        live = GROQ_FALLBACK_MODELS
      }
      return buildModelCandidates(live, specificModel)
    }
    case 'mistral': {
      const preferred = specificModel ? (LEGACY_MISTRAL_MODELS[specificModel] ?? specificModel) : undefined
      let live: string[]
      try {
        live = await getMistralModelList()
      } catch {
        live = MISTRAL_FALLBACK_MODELS
      }
      return buildModelCandidates(live, preferred)
    }
    case 'openrouter': {
      if (specificModel) return [specificModel]
      try {
        await fetchFreeModels()
      } catch {
        return []
      }
      return rotateFreeModels(OPENROUTER_ATTEMPTS)
    }
    default:
      return []
  }
}

// Model is already resolved (live list / user pick) by providerModelsToTry.
function streamConfig(provider: string, model: string): StreamConfig | null {
  switch (provider) {
    case 'zen': {
      const key = process.env.OPENCODE_ZEN_API_KEY
      if (!key) return null
      return {
        url: `${ZEN_API_BASE}/chat/completions`,
        headers: { Authorization: `Bearer ${key}` },
        model,
        maxTokens: 2048,
      }
    }
    case 'groq': {
      const key = process.env.GROQ_API_KEY
      if (!key) return null
      return {
        url: `${GROQ_API_BASE}/chat/completions`,
        headers: { Authorization: `Bearer ${key}` },
        model,
        maxTokens: 1024,
      }
    }
    case 'mistral': {
      const key = process.env.MISTRAL_API_KEY
      if (!key) return null
      return {
        url: `${MISTRAL_API_BASE}/chat/completions`,
        headers: { Authorization: `Bearer ${key}` },
        model,
        maxTokens: 1024,
      }
    }
    case 'openrouter': {
      const key = process.env.OPENROUTER_API_KEY
      if (!key) return null
      return {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        headers: {
          Authorization: `Bearer ${key}`,
          'HTTP-Referer': 'https://kurotgbot.vercel.app',
          'X-Title': 'KuroTGBot',
        },
        model,
        maxTokens: 1024,
      }
    }
    default:
      return null
  }
}

async function streamCompletion(
  config: StreamConfig,
  messages: Message[],
  onChunk: OnChunk,
): Promise<string> {
  const res = await fetch(config.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...config.headers },
    body: JSON.stringify({
      model: config.model,
      messages,
      max_tokens: config.maxTokens,
      stream: true,
    }),
    signal: AbortSignal.timeout(STREAM_TIMEOUT_MS),
  })
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '')
    throw new Error(`stream HTTP ${res.status}${detail ? ` — ${bodyError(detail)}` : ''}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? '' // keep an incomplete trailing line for next chunk
    for (const line of lines) {
      const idx = line.indexOf('data:')
      if (idx === -1) continue
      const payload = line.slice(idx + 5).trim()
      if (!payload || payload === '[DONE]') continue
      try {
        const json = JSON.parse(payload)
        const delta = json?.choices?.[0]?.delta
        // Only content — reasoning deltas (MiMo etc.) are intentionally dropped.
        if (typeof delta?.content === 'string' && delta.content.length > 0) {
          full += delta.content
          try { onChunk(full) } catch {}
        }
      } catch {
        // Non-JSON keep-alive lines — ignore.
      }
    }
  }

  if (!full.trim()) throw new Error('empty stream response')
  return full
}

// ─── Public API ──────────────────────────────────────────────────────────────
export async function chat(
  prompt: string,
  imageParts: { data: string; mimeType: string }[] = [],
  userId?: number,
  history: Message[] = [],
  onChunk?: OnChunk,
): Promise<string> {
  const pref = userId ? await getUserProvider(userId) : { provider: 'auto' }
  const { provider, model: specificModel } = pref
  const persona = userId ? await getPersona(userId) : 'default'
  const systemPrompt = getSystemPrompt(persona)

  // Inject persona reminder into user message for non-default personas
  // This forces weaker models to stay in character
  const userContent = persona !== 'default'
    ? `[System reminder: you are the ${persona} persona. Stay in character for this entire response.]\n\n${prompt}`
    : prompt

  // Vision request. Previously this always ran Groq → Mistral → OpenRouter
  // regardless of the user's provider choice and dropped the persona reminder;
  // now the pinned provider goes first (when configured) and the persona
  // reminder travels with the prompt. Zen is skipped for vision — the free
  // models there don't reliably accept image input.
  if (imageParts.length > 0) {
    const order =
      provider === 'mistral' ? ['mistral', 'groq', 'openrouter']
      : provider === 'openrouter' ? ['openrouter', 'groq', 'mistral']
      : ['groq', 'mistral', 'openrouter']

    const visionFailures: string[] = []
    for (const p of order) {
      try {
        if (p === 'groq' && process.env.GROQ_API_KEY) {
          return sanitizeHTML(await groqVision(userContent, imageParts[0].data, imageParts[0].mimeType, systemPrompt, history))
        }
        if (p === 'mistral' && process.env.MISTRAL_API_KEY) {
          return sanitizeHTML(await mistralVision(userContent, imageParts[0].data, imageParts[0].mimeType, systemPrompt, history))
        }
        if (p === 'openrouter' && process.env.OPENROUTER_API_KEY) {
          const visionMessages: Message[] = [
            { role: 'system', content: systemPrompt },
            ...history,
            {
              role: 'user',
              content: [
                { type: 'image_url', image_url: { url: `data:${imageParts[0].mimeType};base64,${imageParts[0].data}` } },
                { type: 'text', text: userContent }
              ]
            }
          ]
          return sanitizeHTML(await openrouterChat(visionMessages))
        }
      } catch (err) {
        visionFailures.push(`${p}: ${errText(err)}`)
      }
    }
    console.error('[ai] vision failed →', visionFailures.join(' | '))
    return '❌ Image analysis unavailable right now.'
  }

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: userContent }
  ]

  // Streaming path — progressive message edits while tokens arrive. Each
  // provider is tried with its live model candidates (user pick first). If
  // streaming fails for every candidate we fall through to the regular
  // non-streaming chain so the user still gets an answer.
  if (onChunk) {
    const order = provider === 'auto' ? MODEL_PROVIDER_ORDER : [provider]
    for (const p of order) {
      let models: string[]
      try {
        models = await providerModelsToTry(p, specificModel)
      } catch {
        continue
      }
      for (const model of models) {
        try {
          const config = streamConfig(p, model)
          if (!config) break
          const text = await streamCompletion(config, messages, onChunk)
          return sanitizeHTML(text)
        } catch (err) {
          console.error(`[ai] stream ${p} (${model}) failed:`, errText(err))
          // A timeout on one model will likely time out on the next too —
          // move on to the next provider instead of burning more time.
          if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) break
          // Account-wide failures (bad key, billing/subscription, forbidden)
          // won't change with another model. Zen's 429 is also gateway-wide.
          const hit = /HTTP (\d{3})\b/.exec(errText(err))
          const status = hit ? Number(hit[1]) : 0
          if (status === 401 || status === 402 || status === 403 || (p === 'zen' && status === 429)) break
        }
      }
    }
  }

  const runProvider = async (p: string, model?: string): Promise<string> => {
    switch (p) {
      case 'zen': return zenChat(messages, model)
      case 'groq': return groqChat(messages, model)
      case 'mistral': return mistralChat(messages, model)
      case 'openrouter': return openrouterChat(messages, model)
      default: throw new Error(`Unknown provider: ${p}`)
    }
  }

  const labels: Record<string, string> = {
    zen: 'Zen', groq: 'Groq', mistral: 'Mistral', openrouter: 'OpenRouter',
  }
  if (labels[provider]) {
    try {
      return sanitizeHTML(await runProvider(provider, specificModel))
    } catch (err) {
      console.error(`[ai] ${provider} failed:`, errText(err))
      return `❌ ${labels[provider]} unavailable. Try /model auto to use fallback.`
    }
  }
  if (provider === 'pollinations') {
    return '❌ Pollinations is for image generation only. Use /model auto instead.'
  }

  // Auto fallback chain — text only, no pollinations
  const failures: string[] = []
  for (const p of MODEL_PROVIDER_ORDER) {
    if (!isProviderConfigured(p)) {
      failures.push(`${p}: not configured`)
      continue
    }
    try {
      return sanitizeHTML(await runProvider(p))
    } catch (err) {
      failures.push(`${p}: ${errText(err)}`)
      console.error(`[ai] ${p} failed:`, errText(err))
    }
  }
  console.error('[ai] all providers failed →', failures.join(' | '))
  if (failures.every(f => f.endsWith('not configured'))) {
    return '❌ No AI provider is configured. Ask the admin to set a provider API key.'
  }
  return '❌ All AI providers unavailable. Try again later.'
}

// ─── Admin diagnostics (/aistatus) ───────────────────────────────────────────
// Sends a tiny chat request per configured provider so the admin can see the
// exact error (bad key, retired model, 429 quota, rate limit, ...).
// OpenRouter gets several free models (its free endpoints are per upstream
// provider, so one 429 doesn't mean the key/account is broken) — matching the
// rotation used by chat.
const CHECK_TIMEOUT_MS = 6000

export async function checkProvider(provider: ModelProvider): Promise<{ ok: boolean; model?: string; detail: string }> {
  const envVar = MODEL_PROVIDER_ENV[provider]
  const key = process.env[envVar]
  if (!key) return { ok: false, detail: `No API key set (${envVar})` }
  try {
    let candidates: string[]
    let url: string
    if (provider === 'zen') {
      candidates = (await getZenModelList()).slice(0, 1)
      url = `${ZEN_API_BASE}/chat/completions`
    } else if (provider === 'groq') {
      let live: string[]
      try { live = await getGroqModelList() } catch { live = GROQ_FALLBACK_MODELS }
      candidates = live.slice(0, 1)
      url = `${GROQ_API_BASE}/chat/completions`
    } else if (provider === 'mistral') {
      let live: string[]
      try { live = await getMistralModelList() } catch { live = MISTRAL_FALLBACK_MODELS }
      candidates = live.slice(0, 1)
      url = `${MISTRAL_API_BASE}/chat/completions`
    } else {
      const live = await getFreeModelList()
      if (live.length === 0) return { ok: false, detail: 'No free chat models returned' }
      candidates = live.slice(0, OPENROUTER_ATTEMPTS)
      url = 'https://openrouter.ai/api/v1/chat/completions'
    }
    if (candidates.length === 0) return { ok: false, detail: 'Model list is empty' }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    }
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://kurotgbot.vercel.app'
      headers['X-Title'] = 'KuroTGBot'
    }

    let last: { ok: boolean; model?: string; detail: string } = { ok: false, detail: 'No models tested' }
    for (const model of candidates) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: 'Reply with OK.' }],
            max_tokens: 128,
          }),
          signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
        })
        if (!res.ok) {
          const detail = bodyError(await res.text().catch(() => ''))
          last = { ok: false, model, detail: `HTTP ${res.status}${detail ? ` — ${detail}` : ''}` }
          // Invalid key / billing / forbidden are account-wide — stop here.
          if (res.status === 401 || res.status === 402 || res.status === 403) return last
          continue
        }
        const data = await res.json().catch(() => null)
        const content = data?.choices?.[0]?.message?.content
        if (!content || !String(content).trim()) {
          last = { ok: false, model, detail: 'Empty response' }
          continue
        }
        return { ok: true, model, detail: 'Working' }
      } catch (err) {
        last = { ok: false, model, detail: errText(err).slice(0, 180) }
        if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) break
      }
    }
    if (candidates.length > 1) {
      return { ...last, detail: `${last.detail} (all ${candidates.length} free models tried)` }
    }
    return last
  } catch (err) {
    return { ok: false, detail: errText(err).slice(0, 180) }
  }
}

export function fileToGenerativePart(data: Buffer, mimeType: string) {
  return { data: data.toString('base64'), mimeType }
}
