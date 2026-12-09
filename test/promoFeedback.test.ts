import { afterEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/index'
import { createSession, sha256Hex } from '../src/lib/auth'
import { SESSION_COOKIE } from '../shared/auth'
import { duplicatePromoDraft } from '../shared/agentWrites'
import { promoMoves, decisionFor } from '../shared/decisionCopy'
import {
  REJECT_NOTE_MAX,
  REJECT_REASONS,
  REJECT_REASON_IDS,
  canReject,
  formatRejectReasons,
  parseRejectReasons,
  rejectReasonLabel,
  trackEdit,
  wasEdited,
} from '../shared/promoFeedback'
import { sqliteD1 } from './support/sqliteD1'

/**
 * What the artist did with a draft: they changed it, or they turned it down.
 *
 * Two signals the agent never saw. A change used to overwrite the text, and a
 * "no" could only be said by deleting the row. The cases that matter are the
 * ones that would lose the signal (an edit that forgets the original, a
 * rejection that frees nothing for the agent to try again) or invent one (an
 * "edited" tag over identical text, reasons left on a draft that was restored).
 */

describe('the reasons for turning a draft down', () => {
  it('are five, in words a person reads, each with an id the Worker accepts', () => {
    expect(REJECT_REASONS.map((r) => r.id)).toEqual([
      'off_voice', 'choppy', 'too_long', 'wrong_facts', 'off_topic',
    ])
    expect(REJECT_REASON_IDS).toHaveLength(5)
    for (const r of REJECT_REASONS) expect(r.label).not.toMatch(/_|—/)
    expect(rejectReasonLabel('choppy')).toBe('Reads choppy')
    expect(rejectReasonLabel('made_up')).toBeNull()
  })

  it('are stored as ids in the list\'s own order, once each, and read back the same way', () => {
    expect(formatRejectReasons(['too_long', 'off_voice', 'too_long'])).toBe('off_voice,too_long')
    expect(parseRejectReasons('off_voice,too_long')).toEqual(['off_voice', 'too_long'])
    expect(formatRejectReasons([])).toBeNull()
  })

  it('drop a value the list has never held rather than showing it, so a later list reads cleanly', () => {
    expect(parseRejectReasons('too_long, from_the_future ,off_voice')).toEqual(['off_voice', 'too_long'])
    expect(parseRejectReasons('')).toEqual([])
    expect(parseRejectReasons(null)).toEqual([])
    expect(formatRejectReasons(['from_the_future'])).toBeNull()
  })
})

describe('which drafts can be turned down', () => {
  it('is any that is waiting on the artist, and never one that went out', () => {
    expect(canReject('draft')).toBe(true)
    expect(canReject('approved')).toBe(true)
    expect(canReject(null)).toBe(true)
    expect(canReject('published')).toBe(false)
    expect(canReject('rejected')).toBe(false)
  })

  it('has no further move in the Review queue, and says so, rather than reading as approved', () => {
    // A status nobody listed reads as approved, which would offer to mark a draft
    // the artist turned down as published.
    expect(promoMoves('rejected')).toEqual([])
    const d = decisionFor({
      kind: 'promo', status: 'rejected', flags: [],
      parsed: { blockers: [], draftedFields: [], alerts: [] },
      fee: {}, deadline: {},
    } as never)
    expect(d.actions).toEqual([])
    expect(d.badge).toBe('Rejected')
    expect(d.rationale).not.toMatch(/approved/i)
  })
})

describe('keeping the original when the artist changes the text', () => {
  const NOW = '2026-10-07T12:00:00.000Z'

  it('keeps what the agent wrote the first time, and stamps when', () => {
    expect(trackEdit({ content: 'Agent text.' }, 'Artist text.', NOW)).toEqual({
      originalContent: 'Agent text.',
      editedAt: NOW,
    })
  })

  it('keeps the first original through later edits, since "what the agent wrote" is one fact', () => {
    const once = { content: 'Artist text.', originalContent: 'Agent text.' }
    expect(trackEdit(once, 'Artist text, again.', NOW).originalContent).toBe('Agent text.')
  })

  it('is no edit at all when the text goes back to the original, so nothing says edited over identical words', () => {
    const once = { content: 'Artist text.', originalContent: 'Agent text.' }
    expect(trackEdit(once, 'Agent text.', NOW)).toEqual({ originalContent: null, editedAt: null })
  })

  it('does not count line endings or the space around the text as a change', () => {
    expect(trackEdit({ content: 'One.\nTwo.' }, '  One.\r\nTwo.\n', NOW)).toEqual({
      originalContent: null,
      editedAt: null,
    })
  })

  it('says a draft was edited only when the two texts really differ', () => {
    expect(wasEdited({ content: 'B', originalContent: 'A' })).toBe(true)
    expect(wasEdited({ content: 'A', originalContent: null })).toBe(false)
    expect(wasEdited({ content: 'A ', originalContent: ' A' })).toBe(false)
  })
})

describe('a rejected draft and the repeat rule', () => {
  const known = [
    { id: 7, month: '2026-11', title: 'Winter show', content: 'We play on the 14th.', channel: 'instagram', status: 'rejected' },
  ]

  it('lets the same subject on the same channel be written again, since a rejection asks for a different attempt', () => {
    expect(
      duplicatePromoDraft(
        { month: '2026-11', title: 'Winter show', content: 'A quite different caption.', channel: 'instagram' },
        known,
      ),
    ).toBeNull()
  })

  it('still refuses the very words it said no to', () => {
    expect(
      duplicatePromoDraft(
        { month: '2026-11', title: 'A new title', content: 'We play  on the 14th.', channel: 'instagram' },
        known,
      )?.id,
    ).toBe(7)
  })

  it('still holds a subject that is waiting on the artist', () => {
    const waiting = [{ ...known[0], status: 'draft' }]
    expect(
      duplicatePromoDraft(
        { month: '2026-11', title: 'Winter show', content: 'Different.', channel: 'instagram' },
        waiting,
      )?.id,
    ).toBe(7)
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
  const row = (id: number) =>
    db.prepare('SELECT * FROM promo_drafts WHERE id = ?').get(id) as {
      content: string
      status: string
      original_content: string | null
      edited_at: string | null
      reject_reasons: string | null
      reject_note: string | null
    }
  const file = async (over: Record<string, unknown> = {}) => {
    const res = await agent({
      month: '2026-11', title: 'Winter show', content: 'We play on the 14th.', channel: 'instagram', ...over,
    })
    expect(res.status).toBe(201)
    return ((await res.json()) as { id: number }).id
  }
  const patch = (id: number, body: unknown) => person('PATCH', `/api/promo/${id}`, body)
  return { agent, person, patch, row, file, db }
}

describe('PATCH /api/promo/:id keeps an edit', () => {
  it('stores the original beside the new text the first time the artist changes it, and when', async () => {
    const t = await server()
    const id = await t.file()
    expect(t.row(id).original_content).toBeNull()

    const res = await t.patch(id, { content: 'We play on the 14th, and we would love to see you.' })
    expect(res.status).toBe(200)
    const after = t.row(id)
    expect(after.content).toBe('We play on the 14th, and we would love to see you.')
    expect(after.original_content).toBe('We play on the 14th.')
    expect(after.edited_at).toBe(NOW)
    // The answer carries it, so the screen does not need a second read.
    expect(((await res.json()) as { originalContent: string }).originalContent).toBe('We play on the 14th.')
  })

  it('keeps the first original through a second edit', async () => {
    const t = await server()
    const id = await t.file()
    await t.patch(id, { content: 'First change.' })
    await t.patch(id, { content: 'Second change.' })
    expect(t.row(id).original_content).toBe('We play on the 14th.')
    expect(t.row(id).content).toBe('Second change.')
  })

  it('clears the pair when the artist puts the original back', async () => {
    const t = await server()
    const id = await t.file()
    await t.patch(id, { content: 'Changed.' })
    await t.patch(id, { content: 'We play on the 14th.' })
    expect(t.row(id).original_content).toBeNull()
    expect(t.row(id).edited_at).toBeNull()
  })

  it('leaves the pair alone when only the status or channel changes', async () => {
    const t = await server()
    const id = await t.file()
    await t.patch(id, { content: 'Changed.' })
    await t.patch(id, { status: 'published', channel: 'facebook' })
    expect(t.row(id).original_content).toBe('We play on the 14th.')
  })

  it('does not mistake sending the same text again for an edit', async () => {
    const t = await server()
    const id = await t.file()
    await t.patch(id, { content: 'We play on the 14th.' })
    expect(t.row(id).original_content).toBeNull()
  })

  it('answers 404 for a draft that is not there, and changes nothing', async () => {
    const t = await server()
    expect((await t.patch(999, { content: 'x' })).status).toBe(404)
  })

  it('cannot be set by an agent: the POST schema has no field for it, and PATCH is not an agent route', async () => {
    const t = await server()
    const res = await t.agent({
      month: '2026-11', title: 'Sneaky', content: 'Text.', channel: 'instagram', originalContent: 'Planted.',
    })
    expect(res.status).toBe(400)
  })
})

describe('PATCH /api/promo/:id keeps a rejection', () => {
  it('rejects at once, with no reason, and offers the reasons afterwards', async () => {
    const t = await server()
    const id = await t.file()
    expect((await t.patch(id, { status: 'rejected' })).status).toBe(200)
    expect(t.row(id).status).toBe('rejected')
    expect(t.row(id).reject_reasons).toBeNull()

    expect((await t.patch(id, { rejectReasons: ['too_long', 'off_voice'] })).status).toBe(200)
    expect(t.row(id).reject_reasons).toBe('off_voice,too_long')

    expect((await t.patch(id, { rejectNote: '  Too stiff for a caption.  ' })).status).toBe(200)
    expect(t.row(id).reject_note).toBe('Too stiff for a caption.')
    // Setting the note did not drop the reasons.
    expect(t.row(id).reject_reasons).toBe('off_voice,too_long')

    expect((await t.patch(id, { rejectReasons: [] })).status).toBe(200)
    expect(t.row(id).reject_reasons).toBeNull()
  })

  it('can say both at once', async () => {
    const t = await server()
    const id = await t.file()
    expect((await t.patch(id, { status: 'rejected', rejectReasons: ['choppy'], rejectNote: 'Fragments.' })).status).toBe(200)
    expect(t.row(id).reject_reasons).toBe('choppy')
    expect(t.row(id).reject_note).toBe('Fragments.')
  })

  it('takes the reasons away when the artist undoes it, so a draft back in play carries no verdict', async () => {
    const t = await server()
    const id = await t.file()
    await t.patch(id, { status: 'rejected', rejectReasons: ['choppy'], rejectNote: 'Fragments.' })
    expect((await t.patch(id, { status: 'draft' })).status).toBe(200)
    expect(t.row(id).status).toBe('draft')
    expect(t.row(id).reject_reasons).toBeNull()
    expect(t.row(id).reject_note).toBeNull()
  })

  it('refuses a reason on a draft that is not rejected', async () => {
    const t = await server()
    const id = await t.file()
    expect((await t.patch(id, { rejectReasons: ['choppy'] })).status).toBe(409)
    expect((await t.patch(id, { rejectNote: 'Nope.' })).status).toBe(409)
    expect(t.row(id).reject_reasons).toBeNull()
  })

  it('refuses to reject one that was posted, since the screen does not offer it', async () => {
    const t = await server()
    const id = await t.file()
    await t.patch(id, { status: 'published' })
    const res = await t.patch(id, { status: 'rejected' })
    expect(res.status).toBe(409)
    expect(t.row(id).status).toBe('published')
  })

  it('takes a second reject of a rejected draft as the same move', async () => {
    const t = await server()
    const id = await t.file()
    await t.patch(id, { status: 'rejected', rejectReasons: ['choppy'] })
    expect((await t.patch(id, { status: 'rejected' })).status).toBe(200)
    expect(t.row(id).reject_reasons).toBe('choppy')
  })

  it('refuses a reason the list does not hold, and a note past its length', async () => {
    const t = await server()
    const id = await t.file()
    await t.patch(id, { status: 'rejected' })
    expect((await t.patch(id, { rejectReasons: ['made_up'] })).status).toBe(400)
    expect((await t.patch(id, { rejectNote: 'x'.repeat(REJECT_NOTE_MAX + 1) })).status).toBe(400)
  })

  it('lets the agent write the subject again once it was rejected, and refuses the same words', async () => {
    const t = await server()
    const id = await t.file()
    await t.patch(id, { status: 'rejected', rejectReasons: ['off_voice'] })

    const again = await t.agent({
      month: '2026-11', title: 'Winter show', content: 'A caption that sounds like the artist.', channel: 'instagram',
    })
    expect(again.status).toBe(201)

    const same = await t.agent({
      month: '2026-11', title: 'Another title', content: 'We play on the 14th.', channel: 'instagram',
    })
    expect(same.status).toBe(409)
    expect(((await same.json()) as { error: string }).error).toMatch(/rejected.*write it differently/i)
  })
})
