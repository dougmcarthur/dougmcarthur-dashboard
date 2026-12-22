/**
 * The oversight surface. Mounted at `/api/admin`, served only to an owner
 * whose session is in admin mode.
 *
 * What it reads is the whole design: `tenants`, `users` and the `usage_daily`
 * rollup, and nothing else. The counts the owner needs are written into that
 * rollup by the cron, by code running *as the tenant*, which emits a number —
 * the owner reads the number. See `src/lib/usage.ts`.
 *
 * The guarantee is structural rather than remembered. This router is typed
 * `AdminEnv`, whose context carries an `AdminActor` with **no tenant on it**,
 * and `scoped()` takes a `TenantId` — so a route here that reached for
 * `gig_opportunities` has nothing to pass and does not compile. That is why
 * admin mode resolves to no tenant rather than to a wildcard.
 *
 * There is no impersonation and no "act as this artist". Better Auth's admin
 * plugin offers one and it is deliberately not copied: the promise made to an
 * invited artist is that their gig notes are theirs, and a support tool that
 * quietly breaks that promise is worse than no support tool.
 *
 * The role is checked here as well as in the middleware. A hidden button is
 * still a URL, and a second check costs one comparison.
 */

import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { and, asc, desc, eq, inArray, isNull, like, or, sql } from 'drizzle-orm'
import { getDb } from '../db'
import {
  adminChanges,
  catalogCandidates,
  catalogSourceReads,
  catalogSources,
  feedback,
  inviteRequests,
  opportunities,
  surveyResponses,
  tenants,
  usageDaily,
  users,
} from '../db/schema'
import { asTenantId } from '../db/scope'
import { adminOf, type AdminEnv } from '../context'
import { elevationState } from '../../shared/auth'
import { previewRemoval, removeTenant } from '../lib/tenantRemoval'
import { issueInvite, listInvites, revokeInvite } from '../lib/invites'
import { mailerConfigured, sendMail, senderIdentity } from '../lib/mailer'
import { inviteEmail } from '../lib/authMail'
import { readTenantHealth } from '../lib/tenantHealth'
import { PER_TICK, pollOne, pollSources, readLastPoll } from '../lib/sourcePoll'
import { nextDueAt as followingRead, sourceState } from '../../shared/catalogSources'
import { isCadence, needsAttention } from '../../shared/sourceControls'
import { parsePaging } from '../../shared/pagination'
import { describeAdminChange } from '../../shared/adminLog'
import { MEASURED_FIELDS } from '../lib/usage'
import { isFeedbackKind } from '../../shared/feedback'
import { readSurveyConfig, writeSurveySettings } from '../lib/surveySettings'
import { readPickerView, writePickerSettings } from '../lib/pickerSettings'
import { clearPublication, fingerprint, readPublication, summarisePublication, writePublication } from '../lib/surveyPublication'
import type { Env } from '../types'
import { summarise, toCsv, toRespondent, type Respondent } from '../../shared/surveyAnalysis'
import { buildPublicResults, publishBlockers } from '../../shared/surveyPublic'

const admin = new Hono<AdminEnv>()

/**
 * A line in the change log for every admin write that succeeded. After the
 * handler, so a refused request leaves nothing; best-effort, so a log that will
 * not write never undoes the change it describes.
 */
admin.use('*', async (c, next) => {
  await next()
  const path = new URL(c.req.url).pathname.replace(/^\/api\/admin/, '')
  const summary = c.res.status < 400 ? describeAdminChange(c.req.method, path) : null
  if (!summary) return
  try {
    await getDb(c.env.DB).insert(adminChanges).values({ at: new Date().toISOString(), summary })
  } catch (err) {
    console.error('admin change not logged:', err)
  }
})

/**
 * The three numbers the sidebar shows: unread feedback, requests waiting for an
 * answer, and sources that have stopped working.
 *
 * Its own route and not the three lists, because the lists are not cheap and the
 * sidebar is on every admin page: `/catalog/sources` aggregates every candidate
 * to count what each source found, which is the cost CLAUDE.md says the bell's
 * polling was cut for. This reads two counts and the source rows (a few dozen)
 * and never a candidate. A source the owner switched off is a decision and is not
 * counted, by the same `needsAttention` the Sources page filters with.
 */
admin.get('/badges', async (c) => {
  const db = getDb(c.env.DB)
  const [unread, open, sources] = await Promise.all([
    db.select({ n: sql<number>`count(*)` }).from(feedback).where(isNull(feedback.readAt)),
    db.select({ n: sql<number>`count(*)` }).from(inviteRequests).where(eq(inviteRequests.status, 'new')),
    db.select().from(catalogSources),
  ])
  const now = new Date()
  const failing = sources.filter(
    (s) => s.enabled === 1 && needsAttention(sourceState({ ...s, enabled: true }, now).state),
  ).length
  return c.json({ feedbackUnread: Number(unread[0].n), requestsOpen: Number(open[0].n), sourcesFailing: failing })
})

/** The change log, newest first, a screenful at a time. */
admin.get('/changes', async (c) => {
  const { limit, offset } = parsePaging(c.req.query('limit'), c.req.query('offset'))
  const db = getDb(c.env.DB)
  const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(adminChanges)
  const rows = await db.select().from(adminChanges).orderBy(desc(adminChanges.at), desc(adminChanges.id)).limit(limit).offset(offset)
  return c.json({ total: Number(n), items: rows })
})

/**
 * One box over the places the owner looks things up: artists, requests,
 * feedback, sources and listings. Five hits a group, names and labels only.
 * It reads the platform tables this router already reads and no artist's work.
 */
admin.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').replace(/[%_\\]/g, ' ').trim().slice(0, 80)
  if (q.length < 2) return c.json({ q, groups: [] })
  const like_ = `%${q}%`
  const db = getDb(c.env.DB)
  const [artists, requests, messages, sources, listings] = await Promise.all([
    db.select({ id: tenants.id, name: tenants.displayName }).from(tenants).where(like(tenants.displayName, like_)).limit(5),
    db.select({ id: inviteRequests.id, name: inviteRequests.name, email: inviteRequests.email }).from(inviteRequests)
      .where(or(like(inviteRequests.name, like_), like(inviteRequests.email, like_))).orderBy(desc(inviteRequests.id)).limit(5),
    db.select({ id: feedback.id, message: feedback.message }).from(feedback).where(like(feedback.message, like_)).orderBy(desc(feedback.id)).limit(5),
    db.select({ id: catalogSources.id, label: catalogSources.label }).from(catalogSources).where(like(catalogSources.label, like_)).limit(5),
    db.select({ id: opportunities.id, name: opportunities.name }).from(opportunities)
      .where(or(like(opportunities.name, like_), like(opportunities.organizer, like_))).orderBy(desc(opportunities.id)).limit(5),
  ])
  const groups = [
    { section: 'artists', label: 'Artists', hits: artists.map((a) => ({ id: String(a.id), text: a.name ?? 'Unnamed' })) },
    { section: 'invitations', label: 'Requests to join', hits: requests.map((r) => ({ id: String(r.id), text: `${r.name} · ${r.email}` })) },
    { section: 'feedback', label: 'Feedback', hits: messages.map((m) => ({ id: String(m.id), text: m.message.slice(0, 120) })) },
    { section: 'sources', label: 'External data sources', hits: sources.map((s) => ({ id: String(s.id), text: s.label })) },
    { section: 'listings', label: 'Landing page listings', hits: listings.map((l) => ({ id: String(l.id), text: l.name })) },
  ].filter((g) => g.hits.length > 0)
  return c.json({ q, groups })
})

/**
 * Every artist on the platform, with tenure and the latest usage sample.
 *
 * Tenure is `users.created_at` and needs no mechanism at all — it is the
 * earliest account against the tenant. The plan noticed that before anything
 * was built, and it is still true.
 */
admin.get('/artists', async (c) => {
  const db = getDb(c.env.DB)

  const [tenantRows, accountRows] = await Promise.all([
    db.select().from(tenants).orderBy(asc(tenants.createdAt)),
    db.select().from(users).orderBy(asc(users.createdAt)),
  ])

  const ids = tenantRows.map((t) => t.id)
  // One query for every tenant's samples rather than one per tenant. The table
  // is one row per tenant per day and prunes at ninety, so this stays small
  // for a long time; if it stops being small the fix is a per-tenant limit,
  // not a loop of queries.
  const usage = ids.length
    ? await db
        .select()
        .from(usageDaily)
        .where(inArray(usageDaily.tenantId, ids))
        .orderBy(desc(usageDaily.day))
    : []

  const latest = new Map<string, (typeof usage)[number]>()
  for (const row of usage) if (!latest.has(row.tenantId)) latest.set(row.tenantId, row)

  return c.json({
    items: tenantRows.map((tenant) => {
      const accounts = accountRows.filter((u) => u.tenantId === tenant.id)
      const sample = latest.get(tenant.id)
      return {
        id: tenant.id,
        // Null rather than a guess assembled from an email address. A missing
        // input is never a guess, and this is a name on a screen.
        displayName: tenant.displayName,
        // The earliest account, which is when this artist actually arrived —
        // the tenant row and the first user are written together at redemption.
        since: accounts[0]?.createdAt ?? tenant.createdAt,
        accounts: accounts.length,
        owner: accounts.some((u) => u.role === 'owner'),
        usage: sample
          ? {
              day: sample.day,
              domainRows: sample.domainRows,
              gigRows: sample.gigRows,
              promoRows: sample.promoRows,
              agentRuns: sample.agentRuns,
            }
          : null,
      }
    }),
    // Which of the rollup's columns mean something. Three of them have no
    // writer yet, and a zero the screen renders as "none" would be a worse
    // answer than saying so. See src/lib/usage.ts.
    measured: MEASURED_FIELDS,
  })
})

/**
 * What removing an artist would destroy, before it destroys it.
 *
 * A count per table, which names no column and returns no row — the size of
 * the thing, not any of its content. Same preview-then-apply shape as every
 * other bulk write here, and it matters most on the one that cannot be undone.
 */
admin.get('/artists/:id/removal', async (c) => {
  const target = await resolveTenant(c.env.DB, c.req.param('id'))
  if (!target) return c.json({ error: 'not found' }, 404)
  return c.json(await previewRemoval(c.env, target))
})

/**
 * Remove an artist and everything of theirs.
 *
 * Two guards beyond the surface itself:
 *
 * **A recent passkey assertion**, because this destroys data across a
 * boundary — the other half of the narrow rule elevation exists for.
 *
 * **The owner's own tenant is refused.** Deleting it would take the account
 * holding the oversight surface with it, and there would be nobody left to
 * undo the mistake. Leaving the platform is a different operation from
 * removing an artist from it, and this route is only the second.
 */
admin.delete('/artists/:id', async (c) => {
  const actor = adminOf(c)
  if (!elevationState({ now: new Date(), elevatedAt: actor.session.elevatedAt }).elevated) {
    return c.json(
      { error: 'Confirm it is you before removing an artist.', needsElevation: true },
      403,
    )
  }

  const db = getDb(c.env.DB)
  const target = await resolveTenant(c.env.DB, c.req.param('id'))
  if (!target) return c.json({ error: 'not found' }, 404)

  const accounts = await db.select().from(users).where(eq(users.tenantId, target))
  if (accounts.some((u) => u.role === 'owner')) {
    return c.json({ error: 'The owner’s own account cannot be removed here.' }, 409)
  }

  return c.json(await removeTenant(c.env, target))
})

/**
 * Whether every row on the platform belongs to somebody.
 *
 * A count per domain table of rows with no tenant, which should be zero and is
 * worth looking at rather than assuming — it is one of the three preconditions
 * migration 0024 names before the `NOT NULL` pass on those tables can be
 * finished. A count names no column and returns no row, which is the same
 * standing the removal preview has on this surface.
 */
admin.get('/health', async (c) => c.json(await readTenantHealth(c.env)))

/* --------------------------------------------------------------------- */
/* Invitations                                                            */
/* --------------------------------------------------------------------- */

/**
 * Everything issued, and what became of it.
 *
 * Invites are platform state rather than an artist's, so this is unscoped and
 * that is not an oversight: the row is about somebody who does not have a
 * tenant yet, which is the entire point of it.
 *
 * The token is not here and cannot be. It is stored hashed, and a screen that
 * could re-show a working invitation would be a screen that leaks one.
 */
/**
 * What artists sent from the app's feedback form, newest first.
 *
 * A message addressed to the owner, so reading it here breaks nothing the
 * surface promises: it is what the sender wrote and the context they were
 * shown before sending, not a read of their work. Capped, because this is an
 * inbox rather than an archive.
 */
/** Every message, as a spreadsheet. A cell a stranger typed that starts like a formula is quoted. */
admin.get('/feedback/export', async (c) => {
  const db = getDb(c.env.DB)
  const [rows, tenantRows] = await Promise.all([
    db.select().from(feedback).orderBy(desc(feedback.createdAt)).limit(5000),
    db.select().from(tenants),
  ])
  const names = new Map(tenantRows.map((t) => [t.id, t.displayName]))
  const cell = (v: string | null) => {
    const s = v ?? ''
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
    return `"${safe.replace(/"/g, '""')}"`
  }
  const lines = [['Sent', 'From', 'Kind', 'Read', 'Message'].map(cell).join(',')]
  for (const r of rows) {
    lines.push([r.createdAt, names.get(r.tenantId) ?? null, r.kind, r.readAt, r.message].map(cell).join(','))
  }
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="feedback.csv"',
      'Cache-Control': 'no-store',
    },
  })
})

admin.get('/feedback', async (c) => {
  const db = getDb(c.env.DB)
  const [rows, tenantRows] = await Promise.all([
    db.select().from(feedback).orderBy(desc(feedback.createdAt)).limit(100),
    db.select().from(tenants),
  ])
  const names = new Map(tenantRows.map((t) => [t.id, t.displayName]))
  return c.json({
    items: rows.map((row) => {
      let context: unknown = null
      try {
        context = JSON.parse(row.context)
      } catch {
        // Stored by this Worker from a validated body, so this should not
        // happen; a row that cannot be read still shows its message.
      }
      return {
        id: row.id,
        from: names.get(row.tenantId) ?? null,
        kind: isFeedbackKind(row.kind) ? row.kind : 'idea',
        message: row.message,
        context,
        createdAt: row.createdAt,
        readAt: row.readAt,
      }
    }),
  })
})

admin.post('/feedback/:id/read', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) return c.json({ error: 'not found' }, 404)
  await getDb(c.env.DB)
    .update(feedback)
    .set({ readAt: new Date().toISOString() })
    .where(eq(feedback.id, id))
  return c.json({ ok: true })
})

/**
 * Requests for an invitation from the landing page, newest first. A stranger's
 * name, address and reason; nothing here grants anything. Issuing an
 * invitation is still `POST /invites`, behind a passkey touch, and the owner
 * types or confirms the address there.
 */
admin.get('/invite-requests', async (c) => {
  const rows = await getDb(c.env.DB)
    .select({
      id: inviteRequests.id,
      name: inviteRequests.name,
      email: inviteRequests.email,
      message: inviteRequests.message,
      status: inviteRequests.status,
      createdAt: inviteRequests.createdAt,
      handledAt: inviteRequests.handledAt,
    })
    .from(inviteRequests)
    .orderBy(desc(inviteRequests.createdAt))
    .limit(200)
  return c.json({ items: rows })
})

admin.patch(
  '/invite-requests/:id',
  zValidator('json', z.object({ status: z.enum(['new', 'invited', 'declined']) })),
  async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id)) return c.json({ error: 'not found' }, 404)
    const { status } = c.req.valid('json')
    await getDb(c.env.DB)
      .update(inviteRequests)
      .set({ status, handledAt: status === 'new' ? null : new Date().toISOString() })
      .where(eq(inviteRequests.id, id))
    return c.json({ ok: true })
  },
)

/**
 * The pages Scout reads for calls, with how each is doing, and what it found.
 *
 * Platform tables, like the catalog: a source belongs to nobody and a candidate
 * is a fact about a call, so none of this reaches an artist's rows. The state
 * says what came *back* and not how it was answered — a feed whose newest item
 * is nineteen months old is `stale`, not healthy — and the counts are how the
 * owner finds out whether reading the pages without a model finds what the
 * agents do. See `shared/catalogSources.ts`.
 */
admin.get('/catalog/sources', async (c) => {
  const db = getDb(c.env.DB)
  const now = new Date()
  const [sources, tallies, lastPoll] = await Promise.all([
    db.select().from(catalogSources).orderBy(asc(catalogSources.label)),
    db
      .select({
        sourceId: catalogCandidates.sourceId,
        verdict: catalogCandidates.verdict,
        status: catalogCandidates.status,
        n: sql<number>`count(*)`,
      })
      .from(catalogCandidates)
      .groupBy(catalogCandidates.sourceId, catalogCandidates.verdict, catalogCandidates.status),
    readLastPoll(c.env),
  ])

  const countFor = (sourceId: number) => {
    const mine = tallies.filter((t) => t.sourceId === sourceId)
    const sum = (pick: (t: (typeof mine)[number]) => boolean) => mine.filter(pick).reduce((n, t) => n + Number(t.n), 0)
    return {
      calls: sum((t) => t.verdict === 'opportunity' && t.status === 'new'),
      unclear: sum((t) => t.verdict === 'unclear' && t.status === 'new'),
      past: sum((t) => t.status === 'closed' || t.status === 'stale'),
      ignored: sum((t) => t.status === 'ignored'),
    }
  }

  return c.json({
    lastPoll,
    // What the cron can read in a day, so the screen can say when the
    // frequencies chosen ask for more than that.
    capacityPerDay: PER_TICK * 24,
    items: sources.map((s) => ({
      id: s.id,
      label: s.label,
      kind: s.kind,
      url: s.url,
      enabled: s.enabled === 1,
      cadenceHours: s.cadenceHours,
      addedBy: s.addedBy,
      lastOkAt: s.lastOkAt,
      lastFetchedAt: s.lastFetchedAt,
      nextDueAt: s.nextDueAt,
      itemCount: s.lastItemCount,
      newestItemAt: s.newestItemAt,
      ...sourceState({ ...s, enabled: s.enabled === 1 }, now),
      counts: countFor(s.id),
    })),
  })
})

const CANDIDATE_VIEWS = {
  calls: and(eq(catalogCandidates.verdict, 'opportunity'), eq(catalogCandidates.status, 'new')),
  unclear: and(eq(catalogCandidates.verdict, 'unclear'), eq(catalogCandidates.status, 'new')),
  // What it threw away, shown so a wrong verdict can be found: a rule that is
  // missing real calls is only visible from this side.
  ignored: eq(catalogCandidates.status, 'ignored'),
  past: inArray(catalogCandidates.status, ['closed', 'stale']),
} as const

/**
 * One screenful of what the sources found, with the count behind it. The list
 * used to be cut at eighty with nothing to say there were more; `total` is what
 * lets the pager say how many there are, and `source` narrows it to one page's
 * findings, which is how a verdict rule that is wrong for one site gets found.
 */
admin.get('/catalog/candidates', async (c) => {
  const view = c.req.query('view') ?? 'calls'
  if (!(view in CANDIDATE_VIEWS)) return c.json({ error: `unknown view: ${view}` }, 400)
  const { limit, offset } = parsePaging(c.req.query('limit'), c.req.query('offset'))
  const sourceId = Number(c.req.query('source'))
  const where = and(
    CANDIDATE_VIEWS[view as keyof typeof CANDIDATE_VIEWS],
    Number.isInteger(sourceId) && sourceId > 0 ? eq(catalogCandidates.sourceId, sourceId) : undefined,
  )
  const db = getDb(c.env.DB)
  const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(catalogCandidates).where(where)
  const rows = await db
    .select({
      id: catalogCandidates.id,
      title: catalogCandidates.title,
      url: catalogCandidates.url,
      verdict: catalogCandidates.verdict,
      category: catalogCandidates.category,
      kind: catalogCandidates.kind,
      reason: catalogCandidates.reason,
      deadline: catalogCandidates.deadline,
      deadlineNote: catalogCandidates.deadlineNote,
      placeText: catalogCandidates.placeText,
      opportunityId: catalogCandidates.opportunityId,
      promoteNote: catalogCandidates.promoteNote,
      publishedAt: catalogCandidates.publishedAt,
      firstSeenAt: catalogCandidates.firstSeenAt,
      source: catalogSources.label,
    })
    .from(catalogCandidates)
    .innerJoin(catalogSources, eq(catalogSources.id, catalogCandidates.sourceId))
    .where(where)
    .orderBy(desc(catalogCandidates.firstSeenAt), desc(catalogCandidates.id))
    .limit(limit)
    .offset(offset)
  return c.json({ view, total: Number(n), items: rows })
})

/**
 * Read the sources now, rather than waiting for the cron. A handful at a time —
 * the same politeness the cron keeps — and the ones that were read most
 * recently are not read again until their turn, so pressing it twice reads the
 * next six, not the same six.
 */
admin.post('/catalog/poll', async (c) => {
  const report = await pollSources(c.env, { limit: 6 })
  return c.json(report)
})

/** The newest reads of one source, for the history under its row. */
admin.get('/catalog/sources/:id/reads', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) return c.json({ error: 'not found' }, 404)
  const rows = await getDb(c.env.DB)
    .select()
    .from(catalogSourceReads)
    .where(eq(catalogSourceReads.sourceId, id))
    .orderBy(desc(catalogSourceReads.readAt), desc(catalogSourceReads.id))
    .limit(30)
  return c.json({ items: rows.map((r) => ({ at: r.readAt, ok: r.ok === 1, items: r.items, added: r.added, note: r.note })) })
})

/**
 * Read one source now, whether or not it is due or switched on: the way to find
 * out if a page works before trusting the schedule with it. It records the read
 * like any other, so the source's state on the page is what this just found.
 */
admin.post('/catalog/sources/:id/poll', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) return c.json({ error: 'not found' }, 404)
  const [row] = await getDb(c.env.DB).select().from(catalogSources).where(eq(catalogSources.id, id))
  if (!row) return c.json({ error: 'not found' }, 404)
  return c.json(await pollOne(c.env, row, new Date()))
})

/**
 * The two things the owner decides about a source: whether it is read, and how
 * often. Either or both in one call; neither is a 400, so a request that would
 * do nothing says so.
 *
 * A new frequency applies from the last read and not from now, and keeps the
 * back-off a failing source has earned. Counting from now would let a click on
 * the dropdown postpone a read that was already due, and counting from nothing
 * would forgive a dead page the week it had been waiting. A source never read
 * has no last read and stays due.
 */
admin.patch(
  '/catalog/sources/:id',
  zValidator(
    'json',
    z
      .object({
        enabled: z.boolean().optional(),
        cadenceHours: z.number().int().refine(isCadence, 'not a frequency that is offered').optional(),
      })
      .refine((b) => b.enabled !== undefined || b.cadenceHours !== undefined, 'nothing to change'),
  ),
  async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id)) return c.json({ error: 'not found' }, 404)
    const body = c.req.valid('json')
    const db = getDb(c.env.DB)
    const [row] = await db.select().from(catalogSources).where(eq(catalogSources.id, id))
    if (!row) return c.json({ error: 'not found' }, 404)

    const patch: Partial<typeof catalogSources.$inferInsert> = {}
    if (body.enabled !== undefined) patch.enabled = body.enabled ? 1 : 0
    if (body.cadenceHours !== undefined && body.cadenceHours !== row.cadenceHours) {
      patch.cadenceHours = body.cadenceHours
      if (row.lastFetchedAt) patch.nextDueAt = followingRead(new Date(row.lastFetchedAt), body.cadenceHours, row.failures)
    }
    if (Object.keys(patch).length) await db.update(catalogSources).set(patch).where(eq(catalogSources.id, id))
    return c.json({ ok: true })
  },
)

/**
 * The shared catalog, as the landing page will show it, with the switch that
 * takes an entry off it. Reads the catalog only — listing facts that belong to
 * nobody — so nothing here reaches an artist's rows.
 */
admin.get('/listings', async (c) => {
  const { limit, offset } = parsePaging(c.req.query('limit'), c.req.query('offset'))
  // A search by name or organiser. The LIKE wildcards are blanked rather than
  // escaped: a stray % or _ typed into a search box should match nothing it
  // was not meant to, and nobody searches for one on purpose.
  const q = (c.req.query('q') ?? '').replace(/[%_\\]/g, ' ').trim().slice(0, 80)
  const where = q ? or(like(opportunities.name, `%${q}%`), like(opportunities.organizer, `%${q}%`)) : undefined
  const db = getDb(c.env.DB)
  const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(opportunities).where(where)
  const rows = await db
    .select({
      id: opportunities.id,
      category: opportunities.category,
      name: opportunities.name,
      organizer: opportunities.organizer,
      url: opportunities.url,
      deadline: opportunities.deadline,
      location: opportunities.location,
      public: opportunities.public,
      firstSeenAt: opportunities.firstSeenAt,
    })
    .from(opportunities)
    .where(where)
    .orderBy(desc(opportunities.firstSeenAt), desc(opportunities.id))
    .limit(limit)
    .offset(offset)
  return c.json({ total: Number(n), items: rows.map((r) => ({ ...r, public: r.public === 1 })) })
})

admin.patch('/listings/:id', zValidator('json', z.object({ public: z.boolean() })), async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) return c.json({ error: 'not found' }, 404)
  await getDb(c.env.DB)
    .update(opportunities)
    .set({ public: c.req.valid('json').public ? 1 : 0 })
    .where(eq(opportunities.id, id))
  return c.json({ ok: true })
})

admin.get('/invites', async (c) => {
  const rows = await listInvites(c.env)
  return c.json({
    items: rows.map((row) => ({
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      state: row.state,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      redeemedAt: row.redeemedAt,
      revokedAt: row.revokedAt,
    })),
    /**
     * Whether Scout can email an invitation itself.
     *
     * The binding no longer carries a one-address allowlist; `sendMail` refuses
     * any address that is not on an account or a live invitation instead (see
     * shared/recipients.ts), so an invitation's own address is mailable for
     * exactly as long as the invitation is. Reported rather than assumed, so a
     * deployment with no binding shows Copy alone instead of a box that throws.
     */
    canMail: mailerConfigured(c.env),
  })
})

/**
 * Issue one.
 *
 * A passkey touch, because this creates a credential that grants an account —
 * squarely the "changes who can get in" rule, and the largest instance of it
 * in the app.
 *
 * The address is typed by the owner and fixed here. The person redeeming does
 * not choose it: at signup there is nothing on file, so it has to come from
 * somewhere trusted, and this is that place.
 */
admin.post(
  '/invites',
  zValidator(
    'json',
    z.object({
      email: z.string().trim().email(),
      displayName: z.string().trim().max(80).optional(),
      /** Email the link as well as showing it. The link is shown either way. */
      send: z.boolean().optional(),
    }),
  ),
  async (c) => {
    const actor = adminOf(c)
    if (!elevationState({ now: new Date(), elevatedAt: actor.session.elevatedAt }).elevated) {
      return c.json(
        { error: 'Confirm it is you before inviting somebody.', needsElevation: true },
        403,
      )
    }

    const body = c.req.valid('json')
    const issued = await issueInvite(c.env, {
      email: body.email,
      displayName: body.displayName || null,
      issuedBy: actor.userId,
    })

    // Mailed to the address fixed above and nowhere else — `sendMail` checks it
    // against the live invitations, which this one now is. A failed send does
    // not undo the invitation: the link is still returned, and copying it is
    // the fallback that always works.
    let mailed = false
    let mailError: string | null = null
    if (body.send && mailerConfigured(c.env)) {
      const base = (c.env.DASHBOARD_URL ?? new URL(c.req.url).origin).replace(/\/$/, '')
      const mail = inviteEmail({
        url: `${base}/#join/${issued.token}`,
        name: body.displayName || null,
        expiresOn: new Date(issued.expiresAt).toLocaleDateString('en-CA', {
          dateStyle: 'long',
          timeZone: 'UTC',
        }),
        identity: senderIdentity(c.env),
      })
      try {
        await sendMail(c.env, {
          to: body.email,
          audience: 'invite',
          from: c.env.AUTH_EMAIL_SENDER ?? 'login@sundogsmusic.ca',
          ...mail,
        })
        mailed = true
      } catch (err) {
        mailError = err instanceof Error ? err.message : 'the email could not be sent'
      }
    }

    // The one and only time the token exists outside the invitee's browser.
    // Losing it means revoking and reissuing, which is the correct cost for a
    // credential — the same bargain an agent token makes.
    return c.json({ id: issued.id, token: issued.token, expiresAt: issued.expiresAt, mailed, mailError }, 201)
  },
)

/**
 * Withdraw one that has not been used.
 *
 * No passkey touch. Revoking removes access rather than granting it, and the
 * rule is narrow on purpose: a prompt you see constantly is one you stop
 * reading, and this is the safe direction of the same action.
 */
admin.delete('/invites/:id', async (c) => {
  const revoked = await revokeInvite(c.env, c.req.param('id'))
  // A redeemed invitation answers 409 rather than 404: it exists, and the
  // reason it cannot be withdrawn is that somebody already has the account.
  // Deleting the row would make that account's origin unreadable.
  if (!revoked) return c.json({ error: 'That invitation cannot be withdrawn.' }, 409)
  return c.json({ id: c.req.param('id'), revoked: true })
})

/**
 * A path segment into a tenant that exists, or null.
 *
 * `asTenantId` would happily brand any non-empty string, so the check against
 * the table is what stands between a typo and a delete that matches nothing
 * and reports success.
 */
async function resolveTenant(binding: D1Database, raw: string | undefined) {
  if (!raw?.trim()) return null
  const row = await getDb(binding).select().from(tenants).where(eq(tenants.id, raw)).get()
  return row ? asTenantId(row.id) : null
}

/**
 * The artist survey's results (docs/artist-survey-questionnaire.md). Platform
 * data with no tenant, read here and nowhere else.
 *
 * `GET /survey` is the summary the owner reads: who answered, with every group
 * under ten suppressed, and the ranking and the dollar values with their error
 * bars. `GET /survey/export` is the raw rows as a spreadsheet, which is not
 * suppressed and is the owner's alone. Neither takes a response id, and neither
 * can reach an artist's work: this router names no scoped table.
 *
 * The two query flags leave the flagged respondents out of the ranking and the
 * choices, so the result can be read with and without them. Nobody is dropped
 * unless asked, and the counts of who was flagged are always shown.
 */
const SURVEY_ROWS = 5000

async function surveyRespondents(binding: D1Database): Promise<{ respondents: Respondent[]; truncated: boolean }> {
  const rows = await getDb(binding)
    .select()
    .from(surveyResponses)
    .orderBy(desc(surveyResponses.createdAt))
    .limit(SURVEY_ROWS)
  return {
    respondents: rows.map(toRespondent).filter((r): r is Respondent => r !== null),
    truncated: rows.length === SURVEY_ROWS,
  }
}

/**
 * What the owner's panel shows and edits about whether the survey is open.
 * The contact address and site key are returned because both are public in the
 * survey itself; the Turnstile secret is only ever reported as set or not.
 */
async function surveyConfigView(c: { env: Env; req: { url: string } }) {
  const cfg = await readSurveyConfig(c.env, new URL(c.req.url).origin)
  return {
    open: cfg.open,
    asked: cfg.wanted,
    contact: cfg.contact,
    siteKey: cfg.siteKey,
    secretSet: cfg.secretSet,
    botCheck: cfg.botCheck,
    resultsUrl: cfg.resultsUrl,
    changedAt: cfg.changedAt,
  }
}

admin.get('/survey', async (c) => {
  if (!adminOf(c)) return c.json({ error: 'not available' }, 403)
  const { respondents, truncated } = await surveyRespondents(c.env.DB)
  return c.json({
    config: await surveyConfigView(c),
    summary: summarise(respondents, {
      failedCheck: c.req.query('failedCheck') === '1',
      speeders: c.req.query('speeders') === '1',
    }),
    truncated,
  })
})

/**
 * Open it, close it, and say who to ask.
 *
 * No passkey touch beyond being in admin mode. This changes whether a public
 * page accepts answers, not who can get into the app, and the elevation rule is
 * narrow on purpose: closing a survey is the action you want to be able to take
 * in a hurry. The refusal that matters is `writeSurveySettings`'s — it will not
 * leave the survey on with nobody to contact.
 *
 * The site key is checked against the shape Cloudflare issues rather than
 * trusted: it is handed to every respondent's browser.
 */
const SITE_KEY = /^[A-Za-z0-9_-]{8,100}$/

admin.patch(
  '/survey/settings',
  zValidator(
    'json',
    z
      .object({
        open: z.boolean(),
        contact: z.union([z.string().trim().email().max(254), z.literal('')]).nullable(),
        siteKey: z.union([z.string().trim().regex(SITE_KEY, 'That does not look like a Turnstile site key.'), z.literal('')]).nullable(),
      })
      .partial()
      .strict(),
  ),
  async (c) => {
    if (!adminOf(c)) return c.json({ error: 'not available' }, 403)
    const current = await readSurveyConfig(c.env, new URL(c.req.url).origin)
    const result = await writeSurveySettings(c.env, current, c.req.valid('json'))
    if (!result.ok) return c.json({ error: result.error }, 409)
    return c.json({ config: await surveyConfigView(c) })
  },
)

/**
 * The Google picker's two public values: the browser API key and the Cloud
 * project number. Admin mode and nothing more, like the survey's switches: it
 * changes whether artists can add files to their Drive folder, not who can get
 * in, and both values are handed to every artist's browser by `/api/drive`.
 *
 * Shapes are checked rather than trusted because a wrong value here fails
 * somewhere else, in Google's own dialog, with a message that does not say
 * which half was wrong. The project number is digits only on purpose: the
 * project *ID* (`my-project-123`) is the value people reach for first, and it
 * would be accepted by anything looser.
 */
const PICKER_API_KEY = /^[A-Za-z0-9_-]{20,100}$/
const PROJECT_NUMBER = /^\d{6,15}$/

admin.get('/drive-picker', async (c) => {
  if (!adminOf(c)) return c.json({ error: 'not available' }, 403)
  return c.json(await readPickerView(c.env))
})

admin.patch(
  '/drive-picker',
  zValidator(
    'json',
    z
      .object({
        apiKey: z
          .union([
            z.string().trim().regex(PICKER_API_KEY, 'That does not look like an API key. It is one long string of letters and numbers.'),
            z.literal(''),
          ])
          .nullable(),
        appId: z
          .union([
            z.string().trim().regex(PROJECT_NUMBER, 'The project number is digits only. A name with letters and dashes is the project ID, which is a different thing.'),
            z.literal(''),
          ])
          .nullable(),
      })
      .partial()
      .strict(),
  ),
  async (c) => {
    if (!adminOf(c)) return c.json({ error: 'not available' }, 403)
    await writePickerSettings(c.env, c.req.valid('json'))
    return c.json(await readPickerView(c.env))
  },
)

/**
 * The public summary: preview it, publish it, take it down.
 *
 * `GET` builds what would be published *now* and says why it cannot be, if it
 * cannot. `POST` publishes it, and carries the digest of the preview that was
 * looked at: the Worker rebuilds from the responses as they are at that moment
 * and refuses if the result is not the one reviewed, because new responses may
 * have arrived in between. The browser never sends the content, so it cannot be
 * made to publish anything the allow-list in `shared/surveyPublic.ts` did not
 * produce. `DELETE` takes the page down. Nothing here names a response.
 *
 * Admin mode and nothing more: publishing is reversible by the next call, and
 * the person pressing it has already paid a passkey touch to be here.
 */
const PublicationBody = z.object({
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  failedCheck: z.boolean().optional(),
  speeders: z.boolean().optional(),
})

async function publicationState(env: Env, flags: { failedCheck?: boolean; speeders?: boolean }) {
  const { respondents, truncated } = await surveyRespondents(env.DB)
  const blockers = publishBlockers(respondents, flags)
  if (truncated) {
    blockers.push(`There are more than ${SURVEY_ROWS.toLocaleString('en-CA')} responses, and the summary reads only the newest. It cannot be published until that is handled.`)
  }
  const preview = blockers.length === 0 ? buildPublicResults(respondents, { now: new Date().toISOString(), exclusions: flags }) : null
  return { blockers, preview }
}

admin.get('/survey/publication', async (c) => {
  if (!adminOf(c)) return c.json({ error: 'not available' }, 403)
  const flags = { failedCheck: c.req.query('failedCheck') === '1', speeders: c.req.query('speeders') === '1' }
  const { blockers, preview } = await publicationState(c.env, flags)
  const published = await readPublication(c.env)
  c.header('Cache-Control', 'no-store')
  return c.json({
    blockers,
    preview,
    fingerprint: preview ? await fingerprint(preview) : null,
    published: await summarisePublication(published, preview),
  })
})

admin.post('/survey/publication', zValidator('json', PublicationBody), async (c) => {
  if (!adminOf(c)) return c.json({ error: 'not available' }, 403)
  const body = c.req.valid('json')
  const { blockers, preview } = await publicationState(c.env, body)
  if (!preview) return c.json({ error: blockers[0] ?? 'There is nothing to publish.' }, 409)
  if ((await fingerprint(preview)) !== body.fingerprint) {
    return c.json({ error: 'New responses have come in since you looked. Review the new version, then publish it.', changed: true }, 409)
  }
  await writePublication(c.env, preview)
  return c.json({ published: await summarisePublication(preview, preview) })
})

admin.delete('/survey/publication', async (c) => {
  if (!adminOf(c)) return c.json({ error: 'not available' }, 403)
  await clearPublication(c.env)
  return c.json({ ok: true })
})

admin.get('/survey/export', async (c) => {
  if (!adminOf(c)) return c.json({ error: 'not available' }, 403)
  const { respondents } = await surveyRespondents(c.env.DB)
  return new Response(toCsv(respondents), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="artist-survey.csv"',
      'Cache-Control': 'no-store',
    },
  })
})

export default admin
