import { describe, it, expect } from 'vitest'
import { t, detectLang, translationKeys, missingMsKeys } from '../i18n'

describe('detectLang', () => {
  it('maps Malay language codes to ms', () => {
    expect(detectLang('ms')).toBe('ms')
    expect(detectLang('ms-MY')).toBe('ms')
    expect(detectLang('MS-my')).toBe('ms')
  })

  it('defaults everything else to English', () => {
    expect(detectLang('en')).toBe('en')
    expect(detectLang('en-US')).toBe('en')
    expect(detectLang('id-ID')).toBe('en')
    expect(detectLang(null)).toBe('en')
    expect(detectLang(undefined)).toBe('en')
  })
})

describe('t', () => {
  it('substitutes {param} placeholders', () => {
    expect(t('en', 'chat.quotaReached', { limit: 50 })).toContain('50/day')
    expect(t('ms', 'chat.quotaReached', { limit: 50 })).toContain('50/hari')
  })

  it('keeps both languages for the same key', () => {
    const en = t('en', 'access.denied')
    const ms = t('ms', 'access.denied')
    expect(en).not.toBe(ms)
    expect(en).toContain('/start')
    expect(ms).toContain('/start')
  })

  it('has every key in both languages', () => {
    // Every English key must have a Malay counterpart — a missing
    // translation would silently fall back to English at runtime.
    expect(translationKeys().length).toBeGreaterThanOrEqual(19)
    expect(missingMsKeys()).toEqual([])
  })

  it('falls back to the key itself when unknown', () => {
    expect(t('en', 'nope.missing')).toBe('nope.missing')
    expect(t('ms', 'nope.missing')).toBe('nope.missing')
  })
})
