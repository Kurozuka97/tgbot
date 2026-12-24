// News via Google News RSS (free, no API key). The RSS parser is a separate
// pure function so it can be unit-tested without hitting the network.

export interface NewsItem {
  title: string
  url: string
  source: string
  pubDate: string
}

const RSS_TIMEOUT_MS = 10_000
const MAX_ITEMS = 8

function stripCdata(text: string): string {
  const m = text.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/)
  return m ? m[1] : text
}

function decodeEntities(text: string): string {
  return stripCdata(text)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => {
      const code = Number(n)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _
    })
    .replace(/\s+/g, ' ')
    .trim()
}

function extractTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'))
  return m ? decodeEntities(m[1]) : ''
}

/** Parse a Google News (or any standard) RSS 2.0 feed into items. */
export function parseNewsRss(xml: string, limit = MAX_ITEMS): NewsItem[] {
  const items: NewsItem[] = []
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? []
  for (const block of blocks) {
    if (items.length >= limit) break
    const title = extractTag(block, 'title')
    const url = extractTag(block, 'link')
    if (!title || !url) continue
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)
    items.push({
      title,
      url,
      source: sourceMatch ? decodeEntities(sourceMatch[1]) : '',
      pubDate: extractTag(block, 'pubDate'),
    })
  }
  return items
}

export async function searchNews(query: string, limit = MAX_ITEMS): Promise<NewsItem[]> {
  const url = new URL('https://news.google.com/rss/search')
  url.searchParams.set('q', query.trim())
  url.searchParams.set('hl', 'en-US')
  url.searchParams.set('gl', 'US')
  url.searchParams.set('ceid', 'US:en')

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; TGBot/1.0)',
      'Accept': 'application/rss+xml,application/xml,text/xml,*/*',
    },
    signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Google News HTTP ${res.status}`)
  const xml = await res.text()
  return parseNewsRss(xml, limit)
}

/** Raw headline list — the fallback when the AI summary fails. */
export function formatHeadlineList(query: string, items: NewsItem[]): string {
  const lines = items.map((n, i) => {
    const src = n.source ? ` <i>(${escapeForTg(n.source)})</i>` : ''
    return `${i + 1}. <a href="${escapeForTg(n.url)}">${escapeForTg(n.title)}</a>${src}`
  })
  return `<b>📰 News: ${escapeForTg(query)}</b>\n\n${lines.join('\n')}`
}

function escapeForTg(text: unknown): string {
  if (text === null || text === undefined) return ''
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
