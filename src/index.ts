import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { Env } from './types'
import overview from './routes/overview'
import review from './routes/review'
import gigs from './routes/gigs'
import sync from './routes/sync'
import promo from './routes/promo'
import reference from './routes/reference'
import artist from './routes/artist'
import application from './routes/application'
import taskRuns from './routes/taskRuns'
import reminders from './routes/reminders'
import health from './routes/health'
import calendarConnect from './routes/calendarConnect'
import tasksConnect, { routing as nudgeRouting } from './routes/tasksConnect'
import notifications, { pruneNotifications } from './routes/notifications'
import { pruneReplies } from './lib/replyRetention'
import travel from './routes/travel'
import { enrichTravel } from './lib/travelEnrich'
import digest, { composeDigest, recordDigest } from './routes/digest'
import syncReconcile from './routes/syncReconcile'
import replies, { runReplyScan } from './routes/replies'
import matching from './routes/matching'
import catalogAgent from './routes/catalogAgent'
import { matchNewForTenant } from './lib/catalogMatch'
import backfill, { runNotesBackfillOnce } from './routes/backfill'
import auth from './routes/auth'
import gmailDrafts from './routes/gmailDrafts'
import agentTokens from './routes/agentTokens'
import admin from './routes/admin'
import profile from './routes/profile'
import onboarding from './routes/onboarding'
import appearance from './routes/appearance'
import pageHints from './routes/pageHints'
import feedbackRoute from './routes/feedback'
import stagePlotRoute from './routes/stagePlot'
import documentReadings from './routes/documentReadings'
import publicSite from './routes/publicSite'
import surveyRoute from './routes/survey'
import { relinkMissing, runCatalogBackfillOnce } from './lib/catalog'
import { pollSources, pruneCandidates } from './lib/sourcePoll'
import { reopenIntakes } from './lib/intakes'
import { refreshProgrammes } from './lib/programmeRefresh'
import { promoteCandidates } from './lib/promoteCandidates'
import { pruneInviteRequests } from './lib/inviteRequests'
import { pruneInvites } from './lib/invites'
import connectors from './routes/connectors'
import manitobaMusic from './routes/manitobaMusic'
import associationsRoute, { scanProfiles } from './routes/associations'
import showsRoute from './routes/shows'
import driveRoute from './routes/drive'
import googleAccounts from './routes/googleAccounts'
import { epk as epkRoute, publicEpk } from './routes/epk'
import { readDigestSettings } from './lib/settings'
import { readAccountDigest, recordDigestSent } from './lib/digestSettings'
import { isDigestDue } from '../shared/digestSchedule'
import { sendMail, mailerConfigured } from './lib/mailer'
import { gmailConfigured } from './lib/gmail'
import { recordEvent } from './lib/notificationEvents'
import { pruneAuth, readSession } from './lib/auth'
import { actorForBearer, actorForSession, listTenants, ownerTenant } from './lib/actor'
import { pruneEvents } from './lib/notificationEvents'
import { pruneUsage, recordUsage } from './lib/usage'
import { eq } from 'drizzle-orm'
import { getDb } from './db'
import { gigOpportunities } from './db/schema'
import { scoped, type TenantId } from './db/scope'
import { readGigs } from './db/gigRows'
import { reconcileAllGigs, type GigRow } from './lib/gigNudges'
import { revisitForms } from './lib/formRevisit'
import { checkPendingTerms } from './lib/syncTerms'
import { readNudgePreferences } from './lib/nudgeSettings'
import type { RootEnv } from './context'
import { originAllowed, relyingParty } from '../shared/auth'
import { agentMayCall } from '../shared/agentRoutes'
import { localParts } from '../shared/digestSchedule'
import { runCredentialChecks } from './lib/credentialCheck'
import { requestLog } from './lib/requestLog'
import { SURVEY_RESULTS_PATH } from './lib/surveySettings'

const app = new Hono<RootEnv>()

// Paths only: a query string is where OAuth puts its code. See requestLog.ts.
app.use('/api/*', requestLog())

/**
 * CORS, narrowed to this deployment.
 *
 * It was `cors()` — every origin — which was harmless while Cloudflare Access
 * turned strangers away at the edge and nothing here relied on a cookie.
 * Both halves of that changed at once. A wildcard `Access-Control-Allow-Origin`
 * already refuses to carry credentials, so this is not the lock; narrowing it
 * just means a cross-site page is told no at the preflight rather than after
 * the route has run.
 */
app.use('/api/*', (c, next) => {
  const party = relyingParty({ dashboardUrl: c.env.DASHBOARD_URL, requestUrl: c.req.url })
  return cors({
    origin: party ? party.origins : [],
    credentials: true,
  })(c, next)
})

/**
 * The security boundary, and now the only one.
 *
 * Cloudflare Access used to sit in front of `dashboard.dougmcarthur.net` and
 * this file had no auth in it at all — every request that reached the Worker
 * had already been let through at the edge. Passkey login moved that job in
 * here (see src/lib/auth.ts and docs/passkey-login.md), which changes what a
 * mistake costs: a route that is not covered by this middleware is public to
 * the internet, not merely public to whoever Access already trusted.
 *
 * So the check is one middleware over the whole API with a written-down list
 * of exemptions, rather than something each router opts into. Adding a router
 * cannot forget to authenticate; the only way to be public is to appear
 * below.
 *
 * Static assets stay unauthenticated on purpose — the login screen is one of
 * them, and a sign-in page you have to be signed in to fetch is not a design
 * anyone can use. Nothing under `/assets` reads the database.
 */
const PUBLIC_API_PREFIXES = [
  // The ceremonies themselves. Signing in cannot require being signed in.
  '/api/auth/',
  // A shared EPK, read by whoever holds its link. The link's token, in the
  // request body, is the credential; see src/routes/epk.ts.
  '/api/public/',
]

/**
 * The oversight surface, which is a different surface rather than a bigger one.
 *
 * A request under this prefix is served only to an owner whose session is in
 * admin mode, and a request anywhere else is refused *to* that session. The two
 * halves matter equally: without the second, admin mode would be an artist
 * session with extra pages, and the guarantee made to an invited artist —
 * that their gig notes are theirs — would rest on the owner not clicking a
 * link. See docs/multi-tenant-plan.md.
 *
 * The routes check the role themselves as well. A hidden button is still a URL.
 */
const ADMIN_API_PREFIX = '/api/admin/'

app.use('/api/*', async (c, next) => {
  const path = new URL(c.req.url).pathname
  if (PUBLIC_API_PREFIXES.some((prefix) => path.startsWith(prefix))) return next()

  // Two credentials, and they are for two different callers: a browser sends
  // the session cookie, the out-of-repo research agents send a bearer token.
  // The token is tried first because an agent never sends a cookie; both are
  // a single hashed-key read now that the shared-secret compare is gone.
  //
  // Both now answer the same question, and it is a wider one than they used to
  // answer. Authenticating a request was enough while one artist owned every
  // row; what a route needs now is **whose rows** — so the middleware resolves
  // an actor rather than a boolean, and a credential that cannot be resolved
  // to a tenant is refused. See src/lib/actor.ts.
  const wantsAdmin = path.startsWith(ADMIN_API_PREFIX)

  const agent = await actorForBearer(c.env, c.req.header('Authorization'))
  if (agent) {
    // A research agent has no account and no mode. It is refused the oversight
    // surface outright rather than being asked to switch to something it cannot
    // have.
    if (wantsAdmin) return c.json({ error: 'not available to an agent token' }, 403)
    // Every agent token is limited to what research needs. The Worker decides
    // that rather than the agent's tool list, because a routine has a shell and
    // its credential rides on every request to this host — see
    // shared/agentRoutes.ts. There is no unlimited bearer any more: the shared
    // `API_TOKEN` that was is gone.
    if (!agentMayCall(c.req.method, path)) {
      return c.json({ error: 'not available to an agent token' }, 403)
    }
    c.set('actor', agent)
    return next()
  }

  const session = await readSession(c.env, c.req.header('Cookie'))
  if (!session) return c.json({ error: 'not signed in' }, 401)

  const actor = await actorForSession(c.env, session)
  // A valid session whose account resolves to no tenant. It should not happen
  // — 0021 defaulted every existing row — and the answer to not knowing whose
  // rows these are has to be none of them, never all of them.
  if (!actor) return c.json({ error: 'not signed in' }, 401)

  // The two refusals that make the surfaces separate. Each names the mode the
  // request would need, because the honest answer to "why did that 403" is
  // "you are on the other surface", and a client that knows which one can offer
  // the switch instead of an error.
  if (wantsAdmin && actor.kind !== 'admin') {
    return c.json({ error: 'Switch to admin mode first.', needsMode: 'admin' }, 403)
  }
  if (!wantsAdmin && actor.kind === 'admin') {
    return c.json({ error: 'This is not available in admin mode.', needsMode: 'artist' }, 403)
  }

  if (actor.kind === 'admin') c.set('admin', actor)
  else c.set('actor', actor)

  // Second lock on cross-site writes. `SameSite=Lax` on the cookie is the
  // first and does most of the work; this catches a browser that sends the
  // cookie anyway with an `Origin` this deployment has never heard of. A
  // request with no `Origin` passes, which is every non-browser caller — but
  // those have already had to present the bearer token above to get here.
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const party = relyingParty({ dashboardUrl: c.env.DASHBOARD_URL, requestUrl: c.req.url })
    if (party && !originAllowed(c.req.header('Origin'), party.origins)) {
      return c.json({ error: 'cross-site request refused' }, 403)
    }
  }

  return next()
})

app.route('/api/auth', auth)
app.route('/api/gmail', gmailDrafts)
app.route('/api/agent-tokens', agentTokens)
app.route('/api/profile', profile)
app.route('/api/onboarding', onboarding)
app.route('/api/appearance', appearance)
app.route('/api/page-hints', pageHints)
app.route('/api/feedback', feedbackRoute)
app.route('/api/stage-plot', stagePlotRoute)
app.route('/api/document-readings', documentReadings)
app.route('/api/connectors/manitoba-music', manitobaMusic)
app.route('/api/connectors/associations', associationsRoute)
app.route('/api/connectors', connectors)
app.route('/api/shows', showsRoute)
app.route('/api/epk', epkRoute)
app.route('/api/drive', driveRoute)
app.route('/api/google', googleAccounts)
app.route('/api/public', publicEpk)
// The logged-out landing page: the catalog's recent listings and the
// invitation request form. Public under the same prefix; see publicSite.ts.
app.route('/api/public', publicSite)
// The artist survey: public, anonymous, and closed until it can name a contact.
// See survey.ts and docs/artist-survey-questionnaire.md.
app.route('/api/public', surveyRoute)
// The oversight surface. See ADMIN_API_PREFIX above for what the middleware
// does with it, in both directions.
app.route('/api/admin', admin)
app.route('/api/overview', overview)
app.route('/api/review', review)
// NOTE: before '/api/gigs', for the same reason the reconcile router is
// registered before '/api/sync' — a router mounted on a longer path has to be
// offered the request first.
app.route('/api/gigs/:id/application', application)
app.route('/api/gigs', gigs)
// NOTE: must be registered before '/api/sync' — otherwise the sync router's
// GET '/:id' route matches '/reconcile' first and swallows this endpoint.
app.route('/api/sync/reconcile', syncReconcile)
app.route('/api/sync', sync)
app.route('/api/promo', promo)
app.route('/api/artist', artist)
app.route('/api/reference-docs', reference)
app.route('/api/task-runs', taskRuns)
app.route('/api/reminders', reminders)
app.route('/api/backfill', backfill)
app.route('/api/health', health)
app.route('/api/calendar', calendarConnect)
app.route('/api/tasks', tasksConnect)
app.route('/api/nudges', nudgeRouting)
app.route('/api/replies', replies)
app.route('/api/matching', matching)
app.route('/api/catalog', catalogAgent)
app.route('/api/notifications', notifications)
app.route('/api/digest', digest)
app.route('/api/travel', travel)

app.notFound((c) => c.json({ error: 'not found' }, 404))

app.onError((err, c) => {
  console.error(err)
  return c.json({ error: err.message }, 500)
})

// The address the survey's notice gives for its results. The app routes on the
// hash, so the path is a front door onto `#survey-results` rather than a second
// way of routing — and it is a route here, so the link is never a 404.
app.get(SURVEY_RESULTS_PATH, (c) => c.redirect('/#survey-results', 302))

// Fall through to static assets for non-API routes
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

/**
 * The weekly digest, on a Cron Trigger (see `[triggers]` in wrangler.toml).
 *
 * Three guards, each of which is a way this could become unwelcome rather than
 * a way it could fail:
 *
 *  - Off unless switched on, so a deploy never starts emailing by itself.
 *  - Nothing sent when there is nothing to say. An empty digest is how you
 *    learn to ignore the full ones.
 *  - The reporting marks are written only after the send resolves, so a
 *    failed send does not silently swallow a week of changes by recording
 *    them as already reported.
 *
 * Errors are logged and swallowed rather than rethrown: a cron failure has
 * nobody to report to, and an unhandled rejection here would be invisible
 * except as a retry.
 */
async function runDigest(env: Env, tenant: TenantId): Promise<void> {
  const settings = await readAccountDigest(env, tenant)
  if (!settings.enabled) return
  if (!mailerConfigured(env)) {
    console.error('digest: enabled but no email binding, nothing sent')
    return
  }
  if (!settings.recipient) {
    console.error('digest: enabled but no recipient is set, nothing sent')
    return
  }

  // The cron now fires hourly and this decides whether the hour is the one,
  // because the schedule lives in app_settings where it can be changed without
  // a deploy. `isDigestDue` also carries the once-per-day guard.
  const due = isDigestDue({
    now: new Date(),
    schedule: settings.schedule,
    lastSentAt: settings.lastSentAt,
  })
  if (!due.due) return

  const { digest: built, subject, html, text } = await composeDigest(env, tenant)
  if (built.empty) return

  try {
    await sendMail(env, {
      to: settings.recipient,
      audience: settings.audience,
      tenant,
      from: settings.sender,
      subject,
      text,
      html,
    })
  } catch (err) {
    // A digest that fails to send is the one failure nothing else can tell you
    // about: the digest *is* the channel that reaches you when you are not
    // looking at the dashboard. So this is critical, and it is written before
    // the throw so the record survives the retry.
    await recordEvent(env, tenant, {
      kind: 'digest',
      tier: 'critical',
      title: 'Weekly digest failed to send',
      body: err instanceof Error ? err.message : String(err),
      href: '#settings/reminders',
      action: 'Check email',
      dedupeKey: `digest:failed:${due.localDate}`,
    })
    throw err
  }

  await recordDigest(env, tenant, built)
  // Written only after the send resolves, for the same reason the reporting
  // marks are: a failed send must be retried on the next tick, not counted as
  // this week's.
  await recordDigestSent(env, tenant, new Date())

  await recordEvent(env, tenant, {
    kind: 'digest',
    tier: 'info',
    title: `Weekly digest sent: ${built.focus.length} to act on`,
    body: subject,
    href: '#review/needs',
    action: 'Open queue',
    dedupeKey: `digest:sent:${due.localDate}`,
  })
}

/**
 * Housekeeping, once a day rather than on every hourly tick.
 *
 * Pinned to a local hour instead of tracked in a settings row: it needs no
 * state, it cannot drift, and a tick missed at 3am costs a day of retention on
 * a table measured in tens of rows.
 */
async function runHousekeeping(env: Env, tenants: TenantId[]): Promise<void> {
  const settings = await readDigestSettings(env)
  if (localParts(new Date(), settings.schedule.timezone).hour !== 3) return

  // Marks, per tenant. Deciding which are dead needs that tenant's live feed,
  // so this is genuinely one artist at a time.
  let marks = 0
  for (const tenant of tenants) marks += (await pruneNotifications(env, tenant)).marks

  // Today's usage sample, also per tenant and for a stronger reason: this is
  // the one place code counts a tenant's rows on the owner's behalf, and it
  // does it *as* the tenant and emits a number. See src/lib/usage.ts.
  //
  // The day is UTC rather than the artist's local date. A daily sample has to
  // agree with itself across runs, and the alternative — each tenant's own
  // midnight — would need a timezone this app does not ask anybody for.
  const today = new Date().toISOString().slice(0, 10)
  for (const tenant of tenants) await recordUsage(env, tenant, today)

  // Events, once. Retention is one platform rule — "nothing older than thirty
  // days" — and expressing it as N deletes would be N ways to get it wrong.
  const events = await pruneEvents(env)
  const samples = await pruneUsage(env)
  if (marks || events || samples) {
    console.log(`pruned ${marks} marks, ${events} notification events, ${samples} usage rows`)
  }
  // Mail you dismissed, per tenant because the rows are an artist's own:
  // anything a dismissed reply still holds is forgotten, and a tombstone the
  // scan can no longer reach is deleted. Dismissing already forgets in the
  // same write, so after the first run this is a sweep that usually finds
  // nothing — which is what a retention rule should look like from outside.
  // See src/lib/replyRetention.ts.
  let forgotten = 0
  let tombstones = 0
  for (const tenant of tenants) {
    const done = await pruneReplies(env, tenant)
    forgotten += done.forgotten
    tombstones += done.deleted
  }
  if (forgotten || tombstones) {
    console.log(`forgot the content of ${forgotten} dismissed replies, deleted ${tombstones} tombstones`)
  }

  // Expired sessions, spent challenges and dead setup codes. Not a
  // correctness matter — every one of them is checked against the clock when
  // it is read — so this only stops three tables growing without limit.
  await pruneAuth(env)

  // Invitation requests are a stranger's name and address. Kept long enough to
  // answer, and no longer — the landing page says as much.
  await pruneInviteRequests(env, new Date())

  // The other half of that: an invitation the owner issued and nobody used
  // holds the name and address typed for it. Platform state, so once rather
  // than per tenant, and only where `redeemed_at` is empty: a used one leaves
  // with its account. Guarded like the steps below, so a failure here cannot
  // skip the credential check after it.
  try {
    const gone = await pruneInvites(env, new Date())
    if (gone) console.log(`pruned ${gone} unused invitations`)
  } catch (err) {
    console.error('invitation pruning failed:', err)
  }

  // Platform-level, like event retention: what the source poller read is not
  // any artist's. Ignored items are kept two months so the verdicts can be
  // audited for what they missed; closed and stale ones six.
  try {
    const gone = await pruneCandidates(env, new Date())
    if (gone) console.log(`pruned ${gone} source candidates`)
  } catch (err) {
    console.error('candidate pruning failed:', err)
  }

  // Ask Google whether the stored credentials are still accepted.
  //
  // This is the part that makes a dead credential *findable*. A refresh token
  // that Google stopped accepting breaks the reply scan and the calendar
  // reconcile silently — there is no error anybody sees, because the jobs that
  // would have failed are the ones nobody is watching. Checking on the same
  // daily tick means the bell raises it within a day instead of whenever
  // somebody happens to open Settings and wonder.
  //
  // Platform-level, like event retention beside it: these are Worker secrets,
  // not any artist's rows, so there is no tenant to loop over.
  //
  // Errors are swallowed here as everywhere in the cron, and the probe itself
  // already distinguishes a refusal from an unreachable Google — so a bad
  // night for the network records "could not check" rather than inventing a
  // verdict about the credential.
  try {
    await runCredentialChecks(env, new Date())
  } catch (err) {
    console.error('credential check failed:', err)
  }

  // Link the rows whose catalog write failed when they were filed. Filing never
  // waits on the catalog, so a hiccup there leaves a gig with no entry, and the
  // one-shot backfill above will not come back for it. Per tenant, and quiet
  // when there is nothing to do, which is nearly always.
  for (const tenant of tenants) {
    try {
      const linked = await relinkMissing(env, tenant)
      if (linked) console.log(`catalog: linked ${linked} rows for ${tenant} that missed it when filed`)
    } catch (err) {
      console.error('catalog relink failed:', err)
    }
  }

  // Go back to the application forms that were not there the first time.
  //
  // A research agent files a festival when it finds it, which is often before
  // the window opens, and nothing else would ever look again. Per tenant, one
  // gig after another and a few a night, for the reasons `revisitForms` gives;
  // and *before* the reminder reconcile below, so the "applications open" task
  // that reconcile writes points at a panel that has already been filled in.
  // See shared/formRevisit.ts for which gigs, and when.
  for (const tenant of tenants) {
    try {
      const run = await revisitForms(env, tenant, today)
      if (run.read) {
        console.log(
          `form revisit for ${tenant}: ${run.read} read of ${run.due} due, ${run.opened} opened, ` +
            `${run.needsYou} need you, ${run.stillMissing} not found`,
        )
      }
    } catch (err) {
      console.error('form revisit failed:', err)
    }
  }

  // Read the websites of the sync targets nobody has read. This is how a target
  // whose own site says "no unsolicited material" gets found when whoever filed
  // it did not look, and how the ones filed before the check existed get
  // looked at at all. Per tenant, a few a night, one site after another: see
  // src/lib/syncTerms.ts.
  for (const tenant of tenants) {
    try {
      const run = await checkPendingTerms(env, tenant, today)
      if (run.checked || run.retracted) {
        console.log(
          `sync terms for ${tenant}: ${run.checked} read of ${run.due} due, ${run.closed} newly refusing pitches, ${run.retracted} refusals withdrawn`,
        )
      }
    } catch (err) {
      console.error('sync terms check failed:', err)
    }
  }

  // A programme that has opened again. A New row whose date has gone follows
  // its programme to the newer one, and a passed or missed intake is offered
  // again as a new row, with a bell event saying so. Per tenant, because what
  // an artist passed on is theirs, and *before* the reconcile below so the new
  // date has its reminders the same night. See shared/intakes.ts.
  for (const tenant of tenants) {
    try {
      const run = await reopenIntakes(env, tenant, today, new Date().toISOString())
      if (run.advanced || run.reoffered) {
        console.log(`intakes for ${tenant}: ${run.advanced} moved to a newer date, ${run.reoffered} offered again`)
      }
    } catch (err) {
      console.error('reopening intakes failed:', err)
    }
  }

  // Bring each artist's calendar and task list back into line with their rows.
  //
  // Per tenant, because the plan is derived from that artist's own rows and
  // their own preferences — there is nothing platform-level to share here, so
  // this is genuinely one artist at a time like the marks above.
  //
  // It runs daily rather than on edit because one of the five nudges does not
  // follow from an edit at all: an application crosses `NO_REPLY_DAYS` because
  // time passed, and nothing writes to the row on the day it does. It also
  // catches connecting Tasks for the first time and changing where a kind of
  // reminder goes, neither of which touches a gig row. See
  // `reconcileAllGigs`.
  for (const tenant of tenants) {
    try {
      await reconcileGigNudges(env, tenant, today)
    } catch (err) {
      console.error('nudge reconcile failed:', err)
    }
  }

  // Re-read every connected music association profile, and ring the bell for
  // anything that has appeared since the last read. Per tenant, because the
  // profiles are each artist's own; one artist after another, because these
  // are small sites and the cron should not arrive at them in a burst. See
  // shared/profileScan.ts.
  for (const tenant of tenants) {
    try {
      const { read, announced } = await scanProfiles(env, tenant)
      if (announced) console.log(`profile scan: ${read} read, ${announced} new items for ${tenant}`)
    } catch (err) {
      console.error('profile scan failed:', err)
    }
  }

  // Match what research collected since yesterday to each artist, a few at a
  // time and only what they asked for, with a bell event saying so. Per tenant,
  // because what matches is that artist's own: their goals, their reach, their
  // province. Reads the shared catalog and writes only to this tenant's rows. See
  // src/lib/catalogMatch.ts.
  const now = new Date().toISOString()
  for (const tenant of tenants) {
    try {
      const done = await matchNewForTenant(env, tenant, today, now)
      if (done.added) console.log(`matching: ${done.added} new for ${tenant}`)
    } catch (err) {
      console.error('catalog matching failed:', err)
    }
  }
}

/** The daily reconcile, with its queries. See `reconcileAllGigs`. */
async function reconcileGigNudges(env: Env, tenant: TenantId, today: string): Promise<void> {
  const db = getDb(env.DB)
  const prefs = await readNudgePreferences(env, tenant)
  const { changed } = await reconcileAllGigs(
    env,
    {
      gigs: async () =>
        readGigs(
          await db
            .select()
            .from(gigOpportunities)
            .where(scoped(gigOpportunities, tenant)),
        ) as unknown as GigRow[],
      save: async (id, patch) => {
        // `updated_at` is deliberately left alone. Recording where a reminder
        // went is not a change to the gig, and touching it would wake every
        // snooze in the table — the same rule the notes backfill follows.
        await db
          .update(gigOpportunities)
          .set(patch)
          .where(scoped(gigOpportunities, tenant, eq(gigOpportunities.id, id)))
      },
    },
    { tenant, prefs, today },
  )
  if (changed) console.log(`reconciled reminders on ${changed} gigs for ${tenant}`)
}

/**
 * The local hours a reply scan runs on.
 *
 * Three times a day rather than every tick. Pinned to local hours instead of
 * tracked in a settings row, for the reason housekeeping is: it needs no
 * state and it cannot drift. A missed tick costs a few hours of noticing,
 * which is the right price for a mailbox — an organiser's question is urgent
 * in days, not in minutes, and twenty-four Gmail sweeps a day to find that
 * out is work nobody asked for.
 *
 * Morning, midday and evening, because those are when a reply gets read.
 */
export const REPLY_SCAN_HOURS = [7, 12, 18]

export function isReplyScanHour(hour: number): boolean {
  return REPLY_SCAN_HOURS.includes(hour)
}

/**
 * The mailbox sweep, on a schedule rather than on a button.
 *
 * The scan was already safe to run unattended — a reply you have resolved is
 * never re-proposed, which is the property that makes this a scheduling
 * question rather than a design one. Until now the property was true and
 * unused: nothing ran it but a click, so a reply sat unnoticed exactly as
 * long as you went without opening the page.
 *
 * It does not move any row. Accepting a match is still yours, and so is the
 * transition after it. See docs/reply-matching-plan.md.
 */
async function runReplyScanIfDue(env: Env, tenant: TenantId): Promise<void> {
  if (!gmailConfigured(env)) return
  const settings = await readDigestSettings(env)
  const now = new Date()
  if (!isReplyScanHour(localParts(now, settings.schedule.timezone).hour)) return

  // The queue's rule, in the one place a scan could have broken it: the
  // window `planReplyScan` derives is measured from a date, so the date is
  // computed once here rather than read again downstream.
  const today = now.toISOString().slice(0, 10)
  const result = await runReplyScan(env, tenant, today)
  if (result.stored > 0 || result.found > 0) {
    console.log(`reply scan: ${result.found} found, ${result.stored} stored, ${result.skipped} already decided`)
  }
}

/**
 * The cron tick, and the one place scope is decided without a request behind
 * it.
 *
 * Three different answers to "whose rows", and the differences are the point.
 *
 * **Housekeeping is every tenant**, because pruning marks is a per-artist
 * question — which conditions are still live is derived from that artist's own
 * feed. Event retention is not, and is done once beside it.
 *
 * **The digest is every tenant's own.** Each account has its switch and
 * schedule in `tenant_settings`, off until they turn it on, and an artist's
 * goes to the address they sign in with, never one typed into a settings row
 * (`src/lib/digestSettings.ts`). **The reply scan is the owner's tenant only**,
 * because its input is `GMAIL_REFRESH_TOKEN`, one Worker secret pointing at
 * one inbox: looping it over every tenant would scan the owner's mailbox on a
 * stranger's behalf, which is worse than not running. An artist's own mailbox
 * is a grant they would make, like Gmail drafting, and is not built.
 *
 * **The notes backfill is every tenant under one marker**, because it is a
 * one-shot over rows that predate the extractor.
 *
 * Each job's errors are logged and swallowed, as before: a cron failure has
 * nobody to report to, and a Gmail outage must not take the digest down with
 * it.
 */
async function runScheduled(env: Env): Promise<void> {
  const tenants = await listTenants(env)
  const owner = await ownerTenant(env)

  await Promise.all([
    // Every account's own digest, one after another. Each is a few reads to
    // decide whether its hour has come, and a compose only when it has; the
    // switch is off until the artist turns it on, so most ticks find nothing.
    (async () => {
      for (const tenant of tenants) {
        await runDigest(env, tenant).catch((err) => {
          console.error('digest run failed:', err)
        })
      }
    })(),
    runHousekeeping(env, tenants).catch((err) => {
      console.error('housekeeping failed:', err)
    }),
    // Trip distances, per tenant, a few gigs an hour. Asks the map services
    // nothing once every gig is measured, until a place or a home base
    // changes — see src/lib/travelEnrich.ts. Sequential across tenants,
    // because the one-request-a-second limit is the whole app's, not each
    // artist's.
    (async () => {
      for (const tenant of tenants) {
        const done = await enrichTravel(env, tenant)
        if (done.measured || done.notFound || done.failed) {
          console.log(`travel: measured ${done.measured}, not found ${done.notFound}, failed ${done.failed}, ${done.remaining} waiting`)
        }
      }
    })().catch((err) => {
      console.error('travel enrich failed:', err)
    }),
    // One-shot, and it un-arms itself. See runNotesBackfillOnce.
    runNotesBackfillOnce(env, tenants).catch((err) => {
      console.error('notes backfill failed:', err)
    }),
    // One-shot too: links every row that predates the shared catalog.
    runCatalogBackfillOnce(env, tenants).catch((err) => {
      console.error('catalog backfill failed:', err)
    }),
    // Platform-level: the pages Scout reads for calls belong to nobody, so
    // there is no tenant to loop over. A few sources per tick, one at a time;
    // which are due is each source's own back-off. See src/lib/sourcePoll.ts.
    pollSources(env).catch((err) => {
      console.error('source poll failed:', err)
    }),
    // What the poller found, followed to its programme page and added to the
    // shared catalog. Platform-level. See src/lib/promoteCandidates.ts.
    promoteCandidates(env)
      .then((run) => {
        if (run.added) console.log(`catalog: ${run.added} of ${run.looked} candidates added`)
      })
      .catch((err) => {
        console.error('candidate promotion failed:', err)
      }),
    // Platform-level too: the next intake of a programme whose last date has
    // passed, read from its own page. Three entries a tick and a week between
    // looks at one; see src/lib/programmeRefresh.ts for what it will not do.
    refreshProgrammes(env)
      .then((run) => {
        if (run.advanced) console.log(`programmes: ${run.advanced} of ${run.looked} looked at have a next intake`)
      })
      .catch((err) => {
        console.error('programme refresh failed:', err)
      }),
    owner
      ? runReplyScanIfDue(env, owner).catch((err) => {
          console.error('reply scan failed:', err)
        })
      : Promise.resolve(),
  ])
}

/**
 * The Hono app, exported by name so tests can drive it with `app.request()`.
 * The default export is the Worker handler object — it has to carry
 * `scheduled` alongside `fetch`, so it is no longer the app itself.
 */
export { app }

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // waitUntil, so a slow send cannot be cut short when scheduled() returns.
    ctx.waitUntil(runScheduled(env))
  },
}
