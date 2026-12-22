/**
 * Turning what the source poller found into catalog entries.
 *
 * A few a tick, one after another: each is the announcement, then the site's
 * home page once per run (to know which links are furniture). What goes in must
 * have a programme page of its own, a kind, and a closing date still ahead, so
 * nothing undated sits on everybody's list for good. What does not is left as a
 * candidate with the reason, and looked at again in a week.
 *
 * A new entry is held `DELIVERY_HOLD_DAYS` before the matcher gives it to
 * anybody, and the owner can hide or block it, like any other.
 */

import { and, asc, eq, isNull, lt, or, sql } from 'drizzle-orm'
import { getDb } from '../db'
import { catalogCandidates, catalogSources, opportunities } from '../db/schema'
import { catalogueEntry } from './catalog'
import { getPage, htmlToText, isFetchable, type Page } from './syncTerms'
import { anchors, candidateCategory, chooseProgrammeLink, articleBody, programmeName } from '../../shared/candidatePromotion'
import { normaliseUrl, type CatalogFacts } from '../../shared/opportunityCatalog'
import { readNextDeadline } from '../../shared/programmeDates'
import { regionOf } from '../../shared/regions'
import type { Env } from '../types'

export const PROMOTIONS_PER_TICK = 3
export const PROMOTE_RECHECK_DAYS = 7

export interface PromotionRun {
  looked: number
  added: number
}

const sameSite = (a: string, b: string) => new URL(a).hostname.replace(/^www\./, '') === new URL(b).hostname.replace(/^www\./, '')

export async function promoteCandidates(
  env: Env,
  options: { now?: string; limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<PromotionRun> {
  const now = options.now ?? new Date().toISOString()
  const today = now.slice(0, 10)
  const db = getDb(env.DB)
  const again = new Date(Date.parse(now) - PROMOTE_RECHECK_DAYS * 86_400_000).toISOString()

  const due = await db
    // Aliased, because both tables have a `url` and the test database reads rows by name.
    .select({ c: catalogCandidates, sourceUrl: sql<string>`${catalogSources.url}`.as('source_url') })
    .from(catalogCandidates)
    .innerJoin(catalogSources, eq(catalogSources.id, catalogCandidates.sourceId))
    .where(
      and(
        eq(catalogCandidates.verdict, 'opportunity'),
        eq(catalogCandidates.status, 'new'),
        isNull(catalogCandidates.opportunityId),
        eq(catalogSources.enabled, 1),
        or(isNull(catalogCandidates.promoteCheckedAt), lt(catalogCandidates.promoteCheckedAt, again)),
      ),
    )
    // Never-looked first, and among those the newest.
    .orderBy(asc(catalogCandidates.promoteCheckedAt), asc(catalogCandidates.deadline), asc(catalogCandidates.id))
    .limit(options.limit ?? PROMOTIONS_PER_TICK)

  const homes = new Map<string, ReadonlySet<string>>()
  const furniture = async (articleUrl: string) => {
    const origin = new URL(articleUrl).origin
    let known = homes.get(origin)
    if (!known) {
      const home = await getPage(`${origin}/`, options.fetchImpl)
      known = new Set(home ? anchors(home.html, home.url).map((a) => normaliseUrl(a.url) ?? '') : [])
      homes.set(origin, known)
    }
    return known
  }

  const run: PromotionRun = { looked: 0, added: 0 }

  for (const { c, sourceUrl } of due) {
    run.looked++
    const leave = (promoteNote: string) =>
      db.update(catalogCandidates).set({ promoteCheckedAt: now, promoteNote }).where(eq(catalogCandidates.id, c.id))
    try {
      const category = candidateCategory(c)
      if (!category) {
        await leave('Its words do not say whether it is a festival, showcase or grant.')
        continue
      }
      if (!c.url || !isFetchable(c.url)) {
        await leave('It has no web page to follow.')
        continue
      }
      const page: Page | null = await getPage(c.url, options.fetchImpl)
      if (!page) {
        await leave('Its page could not be read.')
        continue
      }
      // A source that lists other people's pages has already given the address.
      const programme = sameSite(c.url, sourceUrl)
        ? chooseProgrammeLink(page.html, page.url, await furniture(page.url))
        : c.url
      if (!programme || !normaliseUrl(programme)) {
        await leave('No single link on its page stands out as the programme’s own.')
        continue
      }
      const deadline =
        c.deadline ?? readNextDeadline(htmlToText(articleBody(page.html)), today, null)?.date ?? null
      if (!deadline || deadline < today) {
        await leave('No closing date still ahead is stated.')
        continue
      }

      const facts: CatalogFacts = {
        category,
        name: programmeName(c.title).slice(0, 160),
        organizer: null,
        kind: c.kind,
        url: programme,
        deadline,
        deadlineNote: null,
        location: c.placeText,
        country: null,
        feeAmount: null,
        feeCurrency: null,
        region: regionOf(c.placeText)?.code ?? null,
      }
      const entry = await catalogueEntry(env, facts, {}, now, true, 'poller')
      if (entry.created) {
        await db.update(opportunities).set({ sourceId: c.sourceId }).where(eq(opportunities.id, entry.id))
        run.added++
      }
      await db
        .update(catalogCandidates)
        .set({ opportunityId: entry.id, promoteCheckedAt: now, promoteNote: null })
        .where(eq(catalogCandidates.id, c.id))
    } catch (err) {
      console.error(`promoting candidate ${c.id} failed:`, err)
      await leave('Something went wrong reading it.').catch(() => {})
    }
  }
  return run
}
