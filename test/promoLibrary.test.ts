import { afterEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/index'
import { sha256Hex } from '../src/lib/auth'
import { LEFT_OUT_REASONS, buildPromoLibrary } from '../shared/promoLibrary'
import { agentMayCall } from '../shared/agentRoutes'
import type { ArtistAsset } from '../shared/artistAssets'
import { sqliteD1 } from './support/sqliteD1'

/**
 * What the promo check-in may read of the artist's library.
 *
 * It is the public EPK's cut with two additions, so the rules that keep a phone
 * number off a public page also keep it out of an agent's context. The cases
 * here are the ones where a post would go wrong: a follower count from last
 * spring, a link nobody confirmed, a fee or a contact detail.
 */

const TODAY = '2026-10-07'
let n = 0
function asset(over: Partial<ArtistAsset> & Pick<ArtistAsset, 'kind' | 'label' | 'value'>): ArtistAsset {
  n++
  return {
    id: n, questionKind: null, variant: null, charCount: null, credit: null, usageRights: null,
    reviewBy: '2027-06-01', source: null, notes: null, sortOrder: 0, archived: 0,
    createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-10T00:00:00Z',
    ...over,
  }
}
const library = (assets: ArtistAsset[]) => buildPromoLibrary(assets, { name: 'Jane Smith', today: TODAY })

describe('what a post may be built from', () => {
  it('offers confirmed links, bios, credited photos and highlights, with the date each was confirmed', () => {
    const out = library([
      asset({ kind: 'link', label: 'Spotify', value: 'https://open.spotify.example/artist/1' }),
      asset({ kind: 'bio', label: 'Short bio', value: 'A folk songwriter.', variant: '50 words' }),
      asset({ kind: 'photo', label: 'Press 1', value: 'https://x.example/1.jpg', credit: 'Sam Lee' }),
      asset({ kind: 'fact', label: 'Highlights', value: 'Played the main stage.', questionKind: 'career_highlights' }),
    ])
    expect(out.name).toBe('Jane Smith')
    expect(out.links.map((l) => l.label)).toEqual(['Spotify'])
    expect(out.bios[0]).toMatchObject({ value: 'A folk songwriter.', variant: '50 words', asOf: '2026-09-10' })
    expect(out.photos[0].credit).toBe('Sam Lee')
    expect(out.facts.map((f) => f.label)).toEqual(['Highlights'])
    expect(out.leftOut).toEqual([])
  })

  it('keeps contact details, fees, paperwork and uncredited photos out, and does not name them', () => {
    const out = library([
      asset({ kind: 'fact', label: 'Phone', value: '204 555 0100', questionKind: 'phone' }),
      asset({ kind: 'fact', label: 'Fee', value: '$500', questionKind: 'fee' }),
      asset({ kind: 'document', label: 'W-8BEN', value: 'https://x.example/w8.pdf' }),
      asset({ kind: 'photo', label: 'Press 2', value: 'https://x.example/2.jpg' }),
    ])
    const everything = JSON.stringify(out)
    expect(everything).not.toMatch(/555|\$500|W-8BEN|Phone|Fee|x\.example\/2/)
    expect(out.leftOut).toEqual([])
  })

  it('never offers a document, even a public one', () => {
    const out = library([asset({ kind: 'document', label: 'Stage plot', value: 'https://x.example/plot.pdf' })])
    expect(Object.keys(out)).not.toContain('documents')
    expect(JSON.stringify(out)).not.toContain('plot.pdf')
  })

  it('leaves out an entry nobody has confirmed, and says so', () => {
    const out = library([asset({ kind: 'link', label: 'Bandcamp', value: 'https://x.bandcamp.example', reviewBy: null })])
    expect(out.links).toEqual([])
    expect(out.leftOut).toEqual([{ label: 'Bandcamp', reason: LEFT_OUT_REASONS.unreviewed }])
  })

  it('does not name an unconfirmed document', () => {
    const out = library([asset({ kind: 'document', label: 'Stage plot', value: 'https://x.example/p.pdf', reviewBy: null })])
    expect(out.leftOut).toEqual([])
  })

  it('leaves out a figure past its review date and names it, but keeps an overdue bio', () => {
    const out = library([
      asset({ kind: 'fact', label: 'Monthly listeners', value: '4,200', questionKind: 'streaming_stats', reviewBy: '2026-09-01' }),
      asset({ kind: 'fact', label: 'Streams today', value: '9,000', questionKind: 'streaming_stats', reviewBy: '2027-01-01' }),
      asset({ kind: 'bio', label: 'Bio', value: 'Old but theirs.', reviewBy: '2026-01-01' }),
    ])
    expect(out.facts.map((f) => f.value)).toEqual(['9,000'])
    expect(out.bios).toHaveLength(1)
    expect(out.leftOut).toEqual([{ label: 'Monthly listeners', reason: LEFT_OUT_REASONS.overdueFigure }])
    expect(JSON.stringify(out)).not.toContain('4,200')
  })

  it('does not take the style guide for something about the artist', () => {
    const out = library([
      asset({ kind: 'bio', label: 'Voice in One Sentence', value: 'Warm and direct.', questionKind: 'one_liner', source: 'writing-style-guide#Voice' }),
    ])
    expect(out.taglines).toEqual([])
  })
})

/* ------------------------------------------------------------------------ */
/* The route, with a real token and a real database                           */
/* ------------------------------------------------------------------------ */

const NOW = '2026-10-07T12:00:00.000Z'
afterEach(() => vi.useRealTimers())

async function server() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
  const { d1, db } = sqliteD1()
  const env = { DB: d1, DASHBOARD_URL: 'http://localhost:8787' } as never
  db.exec(`INSERT INTO tenants (id, display_name, created_at) VALUES ('tnt_0002', 'Other Artist', '2026-01-01')`)
  db.prepare(`INSERT INTO agent_tokens (id, tenant_id, token_hash, label) VALUES ('tok_1', 'tnt_0001', ?, 'Routines')`).run(
    await sha256Hex('issued-token'),
  )
  const add = (tenant: string, kind: string, label: string, value: string, extra: { reviewBy?: string | null; question?: string } = {}) =>
    db
      .prepare(
        `INSERT INTO artist_assets (tenant_id, kind, label, value, question_kind, review_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(tenant, kind, label, value, extra.question ?? null, extra.reviewBy === undefined ? '2027-06-01' : extra.reviewBy, NOW, NOW)
  const get = (path: string) => app.request(path, { headers: { Authorization: 'Bearer issued-token' } }, env)
  return { add, get }
}

describe('GET /api/artist/library with an issued token', () => {
  it('answers with the token\'s own artist and only the public cut', async () => {
    const t = await server()
    t.add('tnt_0001', 'link', 'Spotify', 'https://open.spotify.example/artist/1')
    t.add('tnt_0001', 'fact', 'Phone', '204 555 0100', { question: 'phone' })
    t.add('tnt_0001', 'link', 'Unconfirmed', 'https://x.example/u', { reviewBy: null })
    t.add('tnt_0002', 'link', 'Somebody else', 'https://other.example/link')

    const res = await t.get('/api/artist/library')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { links: Array<{ label: string }>; leftOut: Array<{ label: string }> }
    expect(body.links.map((l) => l.label)).toEqual(['Spotify'])
    expect(body.leftOut.map((l) => l.label)).toEqual(['Unconfirmed'])
    const text = JSON.stringify(body)
    expect(text).not.toMatch(/555|Somebody else|other\.example/)
  })

  it('is the one part of the library an agent token reaches', async () => {
    const t = await server()
    expect(agentMayCall('GET', '/api/artist/library')).toBe(true)
    for (const [method, path] of [
      ['GET', '/api/artist'],
      ['GET', '/api/artist/epk'],
      ['GET', '/api/artist/answers'],
      ['GET', '/api/artist/answer'],
      ['GET', '/api/artist/source'],
      ['POST', '/api/artist'],
      ['POST', '/api/artist/library'],
      ['DELETE', '/api/artist/1'],
    ]) {
      expect(agentMayCall(method, path), `${method} ${path}`).toBe(false)
    }
    // And the Worker, not just the list, refuses one: the whole library is not served.
    t.add('tnt_0001', 'fact', 'Phone', '204 555 0100', { question: 'phone' })
    const res = await t.get('/api/artist')
    expect(res.status).toBe(403)
  })
})
