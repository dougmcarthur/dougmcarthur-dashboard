/**
 * From a candidate to a catalog entry: which page is the programme's own.
 *
 * What a source hands over is usually an announcement on the association's site,
 * and the catalog is keyed on the programme's address, so the announcement has to
 * be followed. The link is taken only when one clearly stands out; two that could
 * each be it is an answer for a person, not a guess.
 *
 * Pure: no clock, no network.
 */

import { decode } from './manitobaMusic'
import { gigCategory, normaliseUrl, type CatalogCategory } from './opportunityCatalog'

/** Never a programme: somewhere to share, follow or listen. */
const NOT_A_PROGRAMME =
  /(^|\.)(facebook\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|youtu\.be|tiktok\.com|spotify\.com|apple\.com|bandcamp\.com|soundcloud\.com|threads\.net|bsky\.app|pinterest\.com|list-manage\.com)$/

/** Somewhere a form lives. The programme's own apply page is preferred to it. */
const FORM_HOST =
  /(^|\.)(forms\.gle|docs\.google\.com|surveymonkey\.com|jotform\.com|typeform\.com|wufoo\.com|formstack\.com|cognitoforms\.com)$/

const APPLY = /\b(?:apply|application|submit|submission|register|enter|guidelines)/i

/** Anchor text that only says "the link", so it names the one thing the article is about. */
const GENERIC = /^(?:click\s+)?(?:here|website|more|more info(?:rmation)?|learn more|read more|details|full details|info|link)\b|^(?:https?:\/\/|www\.)/i

const host = (url: string) => new URL(url).hostname.toLowerCase().replace(/^www\./, '')

interface Anchor {
  url: string
  text: string
}

export function anchors(html: string, base: string): Anchor[] {
  const out: Anchor[] = []
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[1])
    const target = decode(href?.[1] ?? href?.[2] ?? href?.[3] ?? '').trim()
    if (!target) continue
    try {
      const url = new URL(target, base)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue
      url.hash = ''
      out.push({ url: url.href, text: decode(m[2].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim() })
    } catch {
      continue
    }
  }
  return out
}

/** The article, without the furniture round it. */
export function articleBody(html: string): string {
  const bare = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ')
  return /<(article|main)\b[\s\S]*<\/\1>/i.exec(bare)?.[0] ?? bare
}

/**
 * The programme's page, or null. `boilerplate` is every address the site's home
 * page links to: a funder's logo in the footer is on both, and the call is not.
 */
export function chooseProgrammeLink(html: string, articleUrl: string, boilerplate: ReadonlySet<string>): string | null {
  const site = host(articleUrl)
  const links = new Map<string, Anchor>()
  for (const a of anchors(articleBody(html), articleUrl)) {
    const h = host(a.url)
    const key = normaliseUrl(a.url)
    if (!key || h === site || h.endsWith(`.${site}`) || NOT_A_PROGRAMME.test(h) || boilerplate.has(key)) continue
    const seen = links.get(key)
    // The wording of any of two links to one page counts.
    links.set(key, { url: a.url, text: seen ? `${seen.text} ${a.text}` : a.text })
  }
  const all = [...links.values()]
  if (all.length === 1) {
    const only = all[0]
    return APPLY.test(`${only.text} ${new URL(only.url).pathname}`) || GENERIC.test(only.text) ? only.url : null
  }
  const apply = all.filter((a) => APPLY.test(`${a.text} ${new URL(a.url).pathname}`))
  const own = apply.filter((a) => !FORM_HOST.test(host(a.url)))
  const pick = own.length ? own : apply
  return pick.length === 1 ? pick[0].url : null
}

/** "Festival Opportunity - CMA Fest 2027" is filed as "CMA Fest 2027". */
export function programmeName(title: string): string {
  const cut = title
    .replace(
      /^[^:\-–]{0,40}?\b(?:opportunity|opporturnity|application|call for [a-z]+|apply now)\s*[:\-–]\s*/i,
      '',
    )
    .trim()
  return cut.length >= 4 ? cut : title.trim()
}

/** Null when the words do not say what kind of thing it is, which nothing can be matched on. */
export function candidateCategory(c: { category: string | null; kind: string | null; title: string }): CatalogCategory | null {
  if (c.category === 'festival' || c.category === 'showcase' || c.category === 'funding') return c.category
  const read = gigCategory(`${c.kind ?? ''} ${c.title}`)
  return read === 'other' ? null : read
}
