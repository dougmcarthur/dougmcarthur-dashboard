/**
 * Fill the local D1 database with a fixture that has production's *shape*.
 *
 * Why this exists: Overview, Review and Gigs are screens about density and
 * triage — what is due, what is stalling, what is silent, what outranks what.
 * From a clean checkout the local database is empty, so all three render empty
 * states and a UI change cannot be judged against anything. Screenshots of an
 * empty screen verify nothing; the repo already learned that a chart whose bars
 * were all width 0 passed visual review twice.
 *
 * What it is not: production's data. Nothing here is a real festival, a real
 * contact or a real fee. It reproduces the *states* the real rows produce — a
 * prose deadline, an application gone silent, a visa risk, a stopped agent —
 * because those are what the screens are built to surface.
 *
 * **Dates are computed from the day it runs**, not written down. That is the
 * opposite of the rule for test fixtures, which pin a `TODAY` so a suite means
 * the same thing on every run, and it is the same reasoning: a seeded row with
 * a hardcoded date silently stops being "due in nine days" and the screen stops
 * showing the state it was seeded to show. Re-run this and the states come back.
 *
 * **Local only, structurally.** Every wrangler call here passes `--local` and
 * there is no code path that builds a remote one. `--remote` is rejected rather
 * than ignored, because a flag that is silently dropped is one somebody trusts.
 *
 * Dry run is the default, as everywhere in `scripts/`: without `--apply` it
 * prints what it would write and touches nothing.
 *
 *   node scripts/seed-local-db.mjs            # show the plan
 *   node scripts/seed-local-db.mjs --apply    # write it
 *
 * Re-runnable: `--apply` clears the tables it owns first, so the fixture is
 * replaced rather than duplicated. It never touches the auth tables beyond the
 * one enrolment code described below, and never touches `d1_migrations`.
 */

import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { wrangler } from './lib/wrangler.mjs'

const APPLY = process.argv.includes('--apply')

if (process.argv.includes('--remote')) {
  console.error(
    'This seeds the local database only. It refuses --remote rather than ignoring it:\n' +
      'a fixture written to production would be indistinguishable from real rows.',
  )
  process.exit(1)
}

/** One source for the database name — wrangler.toml already declares it. */
function databaseName() {
  const toml = readFileSync('wrangler.toml', 'utf8')
  const match = toml.match(/^\s*database_name\s*=\s*["']([^"']+)["']/m)
  if (!match) throw new Error('No database_name in wrangler.toml.')
  return match[1]
}

// ---------------------------------------------------------------------------
// Dates, all relative to the run.

const NOW = new Date()
const day = (offset) => {
  const d = new Date(NOW)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}
const stamp = (offset) => {
  const d = new Date(NOW)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 19).replace('T', ' ')
}
// An ISO instant some hours from now, which is how the Worker writes every
// event and every run an agent posts. `stamp` above is the older zoneless
// spelling two production rows carry, kept because it is a state worth seeing.
const iso = (hours) => new Date(NOW.getTime() + hours * 3_600_000).toISOString()

// ---------------------------------------------------------------------------
// SQL helpers.

const q = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`)
const n = (v) => (v === null || v === undefined ? 'NULL' : String(v))

function insert(table, rows) {
  if (!rows.length) return []
  const cols = Object.keys(rows[0])
  return rows.map(
    (r) =>
      `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols
        .map((c) => (typeof r[c] === 'number' ? n(r[c]) : q(r[c])))
        .join(', ')});`,
  )
}

const OWNER = 'tnt_0001'
const OTHER = 'tnt_0002'

// ---------------------------------------------------------------------------
// The fixture. Each row is here because it produces a state some screen is
// built to show; the comment says which.

const tenants = [
  { id: OWNER, display_name: 'Jane Smith', created_at: stamp(-400) },
  // A second tenant so the oversight screen and usage rollup have more than one
  // row, and so a scoping mistake shows up as somebody else's data appearing.
  { id: OTHER, display_name: 'Test Artist', created_at: stamp(-30) },
]

const users = [
  { id: 'usr_owner', role: 'owner', tenant_id: OWNER, display_name: 'Jane Smith', email: 'owner@example.test', created_at: stamp(-400) },
  { id: 'usr_other', role: 'artist', tenant_id: OTHER, display_name: 'Test Artist', email: 'artist@example.test', created_at: stamp(-30) },
]

const gigs = [
  // Prose deadline — splitDeadline returns null and the screen must show words.
  { name: 'Prairie Roots Collective — Artist Roster', type: 'venue', deadline: 'None — rolling artist roster intake', deadline_note: null, status: 'shortlisted', location: 'Brandon, MB', country: 'CA', travel_band: null, fit_notes: 'Rolling intake, so no date to miss. Pending Jane’s review of the set list before applying.' },
  // Prose deadline that names a month with no day.
  { name: 'Riverbend Songwriter Weekend', type: 'festival', deadline: 'TBC — usually opens in March', deadline_note: 'Site says "applications open in the spring"', status: 'discovered', location: 'Selkirk, MB', country: 'CA', travel_band: null, fit_notes: null },
  // Due soon: inside DUE_SOON_DAYS (14).
  { name: 'Northern Lights Folk Festival — Emerging Artist', type: 'festival', deadline: day(9), status: 'shortlisted', location: 'Thunder Bay, ON', country: 'CA', travel_band: 'regional', nights: 2, fit_notes: 'Strong fit for the trio material.' },
  // Due very soon, and unreviewed — the row that should lead the deck.
  { name: 'Assiniboine House Concert Series', type: 'house_concert', deadline: day(3), status: 'discovered', location: 'Winnipeg, MB', country: 'CA', travel_band: 'local', nights: 0, fit_notes: 'Home town — no travel, no lodging.' },
  // Deadline already past, still open in the pipeline: should read as expired.
  { name: 'Lakeshore Arts Grant — Spring Intake', type: 'grant', deadline: day(-12), status: 'shortlisted', location: 'Kenora, ON', country: 'CA', travel_band: 'drive', fit_notes: 'Missed the date. Worth noting the cycle for next year.' },
  // Opens in future, inside OPENING_DAYS (60) — the "on the clock" opening case.
  { name: 'Whiteshell Summer Series — 2027 Applications', type: 'festival', deadline: null, opens_at: day(21), status: 'discovered', location: 'Falcon Lake, MB', country: 'CA', travel_band: 'local', fit_notes: null },
  // info_requested — awaitsYourReply; reply_due outranks every deadline.
  { name: 'Red River Folk Alliance Showcase', type: 'showcase', deadline: day(40), status: 'info_requested', location: 'Winnipeg, MB', country: 'CA', travel_band: 'local', nights: 0, fit_notes: 'They asked for a stage plot and a recent live video. The organiser said his deadline for the programme is the end of the month.', submitted_at: stamp(-30) },
  // invited — awaitsYourReply, and there is deliberately no route to declined.
  { name: 'Golden Plains Festival — Mainstage Invitation', type: 'festival', deadline: null, status: 'invited', location: 'Regina, SK', country: 'CA', travel_band: 'drive', nights: 2, fit_notes: 'They want an answer on the fee before announcing.', submitted_at: stamp(-70), performance_start: day(120), performance_end: day(121) },
  // submitted, silent past NO_REPLY_DAYS (45) — exact, because submitted_at is set.
  { name: 'Cedar Valley Music Festival', type: 'festival', deadline: day(-60), status: 'submitted', location: 'Duncan, BC', country: 'CA', travel_band: 'flight', nights: 3, submitted_at: stamp(-52), fit_notes: 'Applied through their Wufoo form. No acknowledgement.' },
  // submitted, silent past NO_REPLY_STALE_DAYS (90).
  { name: 'Harbourfront Roots Weekend', type: 'festival', deadline: day(-120), status: 'submitted', location: 'Halifax, NS', country: 'CA', travel_band: 'flight', nights: 3, submitted_at: stamp(-97), fit_notes: null },
  // submitted with NO submitted_at — the pre-0010 row. Falls back to updated_at
  // with exact:false, so every surface must say "about".
  { name: 'Bluestem Barn Sessions', type: 'venue', deadline: null, status: 'submitted', location: 'Morden, MB', country: 'CA', travel_band: 'drive', submitted_at: null, updated_at_offset: -61, fit_notes: 'Sent before the app tracked send dates.' },
  // Visa risk: paid US performance, deadline near, show inside the 90-day lead.
  { name: 'Great Lakes Americana Fest (US)', type: 'festival', deadline: day(20), status: 'shortlisted', location: 'Duluth, MN', country: 'US', travel_band: 'flight', nights: 3, paid: 1, performance_kind: 'paid', performance_start: day(85), performance_end: day(86), fee: 'USD 1,200 guarantee', fee_amount: 1200, fee_currency: 'USD', fit_notes: 'Paid US date — P-2 lead time starts at the deadline, not the show.' },
  // International, nights unset — cost inferred as a range and marked guessed.
  { name: 'Celtic Connections — Showcase Application', type: 'showcase', deadline: day(35), status: 'shortlisted', location: 'Glasgow, Scotland', country: 'GB', travel_band: null, nights: null, paid: 1, fee: 'Travel bursary available (amount unclear)', fit_notes: 'Fee unclear from the page — worth confirming before committing.' },
  // booked, with a real calendar span.
  { name: 'Winterlude Folk Night', type: 'venue', deadline: null, status: 'booked', location: 'Winnipeg, MB', country: 'CA', travel_band: 'local', nights: 0, performance_start: day(45), performance_end: day(45), fee_amount: 400, fee_currency: 'CAD', fit_notes: 'Confirmed. Load in at 5.' },
  // Snoozed — should be out of the queue until it comes back.
  { name: 'Coastal Songwriters Retreat', type: 'residency', deadline: day(75), status: 'shortlisted', location: 'Tofino, BC', country: 'CA', travel_band: 'flight', nights: 5, snoozed_until: day(14), snoozed_at: stamp(-2), fit_notes: null },
  // Legacy status — normaliseGigStatus must map 'approved' to shortlisted.
  { name: 'Heartland Barn Dance', type: 'venue', deadline: day(28), status: 'approved', legacy_status: 'approved', location: 'Steinbach, MB', country: 'CA', travel_band: 'drive', fit_notes: null },
  // prep_status blocked — a login wall is a fact, not an error to retry.
  { name: 'Sundance Arts Council Grant', type: 'grant', deadline: day(18), status: 'preparing', location: 'Winnipeg, MB', country: 'CA', travel_band: 'local', application_url: 'https://example.test/submittable', prep_status: 'blocked', prep_checked_at: stamp(-4), prep_note: 'Submittable — needs an account, fill this one in by hand.' },
  // prep_status failed with an HTTP status — worth another go.
  { name: 'Foothills Folk Gathering', type: 'festival', deadline: day(50), status: 'preparing', location: 'Canmore, AB', country: 'CA', travel_band: 'flight', nights: 2, application_url: 'https://example.test/403', prep_status: 'failed', prep_checked_at: stamp(-1), prep_note: 'Returned 403.' },
  // Stored columns present — withStoredColumns must prefer these over the note.
  { name: 'Silver Creek Roots Revival', type: 'festival', deadline: day(60), status: 'shortlisted', location: 'Nelson, BC', country: 'CA', travel_band: 'flight', nights: 2, submission_method: 'Online form', submission_state: 'ready', blocked_on: '[]', fee: 'CAD 300 + travel', fee_amount: 300, fee_currency: 'CAD', fit_notes: 'Submission method: online form. Fee: CAD 300 plus travel.' },
  // blocked_on holding real items — the flag should name them.
  { name: 'Aurora Borealis Music Camp', type: 'residency', deadline: day(31), status: 'preparing', location: 'Yellowknife, NT', country: 'CA', travel_band: 'flight', nights: 4, submission_state: 'blocked', blocked_on: '["press photo","stage plot"]', fit_notes: 'Waiting on a current press photo and a stage plot.' },
  // passed and archived, so the filters have something to exclude.
  { name: 'Metropolis EDM Weekender', type: 'festival', deadline: day(44), status: 'passed', location: 'Toronto, ON', country: 'CA', travel_band: 'flight', fit_notes: 'Wrong genre entirely.' },
  { name: 'Old Mill Coffeehouse (closed 2025)', type: 'venue', deadline: null, status: 'archived', location: 'Winnipeg, MB', country: 'CA', travel_band: 'local', fit_notes: null },
]

const gigRows = gigs.map((g, i) => ({
  name: g.name,
  type: g.type,
  deadline: g.deadline ?? null,
  deadline_note: g.deadline_note ?? null,
  opens_at: g.opens_at ?? null,
  fee: g.fee ?? null,
  paid: g.paid ?? 0,
  fit_notes: g.fit_notes ?? null,
  fit_rationale: g.fit_rationale ?? null,
  url: `https://example.test/gig/${i + 1}`,
  application_url: g.application_url ?? null,
  status: g.status,
  legacy_status: g.legacy_status ?? null,
  discovered_at: stamp(-90 + i),
  updated_at: stamp(g.updated_at_offset ?? -(i % 20)),
  submitted_at: g.submitted_at ?? null,
  snoozed_until: g.snoozed_until ?? null,
  snoozed_at: g.snoozed_at ?? null,
  performance_start: g.performance_start ?? null,
  performance_end: g.performance_end ?? null,
  performance_kind: g.performance_kind ?? null,
  prep_status: g.prep_status ?? null,
  prep_checked_at: g.prep_checked_at ?? null,
  prep_note: g.prep_note ?? null,
  location: g.location ?? null,
  country: g.country ?? null,
  travel_band: g.travel_band ?? null,
  nights: g.nights ?? null,
  fee_amount: g.fee_amount ?? null,
  fee_currency: g.fee_currency ?? 'USD',
  submission_method: g.submission_method ?? null,
  submission_state: g.submission_state ?? null,
  blocked_on: g.blocked_on ?? null,
  tenant_id: OWNER,
}))

// One gig on the other tenant. If it ever appears on the owner's screens, the
// scoping is broken and the fixture is how you find out.
gigRows.push({
  ...gigRows[0],
  name: 'OTHER TENANT — should never appear on the owner’s screens',
  status: 'shortlisted',
  deadline: day(5),
  fit_notes: 'If you can see this row as the owner, tenant scoping is broken.',
  tenant_id: OTHER,
})

const SHORT_PITCH =
  'I write plainspoken folk songs about prairie towns and the people who stay in them. ' +
  'The new record was cut live off the floor in a church hall outside Winnipeg, and it keeps ' +
  'the room sound — creaking pews, a little reverb, no click. I think the title track would sit ' +
  'well under a quiet scene: it is slow, mostly acoustic guitar and one voice, and it does not ' +
  'crowd dialogue. Happy to send stems or an instrumental pass if that helps.'

const LONG_PITCH = `${SHORT_PITCH} ` +
  'For background, the album came out of two winters of writing after a long stretch of touring ' +
  'house concerts across Manitoba and Saskatchewan, which is where most of these songs were first ' +
  'played. Several of them were road-tested in living rooms before they were ever recorded, and I ' +
  'think that shows in the arrangements — they are built to work without a band behind them. The ' +
  'record has had support from community radio across the prairies and a feature on a national ' +
  'folk programme. I have cleared all the publishing myself and own both masters and composition, ' +
  'so licensing is a single conversation rather than a committee. If the timing is wrong for this ' +
  'project I am glad to stay in touch for future ones, and I can send a short instrumental reel.'

const syncTargets = [
  { name: 'Northline Pictures — Music Supervision', contact_email: 'music@example.test', contact_role: 'Music Supervisor', agency_type: 'film', status: 'draft_ready', pitch_draft: SHORT_PITCH, notes: 'Indie features, mostly quiet character work.' },
  // Long enough that mailto must be withheld and named while Gmail stays.
  { name: 'Greenroom Sync Agency', contact_email: 'hello@example.test', contact_role: 'A&R', agency_type: 'agency', status: 'draft_ready', pitch_draft: LONG_PITCH, notes: 'Pitch runs long — mailto should be hidden here, Gmail and Copy offered.' },
  // No address — the "skipped: no address" branch of the drafting preview.
  { name: 'Prairie Public Broadcasting', contact_email: null, contact_role: 'Producer', agency_type: 'broadcast', status: 'draft_ready', pitch_draft: SHORT_PITCH, notes: 'No contact address on file yet.' },
  // No pitch — the "skipped: no pitch" branch.
  { name: 'Harbour Lights Media', contact_email: 'sync@example.test', contact_role: 'Music Supervisor', agency_type: 'film', status: 'researching', pitch_draft: null, notes: 'Still reading their catalogue.' },
  // Already pitched — the "skipped: already pitched" branch.
  { name: 'Foxglove Trailers', contact_email: 'team@example.test', contact_role: 'Creative Director', agency_type: 'trailer', status: 'pitched', pitch_draft: SHORT_PITCH, pitch_sent: stamp(-20), notes: 'Pitched last month, no reply yet.' },
  { name: 'Standing Stone Games', contact_email: 'audio@example.test', contact_role: 'Audio Lead', agency_type: 'games', status: 'draft_ready', pitch_draft: SHORT_PITCH, notes: null, snoozed_until: day(10), snoozed_at: stamp(-1) },
  // The one this was built for: a target filed as ready to pitch, with a note
  // calling its route "confirmed and simple", whose own About page says no.
  { name: 'Friendly Faces Music Partners', contact_email: 'beth@friendlyfaces.example', contact_role: 'Founder', agency_type: 'library', status: 'draft_ready', pitch_draft: SHORT_PITCH, notes: 'LA one-stop library placing indie artists in TV and film. Submission route is confirmed and simple: email directly, no portal.' },
  // A site that could not be opened: retried in days, never recorded as "read it".
  { name: 'Lakeside Library', contact_email: 'sync@lakeside.example', contact_role: 'Sync Manager', agency_type: 'library', status: 'draft_ready', pitch_draft: SHORT_PITCH, notes: 'Small Vancouver library.' },
]

// What each target's own site says about pitches from people it does not know,
// by name. Every state the screens draw: refused, refused and overridden,
// invited, read-and-silent, could-not-open, and never checked.
const terms = {
  'Friendly Faces Music Partners': {
    website: 'friendlyfaces.example',
    submission_policy: 'closed',
    policy_evidence: 'NO unsolicited material please.',
    policy_url: 'https://friendlyfaces.example/about.html',
    policy_checked_at: stamp(-1),
  },
  'Standing Stone Games': {
    submission_policy: 'closed',
    policy_evidence: 'Submissions are by referral only.',
    policy_url: 'https://standingstone.example/contact',
    policy_checked_at: stamp(-9),
    policy_overridden_at: stamp(-2),
  },
  'Greenroom Sync Agency': {
    website: 'greenroom.example',
    submission_policy: 'open',
    policy_evidence: 'We welcome unsolicited submissions from independent artists.',
    policy_url: 'https://greenroom.example/submit',
    policy_checked_at: stamp(-4),
  },
  'Northline Pictures — Music Supervision': {
    policy_evidence: 'Read 6 pages on northline.example. None says whether they take pitches from people they do not know.',
    policy_checked_at: stamp(-3),
  },
  'Foxglove Trailers': {
    policy_evidence: 'Read 3 pages on foxglove.example. None says whether they take pitches from people they do not know.',
    policy_checked_at: stamp(-25),
  },
  'Lakeside Library': {
    policy_evidence: 'Could not open lakeside.example. It will be tried again in a few days.',
    policy_checked_at: stamp(-1),
  },
  // Prairie Public Broadcasting and Harbour Lights Media: never checked.
}

const syncRows = syncTargets.map((s, i) => ({
  name: s.name,
  contact_email: s.contact_email ?? null,
  contact_role: s.contact_role ?? null,
  agency_type: s.agency_type ?? null,
  notes: s.notes ?? null,
  pitch_draft: s.pitch_draft ?? null,
  pitch_sent: s.pitch_sent ?? null,
  status: s.status,
  discovered_at: stamp(-60 + i * 3),
  updated_at: stamp(-(i % 14)),
  snoozed_until: s.snoozed_until ?? null,
  snoozed_at: s.snoozed_at ?? null,
  website: terms[s.name]?.website ?? null,
  submission_policy: terms[s.name]?.submission_policy ?? null,
  policy_evidence: terms[s.name]?.policy_evidence ?? null,
  policy_url: terms[s.name]?.policy_url ?? null,
  policy_checked_at: terms[s.name]?.policy_checked_at ?? null,
  policy_overridden_at: terms[s.name]?.policy_overridden_at ?? null,
  tenant_id: OWNER,
}))

const monthKey = (offset) => {
  const d = new Date(NOW)
  d.setUTCMonth(d.getUTCMonth() + offset)
  return d.toISOString().slice(0, 7)
}

// Every row names every column: `insert()` takes its columns from the first row.
// The states the Promo screen is built for: waiting, posted, one the artist
// changed (so the original is there to show and restore), and one they turned
// down with a reason and a note.
const NO_FEEDBACK = { original_content: null, edited_at: null, reject_reasons: null, reject_note: null }
const promoRows = [
  { month: monthKey(0), title: 'New single announcement', content: 'Draft copy for the single announcement. Jane will want to add the credits before this goes out.', status: 'draft', channel: 'instagram', ...NO_FEEDBACK, created_at: stamp(-6), tenant_id: OWNER },
  { month: monthKey(-1), title: 'House concert season wrap', content: 'Thanks to everyone who hosted a show this winter.', status: 'published', channel: null, ...NO_FEEDBACK, created_at: stamp(-38), tenant_id: OWNER },
  { month: monthKey(1), title: 'Festival season preview', content: 'Placeholder — needs the confirmed dates first.', status: 'draft', channel: 'website', ...NO_FEEDBACK, created_at: stamp(-1), tenant_id: OWNER },
  { month: monthKey(0), title: 'Winter show roundup', content: 'Three nights this month, and we would love to see you at any of them. The first is a small room, so come early.', status: 'published', channel: 'instagram', original_content: 'Three shows. Small room. Come early.', edited_at: stamp(-9), reject_reasons: null, reject_note: null, created_at: stamp(-10), tenant_id: OWNER },
  { month: monthKey(0), title: 'Winter show roundup', content: 'Shows. Dates below. Be there.', status: 'rejected', channel: 'facebook', original_content: null, edited_at: null, reject_reasons: 'off_voice,choppy', reject_note: 'Reads like a list. I would say more than this.', created_at: stamp(-8), tenant_id: OWNER },
]

const assets = [
  // Healthy, reviewed recently.
  { kind: 'bio', label: 'Short bio (100 words)', value: 'Jane Smith is a folk songwriter from Winnipeg.', question_kind: 'bio', variant: '100 words', char_count: 49, review_by: day(200), source: 'manual' },
  { kind: 'bio', label: 'Long bio (300 words)', value: 'A longer biography used for programmes and press kits.', question_kind: 'bio', variant: '300 words', char_count: 54, review_by: day(150), source: 'manual' },
  // Overdue — review_by in the past.
  { kind: 'fact', label: 'Monthly listeners', value: '4,200', question_kind: 'stat', review_by: day(-30), source: 'manual' },
  { kind: 'fact', label: 'Mailing list size', value: '1,100', question_kind: 'stat', review_by: day(-75), source: 'manual' },
  // Inside REVIEW_WARNING_DAYS (45) — due soon rather than overdue.
  { kind: 'fact', label: 'Instagram followers', value: '2,800', question_kind: 'stat', review_by: day(20), source: 'manual' },
  // Broken: a press photo with no credit is unusable the day it is added.
  { kind: 'photo', label: 'Press photo — barn, winter', value: 'https://example.test/photo-1.jpg', question_kind: 'photo', credit: null, usage_rights: 'Web and print', review_by: day(400), source: 'manual' },
  { kind: 'photo', label: 'Press photo — live, 2026', value: 'https://example.test/photo-2.jpg', question_kind: 'photo', credit: 'Photo by A. Photographer', usage_rights: 'Web only', review_by: day(-10), source: 'manual' },
  // Unreviewed: sourced from a document, so review_by is null by design.
  ...['Spotify artist page', 'Bandcamp', 'YouTube channel', 'Website'].map((label, i) => ({
    kind: 'link', label, value: `https://example.test/${label.toLowerCase().replace(/[^a-z]+/g, '-')}`,
    question_kind: 'link', review_by: null, source: 'reference_docs', sort_order: i,
  })),
  ...['Stage plot', 'Technical rider', 'Set list — 45 minutes'].map((label, i) => ({
    kind: 'document', label, value: `https://example.test/doc-${i + 1}.pdf`,
    question_kind: 'document', review_by: null, source: 'reference_docs', sort_order: i,
  })),
  { kind: 'audio', label: 'Live off the floor — title track', value: 'https://example.test/audio.mp3', question_kind: 'audio', review_by: null, source: 'reference_docs' },
  { kind: 'video', label: 'Live session video', value: 'https://example.test/video', question_kind: 'video', review_by: null, source: 'reference_docs' },
  // The shapes the document sourcing really writes: multi-line facts filed under
  // the vocabulary's own keys, which is what the Answers panel is built to cut.
  { kind: 'fact', label: 'Artist Name', value: 'Jane Smith\nFolk songwriter, Winnipeg, MB\n45-minute solo set', question_kind: 'artist_name', review_by: day(300), source: 'reference_docs' },
  { kind: 'fact', label: 'Genre', value: 'Folk and Americana singer-songwriter, rooted in prairie storytelling.\n\nFor fans of: Gillian Welch, Ron Sexsmith\n\nInfluences: Gordon Lightfoot, Neil Young', question_kind: 'genre', review_by: day(300), source: 'reference_docs' },
  { kind: 'fact', label: 'Hometown', value: 'Winnipeg, Manitoba, Canada', question_kind: 'hometown', review_by: day(300), source: 'manual' },
  { kind: 'fact', label: 'Line-up', value: 'Solo: voice and guitar. Sometimes joined by a cellist.', question_kind: 'lineup', review_by: day(300), source: 'manual' },
  { kind: 'fact', label: 'Contact email', value: 'booking@example.test', question_kind: 'email', review_by: null, source: 'reference_docs' },
  { kind: 'bio', label: 'One-line description', value: 'A plainspoken Winnipeg songwriter with a dry sense of humour and an unhurried voice.', question_kind: 'one_liner', review_by: day(200), source: 'manual' },
  { kind: 'bio', label: 'Medium bio (150 words)', value: 'Jane Smith is a folk songwriter from Winnipeg, Manitoba. Jane writes slowly and plays quietly, and the songs are about the prairie, the people on it and the weather that decides most of their plans. His last record was made in a barn over one cold February, with the doors open for the sound of the room. Jane has played house concerts, folk festivals and a good many church basements, and he prefers the quiet ones.', question_kind: 'bio', variant: '150 words', review_by: day(180), source: 'manual' },
  { kind: 'fact', label: 'Press quote', value: '"A quiet knockout of a record." — Prairie Folk Weekly', question_kind: 'press_quote', review_by: day(300), source: 'manual' },
  { kind: 'fact', label: 'Technical requirements', value: 'Two DI lines, one vocal mic, a small monitor.', question_kind: 'tech_requirements', review_by: null, source: 'reference_docs' },
]

/**
 * What this artist's applications have asked, so the Answers panel has a count
 * to order by and a gap to name: the bio four times, Spotify three, a set length
 * and a fee that nothing on file answers, and one question that names the event
 * and so can never be on file in advance.
 */
const askedFields = []
const askedField = (gig, key, label, questionKind) => ({
  tenant_id: OWNER,
  gig_id: gig,
  field_key: key,
  label,
  field_type: 'text',
  options: null,
  required: 1,
  max_length: null,
  help_text: null,
  position: askedFields.length,
  question_kind: questionKind,
  answer: null,
  answer_asset_id: null,
  answer_state: 'empty',
  created_at: stamp(-10),
  updated_at: stamp(-10),
})
for (const gig of [1, 2, 3, 4]) askedFields.push(askedField(gig, 'bio', 'Artist bio', 'bio'))
for (const gig of [1, 2, 3]) askedFields.push(askedField(gig, 'spotify', 'Spotify link', 'spotify'))
for (const gig of [1, 2]) askedFields.push(askedField(gig, 'set', 'Set length', 'set_length'))
askedFields.push(askedField(2, 'fee', 'Fee', 'fee'))
askedFields.push(askedField(3, 'why', 'Why this festival', 'why_this_event'))
askedFields.push(askedField(1, 'photo', 'Press photo', null))

const assetRows = assets.map((a, i) => ({
  kind: a.kind,
  label: a.label,
  value: a.value ?? null,
  question_kind: a.question_kind ?? null,
  variant: a.variant ?? null,
  char_count: a.char_count ?? null,
  credit: a.credit ?? null,
  usage_rights: a.usage_rights ?? null,
  review_by: a.review_by ?? null,
  source: a.source ?? null,
  notes: a.notes ?? null,
  sort_order: a.sort_order ?? i,
  archived: 0,
  created_at: stamp(-120 + i),
  updated_at: stamp(-(i % 30)),
  tenant_id: OWNER,
}))

const referenceDocs = [
  {
    id: 'doc_bio',
    title: 'Artist one-sheet',
    content: [
      '## Short bio (100 words)',
      '',
      'Jane Smith is a folk songwriter from Winnipeg, Manitoba.',
      '',
      '## Where can people hear you?',
      '',
      'Spotify: https://example.test/spotify',
      'Bandcamp: https://example.test/bandcamp',
      '',
      '## Voice in One Sentence',
      '',
      'Plainspoken, unhurried, and a little dry.',
    ].join('\n'),
    updated_at: stamp(-45),
    tenant_id: OWNER,
  },
  {
    id: 'doc_style',
    title: 'Writing style guide',
    content: '## How should we describe the live show?\n\nTwo voices, one guitar, no setlist.',
    updated_at: stamp(-200),
    tenant_id: OWNER,
  },
]

// Three schedules, chosen so the cadence check has one of each answer.
const taskRuns = []
// Healthy weekly: last run 3 days ago against a 7-day median.
for (const [i, off] of [-3, -10, -17, -24, -31].entries()) {
  taskRuns.push({ task_id: 'gig-festival-scan', run_at: stamp(off), status: 'ok', summary: `Swept the usual listings. Filed ${i === 0 ? 2 : 1} new opportunities.`, items_added: i === 0 ? 2 : 1, tenant_id: OWNER })
}
// Stopped: weekly cadence, last run 40 days ago — past max(7 * 2.5, 3), so critical.
for (const off of [-40, -47, -54, -61]) {
  taskRuns.push({ task_id: 'sync-pitch-research', run_at: stamp(off), status: 'ok', summary: 'Researched three supervisors.', items_added: 1, tenant_id: OWNER })
}
// Monthly, 35 days quiet: under the 45-day ceiling, so deliberately NOT flagged.
for (const off of [-35, -65, -95]) {
  taskRuns.push({ task_id: 'monthly-promo-checkin', run_at: stamp(off), status: 'ok', summary: 'Drafted the monthly promo note.', items_added: 1, tenant_id: OWNER })
}
// A failure: runTier rates this 'attention', not 'critical', because the next
// tick retries it.
taskRuns.push({ task_id: 'gig-festival-scan', run_at: stamp(-1), status: 'failed', summary: 'Timed out fetching a listing page after 30s.', items_added: 0, tenant_id: OWNER })

// What the History page is for: a run whose report is a list with caveats, and
// one that came back incomplete with one long paragraph about why. Both are the
// shapes an agent really writes, and both are the wall of text that page exists
// to take apart. ISO timestamps, as an agent posts them.
const reportRunAt = iso(-3)
const reportSummary = [
  'Checked the usual listings and the provincial association feeds for new calls open to a Manitoba songwriter.',
  'Filed three new opportunities:',
  '1. Canada Council for the Arts (#41) \u2014 Arts Across Canada and Abroad: rolling intake with no fixed deadline, funds travel to showcases.',
  '2. Folk Alliance International (#42) \u2014 official showcase applications open Nov 1, fee waived for members.',
  '3. Nuit Blanche Winnipeg (#43) \u2014 artist call closes Oct 31, paid, local.',
  'Did not file the Brandon fair, which closed in September.',
  'The Manitoba Music news feed was unreachable, so its calls are not covered this week.',
].join('\n')
taskRuns.push({ task_id: 'gig-festival-scan', run_at: reportRunAt, status: 'ok', summary: reportSummary, items_added: 3, tenant_id: OWNER })

const incompleteRunAt = iso(-27)
const incompleteSummary =
  "Manitoba Music's whole site (manitobamusic.com) returned HTTP 403 to every fetch this run, including the deadlines page, the news feed, the live-music calendar and the homepage. I retried several of these more than once over the course of the run and it never cleared, so I could not do the three steps this prompt weights most heavily for a Manitoba-based artist. With the primary source down, I fell back to general web research: national and regional folk festivals, songwriter competitions, and arts council grant programs, cross-checked against the 58 rows already on file. The Manitoba and Western Canada folk festival circuit is thoroughly covered already. Filed two new grants and nothing else."
taskRuns.push({ task_id: 'gig-festival-scan', run_at: incompleteRunAt, status: 'incomplete', summary: incompleteSummary, items_added: 2, tenant_id: OWNER })

/**
 * The bell's side of the same history: one of each kind, read and unread, one
 * the artist dismissed, and the echoes the run route writes beside every run.
 * Every column is named on every row, because the insert helper takes its
 * column list from the first.
 */
const event = (o) => ({
  tenant_id: OWNER,
  kind: 'digest',
  tier: 'info',
  title: '',
  body: null,
  href: null,
  action_label: null,
  dedupe_key: null,
  created_at: iso(-1),
  read_at: null,
  dismissed_at: null,
  ...o,
})
const events = [
  // The echoes of the two runs above. Unread, so the History page shows its dots.
  event({ kind: 'automation', title: 'Gig research added 3 items', body: reportSummary, href: '#runs/automation', action_label: 'See report', dedupe_key: `automation:gig-festival-scan:${reportRunAt}`, created_at: reportRunAt }),
  event({ kind: 'automation', tier: 'attention', title: 'Gig research finished incomplete', body: incompleteSummary, href: '#runs/automation', action_label: 'See report', dedupe_key: `automation:gig-festival-scan:${incompleteRunAt}`, created_at: incompleteRunAt }),
  event({ kind: 'reconcile', tier: 'attention', title: '3 replies found in your mail', body: 'Local Fest: Declined \u00B7 Winter Fest: Info requested \u00B7 Unmatched: Acknowledged', href: '#review/mail', action_label: 'Read them', dedupe_key: `replies:${iso(-5).slice(0, 13)}`, created_at: iso(-5) }),
  event({ kind: 'reconcile', title: 'One reply found in your mail', body: 'Acknowledgements only: nothing needs a decision.', href: '#review/mail', action_label: 'Read them', dedupe_key: `replies:${iso(-20).slice(0, 13)}`, created_at: iso(-20), read_at: iso(-19) }),
  event({ kind: 'automation', title: 'Application form read for Nuit Blanche Winnipeg', body: 'Eleven questions are staged from your library. Nothing is filled in until you read them.', href: '#gigs/3', action_label: 'Open', dedupe_key: 'form-read:3', created_at: iso(-12) }),
  event({ kind: 'feedback', tier: 'attention', title: 'Something is broken, from Sam', body: 'The deadline on the Overview card says Oct 21 but the listing says Oct 31. I think the year rolled over.', href: '#settings/admin', action_label: 'Read it in admin mode', created_at: iso(-8) }),
  event({ kind: 'digest', title: 'Weekly digest sent, 4 to act on', body: 'Sun Dogs Music Scout: your week, 4 to act on', href: '#review/needs', action_label: 'Open queue', dedupe_key: `digest:sent:${day(-1)}`, created_at: iso(-30), read_at: iso(-29) }),
  event({ kind: 'signup', title: 'Invitation request from Jo Fiddle', body: 'I play fiddle in Brandon and would like to try it.', href: '#settings/admin', action_label: 'Read it in admin mode', created_at: iso(-50), read_at: iso(-49) }),
  // Dismissed in the bell eight days ago: gone there, still here.
  event({ kind: 'digest', title: 'Weekly digest sent, 6 to act on', body: 'Sun Dogs Music Scout: your week, 6 to act on', href: '#review/needs', action_label: 'Open queue', dedupe_key: `digest:sent:${day(-8)}`, created_at: iso(-24 * 8), read_at: iso(-24 * 8 + 1), dismissed_at: iso(-24 * 8 + 1) }),
  event({ kind: 'reconcile', title: 'Notes backfill found nothing to fill', body: 'Scanned 58 rows; every column the notes could fill already had a value.', href: '#settings/profile', action_label: 'See settings', dedupe_key: 'once:notesBackfill', created_at: iso(-24 * 22), read_at: iso(-24 * 22 + 1) }),
]

/**
 * Replies, which is the screen this fixture most needs to be able to show.
 *
 * The Review queue's fault was that a match resting on one common word looked
 * exactly like a match resting on a confirmed thread, so these are seeded as
 * the three readings a person has to tell apart: a weak one that should be
 * dismissible at a glance, a strong one, and two that match equally well.
 * `match_signals` is the shape the route stores — the candidates, with the
 * evidence that produced them.
 */
const signals = (rows) => JSON.stringify(rows)

const replies = [
  {
    gmail_message_id: 'msg-weak-1',
    gmail_thread_id: 'thr-weak-1',
    gig_id: gigRows.findIndex((g) => g.name.includes('Assiniboine')) + 1,
    from_address: 'noreply@localpizza.example',
    from_name: 'Pizza Place',
    subject: 'Your order is confirmed',
    snippet: 'Thanks for ordering from our Winnipeg location. Your order is on its way and should arrive in 30 minutes.',
    received_at: stamp(-2),
    in_spam: 0,
    classification: 'unclear',
    class_confidence: 'low',
    evidence: null,
    proposed_status: null,
    match_score: 26,
    match_signals: signals([
      { gigId: 4, gigName: 'Assiniboine House Concert Series', score: 26, confidence: 'low', bound: false,
        signals: [{ id: 'name', points: 26, detail: '"Winnipeg" in the body.' }] },
    ]),
    match_ambiguous: 0,
    resolution: null,
    created_at: stamp(-2),
    tenant_id: OWNER,
  },
  {
    gmail_message_id: 'msg-strong-1',
    gmail_thread_id: 'thr-strong-1',
    gig_id: 3,
    from_address: 'programming@northernlights.example',
    from_name: 'Northern Lights Folk Festival',
    subject: 'Re: Northern Lights Folk Festival — Emerging Artist',
    snippet: 'Thanks for your application. We would love to have you on the Saturday afternoon stage — can you send a stage plot?',
    received_at: stamp(-1),
    in_spam: 0,
    classification: 'invitation',
    class_confidence: 'high',
    evidence: 'We would love to have you on the Saturday afternoon stage',
    proposed_status: 'invited',
    match_score: 80,
    match_signals: signals([
      { gigId: 3, gigName: 'Northern Lights Folk Festival — Emerging Artist', score: 80, confidence: 'high', bound: false,
        signals: [
          { id: 'name', points: 50, detail: '"Northern Lights Folk Festival — Emerging Artist" appears in the subject.' },
          { id: 'domain', points: 30, detail: 'Sent from northernlights.example, the same domain as the listing.' },
        ] },
    ]),
    match_ambiguous: 0,
    resolution: null,
    created_at: stamp(-1),
    tenant_id: OWNER,
  },
  {
    gmail_message_id: 'msg-ambiguous-1',
    gmail_thread_id: 'thr-ambiguous-1',
    gig_id: null,
    from_address: 'submissions@wufoo.example',
    from_name: 'Form Receipt',
    subject: 'Your submission has been received',
    snippet: 'This confirms we received your performer submission. Someone will be in touch after the programming committee meets.',
    received_at: stamp(-4),
    in_spam: 0,
    classification: 'acknowledgement',
    class_confidence: 'medium',
    evidence: 'This confirms we received your performer submission',
    proposed_status: null,
    match_score: 34,
    match_signals: signals([
      { gigId: 12, gigName: 'West End Cultural Centre — Performer Applications', score: 34, confidence: 'low', bound: false,
        signals: [{ id: 'name', points: 34, detail: '"performer" in the subject.' }] },
      { gigId: 6, gigName: 'Winnipeg Folk Festival 2027 — Performer Submissions', score: 34, confidence: 'low', bound: false,
        signals: [{ id: 'name', points: 34, detail: '"performer" in the subject.' }] },
    ]),
    match_ambiguous: 1,
    resolution: null,
    created_at: stamp(-4),
    tenant_id: OWNER,
  },
]

// ---------------------------------------------------------------------------
// The shared catalog, in the shapes the first-run lanes tell apart
// (shared/startLanes.ts). An account that has said nothing is shown what is
// open to nearly anyone, so the fixture holds each way an entry is in or out:
// a national grant with a date and one that rolls, a provincial grant that
// must not be called national, festivals and showcases in the owner's province
// and in another one, and four sync companies that differ only in what their
// own sites said. The catalog belongs to nobody, so there is no tenant here.
// First sighting is three weeks back, past the holding period.

const catalogRow = (o) => ({
  catalog_key: o.key,
  category: o.category,
  name: o.name,
  organizer: o.organizer ?? null,
  kind: o.kind ?? null,
  url: o.url ?? null,
  deadline: o.deadline ?? null,
  deadline_note: o.deadline_note ?? null,
  location: o.location ?? null,
  country: o.country ?? null,
  region: o.region ?? null,
  public: 1,
  first_seen_at: iso(-24 * 21),
  last_seen_at: iso(-24 * 2),
  found_by: 'agent',
  site: o.site ?? null,
  submission_policy: o.policy ?? null,
  policy_evidence: o.policy_evidence ?? null,
  policy_url: o.policy ? `${o.site}/submit` : null,
  policy_checked_at: o.policy ? iso(-24 * 3) : null,
  exclusivity: o.exclusivity ?? null,
  exclusivity_evidence: o.exclusivity_evidence ?? null,
  exclusivity_url: o.exclusivity ? `${o.site}/artists` : null,
  terms_read_at: o.read ? iso(-24 * 3) : null,
})

const sync = (name, o) =>
  catalogRow({
    key: `seed:sync:${name.toLowerCase().replace(/[^a-z]+/g, '-')}`,
    category: 'sync',
    name,
    kind: 'Library',
    site: `https://${name.toLowerCase().replace(/[^a-z]+/g, '')}.example.test`,
    ...o,
  })

const catalogRows = [
  catalogRow({ key: 'seed:grant:touring', category: 'funding', name: 'National Touring Fund', kind: 'Grant', organizer: 'Arts Federation of Canada', url: 'https://touring.example.test/fund', deadline: day(24), location: 'National', country: 'CA' }),
  catalogRow({ key: 'seed:grant:showcase-travel', category: 'funding', name: 'Showcase Travel Fund', kind: 'Grant', url: 'https://travel.example.test/fund', deadline_note: 'Rolling intake, apply any time before you travel', location: 'National', country: 'CA' }),
  // Not national: a province in the place, so it belongs to that province's artists.
  catalogRow({ key: 'seed:grant:prairie', category: 'funding', name: 'Prairie Arts Grant', kind: 'Grant', url: 'https://prairie.example.test/grant', deadline: day(31), location: 'Winnipeg, MB', country: 'CA', region: 'MB' }),
  // Not national: nothing says where it is.
  catalogRow({ key: 'seed:grant:placeless', category: 'funding', name: 'Emerging Voices Award', kind: 'Award', url: 'https://voices.example.test/award', deadline: day(45) }),
  catalogRow({ key: 'seed:festival:red-river', category: 'festival', name: 'Red River Roots Weekend', kind: 'Festival', url: 'https://redriverroots.example.test/apply', deadline: day(40), location: 'Selkirk, MB', country: 'CA', region: 'MB' }),
  catalogRow({ key: 'seed:showcase:prairie-night', category: 'showcase', name: 'Prairie Showcase Night', kind: 'Showcase', url: 'https://prairienight.example.test/apply', deadline: day(18), location: 'Winnipeg, MB', country: 'CA', region: 'MB' }),
  catalogRow({ key: 'seed:showcase:lakeshore', category: 'showcase', name: 'Lakeshore Showcase', kind: 'Showcase', url: 'https://lakeshore.example.test/apply', deadline: day(27), location: 'Kenora, ON', country: 'CA', region: 'ON' }),
  // Closed already: removed with a reason, never listed.
  catalogRow({ key: 'seed:festival:closed', category: 'festival', name: 'Birch Bay Folk Fest', kind: 'Festival', url: 'https://birchbay.example.test/apply', deadline: day(-9), location: 'Brandon, MB', country: 'CA', region: 'MB' }),

  sync('Open Door Music Library', {
    policy: 'open',
    policy_evidence: 'We welcome submissions from independent artists and listen to everything that is sent.',
    exclusivity: 'non_exclusive',
    exclusivity_evidence: 'All of our agreements with artists are non-exclusive, so you keep placing your music elsewhere.',
    read: true,
  }),
  sync('Quiet Pines Sync', { policy: 'open', policy_evidence: 'Send us your music through the submission form.', read: true }),
  sync('Fresh Ink Library', { policy: 'open', policy_evidence: 'We are always looking for new writers and composers.', read: false }),
  sync('Northern Lights Publishing', {
    policy: 'open',
    policy_evidence: 'We accept submissions year round.',
    exclusivity: 'exclusive',
    exclusivity_evidence: 'We sign artists to an exclusive representation agreement for a term of three years.',
    read: true,
  }),
  sync('Closed Door Records', { policy: 'closed', policy_evidence: 'No unsolicited material please.', read: true }),
]

// ---------------------------------------------------------------------------
// The enrolment code. Without this the fixture is a database nobody can log in
// to look at: a fresh local database has no passkey, and the emailed-code path
// needs a mailer that local development does not have. `code_hash` is a plain
// SHA-256 of the code (src/lib/auth.ts), so a known code can be seeded and
// printed. Local only, and it expires like any other.
const SETUP_CODE = '424242'
const codeRow = {
  id: randomUUID(),
  code_hash: createHash('sha256').update(SETUP_CODE).digest('hex'),
  attempts: 0,
  expires_at: new Date(NOW.getTime() + 1000 * 60 * 60 * 24 * 30).toISOString(),
  used_at: null,
  created_at: NOW.toISOString(),
  user_id: 'usr_owner',
}

// ---------------------------------------------------------------------------

const OWNED_TABLES = [
  'application_fields', 'notification_events', 'gig_replies',
  'task_runs', 'artist_assets', 'reference_docs', 'promo_drafts',
  'sync_targets', 'gig_opportunities', 'opportunities', 'auth_enrolment_codes', 'users', 'tenants',
]

const statements = [
  ...OWNED_TABLES.map((t) => `DELETE FROM ${t};`),
  ...insert('tenants', tenants),
  ...insert('users', users),
  ...insert('gig_opportunities', gigRows),
  ...insert('opportunities', catalogRows),
  ...insert('sync_targets', syncRows),
  ...insert('promo_drafts', promoRows),
  ...insert('artist_assets', assetRows),
  ...insert('reference_docs', referenceDocs),
  ...insert('task_runs', taskRuns),
  ...insert('notification_events', events),
  ...insert('application_fields', askedFields),
  ...insert('gig_replies', replies),
  ...insert('auth_enrolment_codes', [codeRow]),
  // The gig rows above are written in the fourteen-status vocabulary, which is
  // readable and is how rows looked before the rename — but production was
  // converted by migration 0031, and the seed runs after the migrations, so
  // without this the fixture would exercise a read path production no longer
  // takes. The migration's own file, so the two conversions cannot drift.
  readFileSync('migrations/0031_gig_status_to_stage.sql', 'utf8'),
]

const counts = {
  tenants: tenants.length,
  users: users.length,
  gig_opportunities: gigRows.length,
  opportunities: catalogRows.length,
  sync_targets: syncRows.length,
  promo_drafts: promoRows.length,
  artist_assets: assetRows.length,
  reference_docs: referenceDocs.length,
  task_runs: taskRuns.length,
  notification_events: events.length,
  application_fields: askedFields.length,
  gig_replies: replies.length,
}

console.log('Local fixture — shapes, not data. Dates are relative to today.\n')
for (const [table, count] of Object.entries(counts)) {
  console.log(`  ${String(count).padStart(3)}  ${table}`)
}
console.log(`\n  ${statements.length} statements, ${OWNED_TABLES.length} tables cleared first.`)

if (!APPLY) {
  console.log('\nDry run. Nothing written. Re-run with --apply.')
  process.exit(0)
}

const db = databaseName()
const file = join(mkdtempSync(join(tmpdir(), 'scout-seed-')), 'seed.sql')
writeFileSync(file, statements.join('\n'))

wrangler(['d1', 'execute', db, '--local', `--file=${file}`], {
  stdio: ['inherit', 'inherit', 'inherit'],
})

console.log(`\nSeeded ${db} (local).`)
console.log(`\nTo sign in: start the app, choose "Add a passkey", enter owner@example.test, and use setup code ${SETUP_CODE}.`)
console.log('That code is seeded straight into the local database because there is no')
console.log('mailer in local development. It enrols a passkey, exactly as the real one does.')
