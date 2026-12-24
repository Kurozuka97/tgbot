import { describe, it, expect } from 'vitest'
import {
  normalizeNoteKey, extractHashtags, extractUsernames,
  renderWelcome, DEFAULT_WELCOME,
  normalizeFilterKeyword, parseFilterCommand, matchKeywordFilter, filterDocId,
  containsLink, isForwarded, isServiceMessage,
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

describe('normalizeFilterKeyword', () => {
  it('trims, lowercases and collapses whitespace', () => {
    expect(normalizeFilterKeyword('  Good   Morning ')).toBe('good morning')
  })

  it('accepts 1–64 characters and rejects longer', () => {
    expect(normalizeFilterKeyword('a'.repeat(64))).toBe('a'.repeat(64))
    expect(normalizeFilterKeyword('a'.repeat(65))).toBeNull()
  })

  it('rejects empty or whitespace-only keywords', () => {
    expect(normalizeFilterKeyword('')).toBeNull()
    expect(normalizeFilterKeyword('   ')).toBeNull()
  })
})

describe('parseFilterCommand', () => {
  it('splits the first word as keyword and the rest as text', () => {
    expect(parseFilterCommand('hello Hi there!')).toEqual({ keyword: 'hello', text: 'Hi there!' })
  })

  it('returns empty text when only a keyword is given (reply fallback)', () => {
    expect(parseFilterCommand('hello')).toEqual({ keyword: 'hello', text: '' })
  })

  it('supports quoted multi-word keywords', () => {
    expect(parseFilterCommand('"good morning" Morning everyone!'))
      .toEqual({ keyword: 'good morning', text: 'Morning everyone!' })
    expect(parseFilterCommand("'good morning' Morning!"))
      .toEqual({ keyword: 'good morning', text: 'Morning!' })
  })

  it('handles empty input', () => {
    expect(parseFilterCommand('   ')).toEqual({ keyword: '', text: '' })
  })
})

describe('matchKeywordFilter', () => {
  const filters = [
    { keyword: 'good', text: 'short' },
    { keyword: 'good morning', text: 'long' },
  ]

  it('returns the first matching filter (callers sort longest first)', () => {
    expect(matchKeywordFilter('Have a GOOD MORNING!', filters)?.text).toBe('long')
    expect(matchKeywordFilter('a good day', filters)?.text).toBe('short')
  })

  it('returns null when nothing matches', () => {
    expect(matchKeywordFilter('hello world', filters)).toBeNull()
  })
})

describe('filterDocId', () => {
  it('encodes keywords so they stay safe as Firestore doc ids', () => {
    expect(filterDocId(-100123, 'good morning')).toBe('-100123_good%20morning')
    expect(filterDocId(-100123, 'a/b')).toBe('-100123_a%2Fb')
  })
})

describe('containsLink', () => {
  it('detects url and text_link entities', () => {
    expect(containsLink('click here', [{ type: 'url' }])).toBe(true)
    expect(containsLink('click here', [{ type: 'text_link' }])).toBe(true)
    expect(containsLink('click here', [{ type: 'bold' }])).toBe(false)
  })

  it('falls back to plain-text patterns', () => {
    expect(containsLink('see https://example.com')).toBe(true)
    expect(containsLink('www.example.com')).toBe(true)
    expect(containsLink('t.me/somechannel')).toBe(true)
    expect(containsLink('telegram.me/x')).toBe(true)
  })

  it('does not flag plain text without links', () => {
    expect(containsLink('hello world example.com')).toBe(false)
  })
})

describe('isForwarded', () => {
  it('detects forwards via new and legacy fields', () => {
    expect(isForwarded({ forward_origin: {} })).toBe(true)
    expect(isForwarded({ forward_from: {} })).toBe(true)
    expect(isForwarded({ forward_from_chat: {} })).toBe(true)
    expect(isForwarded({ forward_sender_name: 'x' })).toBe(true)
  })

  it('returns false for ordinary messages', () => {
    expect(isForwarded({ text: 'hi' })).toBe(false)
  })
})

describe('isServiceMessage', () => {
  it('detects common service message fields', () => {
    expect(isServiceMessage({ new_chat_members: [] })).toBe(true)
    expect(isServiceMessage({ left_chat_member: {} })).toBe(true)
    expect(isServiceMessage({ new_chat_title: 'x' })).toBe(true)
    expect(isServiceMessage({ pinned_message: {} })).toBe(true)
  })

  it('returns false for normal content messages', () => {
    expect(isServiceMessage({ text: 'hi' })).toBe(false)
    expect(isServiceMessage({ photo: [] })).toBe(false)
  })
})
