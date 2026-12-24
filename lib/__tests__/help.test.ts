import { describe, it, expect } from 'vitest'
import {
  HELP_CATEGORIES, isHelpCategory,
  helpMenuKeyboard, helpBackKeyboard, helpMenuText, helpPageText,
} from '../help'

// Telegram rejects HTML with unbalanced/unknown tags, so keep the pages to
// the small set of tags the bot uses everywhere else.
function hasOnlySafeHtml(html: string): boolean {
  const stripped = html.replace(/<\/?(?:b|i|u|s|code|pre)>/g, '')
  return !/[<>]/.test(stripped)
}

describe('isHelpCategory', () => {
  it('accepts every advertised category', () => {
    for (const category of HELP_CATEGORIES) expect(isHelpCategory(category)).toBe(true)
  })

  it('rejects unknown or differently-cased values', () => {
    expect(isHelpCategory('nope')).toBe(false)
    expect(isHelpCategory('')).toBe(false)
    expect(isHelpCategory('AI')).toBe(false)
    expect(isHelpCategory('help')).toBe(false)
  })
})

describe('helpMenuKeyboard', () => {
  it('shows every non-admin category and hides admin for normal users', () => {
    const kb = helpMenuKeyboard('en', false)
    const buttons = kb.flat()
    const data = buttons
      .map(b => b.callback_data)
      .filter(d => d.startsWith('help:cat:'))
      .sort()
    expect(data).toEqual(
      HELP_CATEGORIES.filter(c => c !== 'admin').map(c => `help:cat:${c}`).sort()
    )
    expect(buttons.some(b => b.callback_data === 'help:cat:admin')).toBe(false)
    for (const row of kb) expect(row.length).toBeLessThanOrEqual(2)
  })

  it('adds the admin button for admins', () => {
    const buttons = helpMenuKeyboard('en', true).flat()
    expect(buttons).toHaveLength(HELP_CATEGORIES.length + 1) // categories + Close
    expect(buttons.some(b => b.callback_data === 'help:cat:admin')).toBe(true)
    expect(buttons.find(b => b.callback_data === 'help:cat:admin')?.text).toContain('Admin')
  })

  it('puts a close button in the bottom row for everyone', () => {
    for (const isAdminUser of [false, true]) {
      const kb = helpMenuKeyboard('en', isAdminUser)
      const lastRow = kb[kb.length - 1]
      expect(lastRow).toHaveLength(1)
      expect(lastRow[0].callback_data).toBe('help:close')
      expect(lastRow[0].text).toContain('Close')
    }
    const msClose = helpMenuKeyboard('ms', false).flat()
      .find(b => b.callback_data === 'help:close')
    expect(msClose?.text).toContain('Tutup')
  })

  it('localizes labels in Malay', () => {
    const en = helpMenuKeyboard('en', true).flat().map(b => b.text)
    const ms = helpMenuKeyboard('ms', true).flat().map(b => b.text)
    expect(ms).not.toEqual(en)
    for (const label of [...en, ...ms]) expect(label.trim().length).toBeGreaterThan(0)
  })
})

describe('helpBackKeyboard', () => {
  it('is a back-to-menu + close row', () => {
    const kb = helpBackKeyboard('en')
    expect(kb).toHaveLength(1)
    expect(kb[0]).toHaveLength(2)
    expect(kb[0][0].callback_data).toBe('help:menu')
    expect(kb[0][0].text).toContain('Back')
    expect(kb[0][1].callback_data).toBe('help:close')
    expect(kb[0][1].text).toContain('Close')
    const ms = helpBackKeyboard('ms')[0]
    expect(ms[0].text).toContain('Kembali')
    expect(ms[1].text).toContain('Tutup')
  })
})

describe('help texts', () => {
  it('renders the menu with a /help hint in both languages', () => {
    for (const lang of ['en', 'ms'] as const) {
      const menu = helpMenuText(lang)
      expect(menu).toContain('/help')
      expect(menu.length).toBeLessThan(4096)
      expect(hasOnlySafeHtml(menu)).toBe(true)
      expect(menu).not.toBe('help.menu')
    }
    expect(helpMenuText('ms')).not.toBe(helpMenuText('en'))
  })

  it('renders every category page in both languages within Telegram limits', () => {
    for (const lang of ['en', 'ms'] as const) {
      for (const category of HELP_CATEGORIES) {
        const page = helpPageText(lang, category)
        expect(page).not.toBe(`help.cat.${category}`) // key exists
        expect(page.length).toBeLessThan(4096)
        expect(page).toMatch(/\/[a-z]+/) // mentions at least one command
        expect(hasOnlySafeHtml(page)).toBe(true)
      }
    }
  })

  it('has a Malay translation for every page', () => {
    for (const category of HELP_CATEGORIES) {
      expect(helpPageText('ms', category)).not.toBe(helpPageText('en', category))
    }
  })

  it('documents every registered command somewhere in the help pages', () => {
    const all = HELP_CATEGORIES.map(c => helpPageText('en', c)).join('\n')
    const commands = [
      'search', 'translate', 'summarize', 'explain', 'roast', 'roastme', 'debate',
      'story', 'code', 'quote', 'news', 'quiz', 'continue', 'clear',
      'joke', 'darkjoke', 'dadjoke', 'game', 'rps',
      'imagine', 'sticker',
      'weather', 'time', 'calc', 'qr', 'shorten', 'currency', 'encode', 'hash',
      'github', 'remind', 'reminders',
      'settings', 'model', 'persona', 'lang',
      'afk', 'save', 'get', 'notes', 'delnote', 'filter', 'filters', 'delfilter',
      'antilink', 'antiforward', 'cleanservice', 'moderation',
      'welcome', 'setwelcome', 'id', 'info', 'ping',
      'admin', 'users', 'allow', 'revoke', 'ban', 'unban', 'logs', 'broadcast',
      'stats', 'maintenance', 'aistatus',
    ]
    for (const cmd of commands) expect(all).toContain(`/${cmd}`)
  })
})
