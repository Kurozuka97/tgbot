// AI quiz generation: prompt + strict-JSON parser.
//
// The parser is pure and defensive — models wrap JSON in fences, add prose,
// or emit option counts Telegram won't accept (polls allow 2–10 options, so
// we normalize to exactly 4).

export interface Quiz {
  question: string
  options: string[]
  answer: number // index into options
  explanation: string
}

// Telegram poll limits — exceed them and sendPoll fails outright.
const MAX_QUESTION = 300
const MAX_OPTION = 100
const MAX_EXPLANATION = 300

export function buildQuizPrompt(topic: string): string {
  return `Create one multiple-choice quiz question about: "${topic}"

Respond with ONLY a JSON object, no markdown, no commentary, in exactly this shape:
{"question":"...","options":["...","...","...","..."],"answer":0,"explanation":"..."}

Rules:
- Exactly 4 options.
- "answer" is the 0-based index of the correct option.
- Shuffle which position is correct.
- "question" under 300 characters, each option under 100 characters.
- "explanation" under 300 characters: one or two sentences explaining the answer.
- Everything must be valid JSON with double quotes.`
}

function stripFences(raw: string): string {
  let text = raw.trim()
  // ```json ... ``` or ``` ... ```
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  // Model added prose around the object — grab the outermost braces.
  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first === -1 || last === -1 || last <= first) return text
  return text.slice(first, last + 1)
}

function clamp(text: unknown, max: number): string {
  const s = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : ''
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}

/** Parse the model's reply into a valid Quiz, or null when unusable. */
export function parseQuiz(raw: string): Quiz | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(stripFences(raw))
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const obj = parsed as Record<string, unknown>

  const question = clamp(obj.question, MAX_QUESTION)
  if (!question) return null

  if (!Array.isArray(obj.options)) return null
  const options = obj.options.map(o => clamp(o, MAX_OPTION)).filter(Boolean)
  if (options.length < 2 || options.length > 10) return null

  const answer = Number(obj.answer)
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return null

  return {
    question,
    options,
    answer,
    explanation: clamp(obj.explanation ?? '', MAX_EXPLANATION),
  }
}
