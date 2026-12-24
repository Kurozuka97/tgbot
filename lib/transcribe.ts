// Voice-message → text via Groq's Whisper endpoint.
// whisper-large-v3-turbo is FREE on Groq's API tier, which fits this bot's
// existing GROQ_API_KEY setup — no extra signup needed.

const TRANSCRIBE_TIMEOUT_MS = 30_000
const GROQ_TRANSCRIBE_URL = 'https://api.groq.com/openai/v1/audio/transcriptions'
const MODEL = 'whisper-large-v3-turbo'

export async function transcribeAudio(
  buffer: Buffer,
  mimeType: string,
  fileName = 'voice.ogg',
): Promise<string> {
  const key = process.env.GROQ_API_KEY
  if (!key) {
    throw new Error('Voice transcription needs GROQ_API_KEY to be configured.')
  }

  const form = new FormData()
  // Uint8Array copy — Buffer works too but a plain view keeps TS's
  // BlobPart typing happy across lib versions.
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), fileName)
  form.append('model', MODEL)
  form.append('response_format', 'json')

  const res = await fetch(GROQ_TRANSCRIBE_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
  })
  if (!res.ok) {
    const detail = res.status === 429 ? ' (rate limited — try again shortly)' : ` (HTTP ${res.status})`
    throw new Error(`Transcription failed${detail}`)
  }

  const data = (await res.json().catch(() => ({}))) as { text?: unknown }
  const text = typeof data.text === 'string' ? data.text.trim() : ''
  if (!text) throw new Error('No speech could be made out in that voice message.')
  return text
}
