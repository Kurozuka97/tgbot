import { describe, it, expect } from 'vitest'
import { parseNewsRss, formatHeadlineList } from '../news'

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Google News</title>
    <item>
      <title><![CDATA[Government announces &amp; new budget]]></title>
      <link>https://news.google.com/articles/abc</link>
      <source url="https://news.google.com">Example Times</source>
      <pubDate>Mon, 22 Dec 2025 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Second &quot;story&quot; &lt;updated&gt;</title>
      <link>https://news.google.com/articles/def</link>
      <pubDate>Tue, 23 Dec 2025 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Item without a link should be skipped</title>
    </item>
  </channel>
</rss>`

describe('parseNewsRss', () => {
  it('extracts items with title and link only', () => {
    const items = parseNewsRss(SAMPLE)
    expect(items).toHaveLength(2)
    expect(items[0].title).toBe('Government announces & new budget')
    expect(items[0].url).toBe('https://news.google.com/articles/abc')
    expect(items[0].source).toBe('Example Times')
    expect(items[0].pubDate).toContain('2025')
    expect(items[1].title).toBe('Second "story" <updated>')
    expect(items[1].source).toBe('')
  })

  it('respects the limit', () => {
    expect(parseNewsRss(SAMPLE, 1)).toHaveLength(1)
  })

  it('returns an empty list for garbage', () => {
    expect(parseNewsRss('not xml at all')).toEqual([])
    expect(parseNewsRss('')).toEqual([])
  })
})

describe('formatHeadlineList', () => {
  it('builds an HTML-safe bullet list with links', () => {
    const items = parseNewsRss(SAMPLE)
    const out = formatHeadlineList('economy <test>', items)
    expect(out).toContain('<a href="https://news.google.com/articles/abc">')
    expect(out).toContain('economy &lt;test&gt;')
    expect(out).not.toContain('<test>')
  })
})
