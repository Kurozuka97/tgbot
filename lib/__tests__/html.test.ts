import { describe, it, expect } from 'vitest'
import { escapeHTML, sanitizeHTML, sanitizeBroadcastMessage } from '../html'

describe('escapeHTML', () => {
  it('escapes the three Telegram-sensitive characters', () => {
    expect(escapeHTML('a<b>&c')).toBe('a&lt;b&gt;&amp;c')
  })

  it('handles null/undefined without throwing', () => {
    expect(escapeHTML(null)).toBe('')
    expect(escapeHTML(undefined)).toBe('')
    expect(escapeHTML(42)).toBe('42')
  })
})

describe('sanitizeHTML', () => {
  it('converts Markdown formatting to Telegram HTML', () => {
    expect(sanitizeHTML('**bold** and `code`')).toBe('<b>bold</b> and <code>code</code>')
  })

  it('converts fenced code blocks', () => {
    expect(sanitizeHTML('```js\nconst x = 1\n```')).toBe('<pre>const x = 1</pre>')
  })

  it('converts bare URLs into links', () => {
    const out = sanitizeHTML('see https://example.com/x for more')
    expect(out).toContain('<a href="https://example.com/x">https://example.com/x</a>')
  })

  it('strips dangerous tags but keeps their text', () => {
    const out = sanitizeHTML('<script>alert(1)</script>hello')
    expect(out).not.toContain('<script>')
    expect(out).toContain('alert(1)')
    expect(out).toContain('hello')
  })

  it('keeps allowed Telegram tags', () => {
    expect(sanitizeHTML('<b>hi</b>')).toBe('<b>hi</b>')
    expect(sanitizeHTML('<pre>x</pre>')).toBe('<pre>x</pre>')
  })

  it('produces balanced output even from broken input', () => {
    const out = sanitizeHTML('<b>unclosed bold and [link](https://a.com)')
    // Either balanced tags or stripped tags — never a dangling <b>.
    expect(out.match(/<b>/g)?.length ?? 0).toBe(out.match(/<\/b>/g)?.length ?? 0)
  })

  it('enforces the message length cap', () => {
    const out = sanitizeHTML('x'.repeat(10_000))
    expect(out.length).toBeLessThanOrEqual(4000)
    expect(out.endsWith('…')).toBe(true)
  })
})

describe('sanitizeBroadcastMessage', () => {
  it('escapes HTML then converts *bold* markers', () => {
    expect(sanitizeBroadcastMessage('*hi* <b>')).toBe('<b>hi</b> &lt;b&gt;')
  })
})
