import { describe, it, expect } from 'vitest'
import {
  normalizeNoteKey, extractHashtags, extractUsernames,
  renderWelcome, DEFAULT_WELCOME,
} from '../grouptools'

describe('normalizeNoteKey', () => {
  it('trims, lowercases and accepts valid keys', () => {
    expect(normalizeNoteKey('  Rules ')).toBe('rules')
    expect(normalizeNoteKey('faq_1-2')).toBe('faq_1-2')
    expect(normalizeNoteKey('a'.repeat(32))).toBe('a'.repeat(32))
  })

  it('rejects empty, too long and invalid keys', () => {
    expect(normalizeNoteKey('')).toBeNull()
    expect(normalizeNoteKey('   ')).toBeNull()
    expect(normalizeNoteKey('a'.repeat(33))).toBeNull()
    expect(normalizeNoteKey('has space')).toBeNull()
    expect(normalizeNoteKey('slash/key')).toBeNull()
    expect(normalizeNoteKey('emoji😀')).toBeNull()
  })
})

describe('extractHashtags', () => {
  it('finds #keys at start and after whitespace, lowercased', () => {
    expect(extractHashtags('#rules read this')).toEqual(['rules'])
    expect(extractHashtags('see #Rules and #faq-1')).toEqual(['rules', 'faq-1'])
  })

  it('dedupes and preserves order', () => {
    expect(extractHashtags('#a #b #a')).toEqual(['a', 'b'])
  })

  it('ignores mid-word #, bare #, and oversized keys', () => {
    expect(extractHashtags('abc#def')).toEqual([])
    expect(extractHashtags('just #')).toEqual([])
    expect(extractHashtags('#' + 'x'.repeat(40))).toEqual([])
  })
})

describe('extractUsernames', () => {
  it('finds @usernames lowercased and deduped', () => {
    expect(extractUsernames('hey @Alice and @bob_2, @alice again'))
      .toEqual(['alice', 'bob_2'])
  })

  it('ignores emails and too-short handles', () => {
    expect(extractUsernames('mail me at foo@bar.com')).toEqual([])
    expect(extractUsernames('@ab is too short')).toEqual([])
  })
})

describe('renderWelcome', () => {
  const base = { name: 'Aisyah', userId: 42, chatTitle: 'Devs', username: 'aisyah_' }

  it('renders the default template with a mention link', () => {
    expect(renderWelcome(DEFAULT_WELCOME, base))
      .toBe('👋 Welcome, <a href="tg://user?id=42">Aisyah</a>!')
  })

  it('substitutes all placeholders', () => {
    expect(renderWelcome('Hi {name} ({username}) in {chat}! {mention}', base))
      .toBe('Hi Aisyah (@aisyah_) in Devs! <a href="tg://user?id=42">Aisyah</a>')
  })

  it('falls back to the name when there is no username', () => {
    expect(renderWelcome('Hello {username}', { ...base, username: undefined }))
      .toBe('Hello Aisyah')
  })

  it('escapes HTML in the template and in values', () => {
    const out = renderWelcome('<b>{name}</b> & <script>', { ...base, name: '<img src=x>' })
    expect(out).not.toContain('<b>')
    expect(out).not.toContain('<script>')
    expect(out).not.toContain('<img')
    expect(out).toContain('&lt;img src=x&gt;')
    expect(out).toContain('&amp;')
  })

  it('does not re-substitute placeholders that appear inside a name', () => {
    const out = renderWelcome('Hi {name}! Chat: {chat}', { ...base, name: '{chat}' })
    expect(out).toBe('Hi {chat}! Chat: Devs')
  })

  it('leaves unknown placeholders untouched', () => {
    expect(renderWelcome('Hi {unknown}', base)).toBe('Hi {unknown}')
  })
})
