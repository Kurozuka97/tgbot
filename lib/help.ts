// Categorized /help pages + inline keyboard navigation.
//
// Callback data:
//   help:menu          → back to the category menu
//   help:cat:<name>    → open a category page
//   help:close         → dismiss the help message (removes the keyboard)
//
// Text lives in lib/i18n.ts (help.menu, help.cat.*, help.btn.*, help.back) so
// both UI languages stay in sync — the i18n test enforces EN/MS key parity.

import { t, type Lang } from './i18n'

export const HELP_CATEGORIES = [
  'ai', 'fun', 'image', 'utility', 'settings', 'groups', 'inline', 'admin',
] as const

export type HelpCategory = (typeof HELP_CATEGORIES)[number]

/** Only admins get the admin page (button + /help admin). */
export const ADMIN_CATEGORY: HelpCategory = 'admin'

export function isHelpCategory(value: string): value is HelpCategory {
  return (HELP_CATEGORIES as readonly string[]).includes(value)
}

export interface HelpButton {
  text: string
  callback_data: string
}

export type HelpKeyboard = HelpButton[][]

/**
 * Menu keyboard — two-column grid with a close row at the bottom:
 *   [🤖 AI] [🎮 Fun & Games]
 *   [🎨 Image] [🛠️ Utility]
 *   [⚙️ Settings] [👥 Groups]
 *   [✨ Inline] [👑 Admin — admins only]
 *   [❌ Close]
 */
export function helpMenuKeyboard(lang: Lang, isAdminUser: boolean): HelpKeyboard {
  const btn = (category: HelpCategory): HelpButton => ({
    text: t(lang, `help.btn.${category}`),
    callback_data: `help:cat:${category}`,
  })
  const rows: HelpKeyboard = [
    [btn('ai'), btn('fun')],
    [btn('image'), btn('utility')],
    [btn('settings'), btn('groups')],
    [btn('inline')],
  ]
  if (isAdminUser) rows[3].push(btn('admin'))
  rows.push([helpCloseButton(lang)])
  return rows
}

/** "Back to menu" + "Close" row shown under every category page. */
export function helpBackKeyboard(lang: Lang): HelpKeyboard {
  return [[
    { text: t(lang, 'help.back'), callback_data: 'help:menu' },
    helpCloseButton(lang),
  ]]
}

function helpCloseButton(lang: Lang): HelpButton {
  return { text: t(lang, 'help.close'), callback_data: 'help:close' }
}

export function helpMenuText(lang: Lang): string {
  return t(lang, 'help.menu')
}

export function helpPageText(lang: Lang, category: HelpCategory): string {
  return t(lang, `help.cat.${category}`)
}
