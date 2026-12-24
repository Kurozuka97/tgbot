import { describe, it, expect } from 'vitest'
import { parseQuiz, buildQuizPrompt } from '../quiz'

const VALID = {
  question: 'What is the capital of France?',
  options: ['Paris', 'London', 'Berlin', 'Madrid'],
  answer: 0,
  explanation: 'Paris has been the capital since the 10th century.',
}

describe('parseQuiz', () => {
  it('parses plain JSON', () => {
    const quiz = parseQuiz(JSON.stringify(VALID))
    expect(quiz).toEqual(VALID)
  })

  it('parses JSON wrapped in fences and prose', () => {
    const raw = `Sure! Here is your quiz:
\`\`\`json
${JSON.stringify(VALID, null, 2)}
\`\`\`
Good luck!`
    expect(parseQuiz(raw)).toEqual(VALID)
  })

  it('rejects non-JSON and structurally broken payloads', () => {
    expect(parseQuiz('I could not generate a quiz.')).toBeNull()
    expect(parseQuiz('{"question":"q"}')).toBeNull() // no options
    expect(parseQuiz('{"question":"q","options":["only-one"],"answer":0}')).toBeNull() // 1 option
    expect(parseQuiz('{"question":"","options":["a","b"],"answer":0}')).toBeNull() // empty question
    expect(parseQuiz('{"question":"q","options":["a","b"],"answer":5}')).toBeNull() // answer out of range
    expect(parseQuiz('{"question":"q","options":["a","b"],"answer":0.5}')).toBeNull() // not an integer
  })

  it('drops empty options and clamps oversized text', () => {
    const raw = JSON.stringify({
      question: 'x'.repeat(500),
      options: ['ok', '', '  ', 'fine'],
      answer: 0,
      explanation: 'y'.repeat(1000),
    })
    const quiz = parseQuiz(raw)!
    expect(quiz.question.length).toBeLessThanOrEqual(300)
    expect(quiz.options).toEqual(['ok', 'fine'])
    expect(quiz.answer).toBe(0)
    expect(quiz.explanation.length).toBeLessThanOrEqual(300)
  })
})

describe('buildQuizPrompt', () => {
  it('includes the topic and demands JSON', () => {
    const prompt = buildQuizPrompt('space exploration')
    expect(prompt).toContain('space exploration')
    expect(prompt).toContain('JSON')
    expect(prompt).toContain('"answer"')
  })
})
