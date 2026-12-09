import { afterEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/index'
import { createSession, sha256Hex } from '../src/lib/auth'
import { SESSION_COOKIE } from '../shared/auth'
import { duplicatePromoDraft } from '../shared/agentWrites'
import { PROMO_CHANNELS, PROMO_CHANNEL_IDS, channelLabel, channelLimit, isPromoChannel } from '../shared/promoChannels'
import { sqliteD1 } from './support/sqliteD1'

/**
 * Where a promo draft will be posted.
 *
 * One draft is one channel, so the cases that matter are the ones that would
 * either lose a draft (a repeat rule that treats an Instagram caption and a
 * Facebook post as the same thing) or file one the artist cannot place (a
 * channel the Worker never offered).
 */

describe('the channel list', () => {
  it('is the three places the artist posts, each with a name a person can read', () => {
    expect(PROMO_CHANNEL_IDS).toEqual(['instagram', 'facebook', 'website'])
    expect(PROMO_CHANNELS.map((c) => c.label)).toEqual(['Instagram', 'Facebook', 'Website post'])
  })

  it('says a channel\'s limit only where it has one, and guesses none for a draft without a channel', () => {
    expect(channelLimit('instagram')).toBe(2200)
    expect(channelLimit('facebook')).toBeNull()
    expect(channelLimit('website')).toBeNull()
    expect(channelLimit(null)).toBeNull()
    expect(channelLimit('something-new')).toBeNull()
  })

  it('shows a stored value it does not know in words, and nothing for no channel', () => {
    expect(channelLabel('website')).toBe('Website post')
    expect(channelLabel('short-post')).toBe('Short post')
    expect(channelLabel(null)).toBeNull()
    expect(channelLabel('  ')).toBeNull()
    expect(isPromoChannel('instagram')).toBe(true)
    expect(isPromoChannel('short-post')).toBe(false)
  })
})

describe('what counts as a repeat', () => {
  const known = [{ id: 7, month: '2026-11', title: 'Show roundup', content: 'Three shows this month.', channel: 'instagram' }]

  it('lets the same subject through on another channel', () => {
    const other = { month: '2026-11', title: 'Show roundup', content: 'A different post.', channel: 'facebook' }
    expect(duplicatePromoDraft(other, known)).toBeNull()
  })

  it('still refuses it on the same channel', () => {
    const same = { month: '2026-11', title: 'SHOW ROUNDUP!', content: 'A different post.', channel: 'instagram' }
    expect(duplicatePromoDraft(same, known)?.id).toBe(7)
  })

  it('counts a draft with no channel as a repeat on any, since it could be for any', () => {
    const old = [{ id: 3, month: '2026-11', title: 'Show roundup', content: 'Old.', channel: null }]
    expect(duplicatePromoDraft({ month: '2026-11', title: 'Show roundup', content: 'New.', channel: 'website' }, old)?.id).toBe(3)
    expect(duplicatePromoDraft({ month: '2026-11', title: 'Show roundup', content: 'New.' }, known)?.id).toBe(7)
  })

  it('treats the same words as a repeat on any channel, because they were not written for this one', () => {
    const copy = { month: '2026-12', title: 'Another title', content: 'three  shows this month', channel: 'website' }
    expect(duplicatePromoDraft(copy, known)?.id).toBe(7)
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
  db.prepare(`INSERT INTO agent_tokens (id, tenant_id, token_hash, label) VALUES ('tok_1', 'tnt_0001', ?, 'Routines')`).run(
    await sha256Hex('issued-token'),
  )
  const agent = (body: unknown) =>
    app.request(
      '/api/promo',
      { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer issued-token' }, body: JSON.stringify(body) },
      env,
    )
  const person = async (method: string, path: string, body?: unknown) => {
    const { token } = await createSession(env, { credentialId: null, label: 'test', userId: 'usr_0001' })
    return app.request(
      path,
      {
        method,
        headers: { 'content-type': 'application/json', Cookie: `${SESSION_COOKIE}=${token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    )
  }
  const channelOf = (id: number) =>
    (db.prepare('SELECT channel FROM promo_drafts WHERE id = ?').get(id) as { channel: string | null }).channel
  const count = () => (db.prepare('SELECT count(*) AS n FROM promo_drafts').get() as { n: number }).n
  return { agent, person, channelOf, count, db }
}

const draft = (over: Record<string, unknown> = {}) => ({
  month: '2026-11', title: 'Winter show', content: 'We play on the 14th.', channel: 'instagram', ...over,
})

describe('POST /api/promo with an issued token', () => {
  it('stores the channel the agent named', async () => {
    const t = await server()
    const res = await t.agent(draft())
    expect(res.status).toBe(201)
    expect(t.channelOf(((await res.json()) as { id: number }).id)).toBe('instagram')
  })

  it('refuses a channel that is not one of the three, and files nothing', async () => {
    const t = await server()
    const res = await t.agent(draft({ channel: 'tiktok' }))
    expect(res.status).toBe(400)
    expect(t.count()).toBe(0)
  })

  it('still files a draft from a caller that predates the field, with no channel', async () => {
    const t = await server()
    const { channel: _omit, ...old } = draft()
    const res = await t.agent(old)
    expect(res.status).toBe(201)
    expect(t.channelOf(((await res.json()) as { id: number }).id)).toBeNull()
  })

  it('files the same subject on two channels and refuses it twice on one', async () => {
    const t = await server()
    expect((await t.agent(draft())).status).toBe(201)
    expect((await t.agent(draft({ channel: 'facebook', content: 'A Facebook version of it.' }))).status).toBe(201)
    const again = await t.agent(draft({ content: 'Another caption entirely.' }))
    expect(again.status).toBe(409)
    expect(t.count()).toBe(2)
  })
})

describe('PATCH /api/promo/:id for the artist', () => {
  it('sets a channel, changes it, and clears it back to none', async () => {
    const t = await server()
    const id = ((await (await t.agent(draft({ channel: undefined }))).json()) as { id: number }).id
    expect(t.channelOf(id)).toBeNull()

    expect((await t.person('PATCH', `/api/promo/${id}`, { channel: 'website' })).status).toBe(200)
    expect(t.channelOf(id)).toBe('website')

    expect((await t.person('PATCH', `/api/promo/${id}`, { channel: null })).status).toBe(200)
    expect(t.channelOf(id)).toBeNull()
  })

  it('leaves the channel alone when only the status changes', async () => {
    const t = await server()
    const id = ((await (await t.agent(draft())).json()) as { id: number }).id
    expect((await t.person('PATCH', `/api/promo/${id}`, { status: 'published' })).status).toBe(200)
    expect(t.channelOf(id)).toBe('instagram')
  })

  it('refuses a channel it does not offer', async () => {
    const t = await server()
    const id = ((await (await t.agent(draft())).json()) as { id: number }).id
    expect((await t.person('PATCH', `/api/promo/${id}`, { channel: 'tiktok' })).status).toBe(400)
    expect(t.channelOf(id)).toBe('instagram')
  })

  it('lists the channel with the draft', async () => {
    const t = await server()
    await t.agent(draft())
    const rows = (await (await t.person('GET', '/api/promo')).json()) as Array<{ channel: string | null }>
    expect(rows.map((r) => r.channel)).toEqual(['instagram'])
  })
})
