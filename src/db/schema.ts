import { sqliteTable, text, integer, real, primaryKey } from 'drizzle-orm/sqlite-core'

export const gigOpportunities = sqliteTable('gig_opportunities', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  type: text('type').notNull(),
  organizer: text('organizer'),
  submissionMethod: text('submission_method'), // 'email' | 'portal' | 'form'
  audienceSize: integer('audience_size'),
  genreFitScore: integer('genre_fit_score'), // 1-5
  deadline: text('deadline'), // ISO date after migration 0003; legacy rows may still hold prose
  deadlineNote: text('deadline_note'), // the qualifier the prose carried ("rolling intake", "TBD")
  opensAt: text('opens_at'), // when a submission window opens, distinct from when it closes
  feeAmount: real('fee_amount'),
  feeCurrency: text('fee_currency').default('USD'),
  fee: text('fee'), // legacy column, kept during migration
  paid: integer('paid').default(0), // 0/1 boolean
  fitNotes: text('fit_notes'), // legacy column
  fitRationale: text('fit_rationale'),
  url: text('url'),
  status: text('status').default('discovered'),
  /** Calendar id for the "apply by" deadline reminder. See migration 0008. */
  googleEventId: text('google_event_id'),
  /** Calendar id for the "applications open" reminder. */
  opensEventId: text('opens_event_id'),
  /** Calendar id for the performance itself. Only ever set once booked. */
  showEventId: text('show_event_id'),
  /**
   * Google Tasks ids, beside the three event ids above. See migration 0026 and
   * `shared/nudgeRouting.ts` — the work goes to Tasks and the show stays on the
   * calendar, so two of these have a calendar counterpart and one does not.
   *
   * `replyTaskId` is the one that does not: a reply you owe has no date it
   * happens on, only a date it is late by, so it can never be a calendar entry.
   */
  opensTaskId: text('opens_task_id'),
  deadlineTaskId: text('deadline_task_id'),
  replyTaskId: text('reply_task_id'),
  /** When you are actually on stage. Null until something reaches `booked`. */
  performanceStart: text('performance_start'),
  performanceEnd: text('performance_end'),
  /** The pre-rename status, kept so a bad reading can be argued with. */
  legacyStatus: text('legacy_status'),
  /**
   * ISO datetime the application actually went out. Written once, on the
   * transition into the submitted phase, and never cleared — it is a fact
   * about the past. Null on every row that reached that phase before
   * migration 0010, which is why nothing may treat it as required.
   */
  submittedAt: text('submitted_at'),
  /**
   * Where the application form lives, when that is not the listing URL. The
   * research agents fill `url` with the page they found it on, which is often
   * an announcement rather than the form. See migration 0011.
   */
  applicationUrl: text('application_url'),
  /**
   * How a closed gig ended, and what an Applied gig is waiting on. See
   * migration 0030 and src/db/gigRows.ts — read through `readGig`, never raw.
   */
  outcome: text('outcome'),
  flag: text('flag'),
  /** unread | ready | blocked | failed — whether the form has been read. */
  prepStatus: text('prep_status'),
  prepCheckedAt: text('prep_checked_at'),
  /** Why it could not be read, in a sentence, verbatim from the parser. */
  prepNote: text('prep_note'),
  /**
   * The two facts a note carries that had no column. Migration 0016, filled
   * by `shared/noteColumns.ts` on write and by the backfill for older rows.
   *
   * `submissionState` is the fact `status` keeps getting wrong — three rows
   * have claimed `submitted` while their own note said otherwise. Null means
   * the note makes no claim, which is not the same as "not submitted".
   */
  submissionState: text('submission_state'), // not_submitted | submitted
  /** Things waiting on you, JSON array. See the Review screen's "Needs you". */
  blockedOn: text('blocked_on'),
  /**
   * What the trip costs, and the paperwork that gates it. Migration 0013.
   *
   * `location` is prose because that is how the research agents write it;
   * `country` is separate and coarse because the visa rule turns on that one
   * fact. `travelBand` and `lodgingTier` are set by hand — `shared/gigCost.ts`
   * guesses from `location` when they are null, and says that it guessed.
   */
  location: text('location'),
  country: text('country'), // CA | US | other
  travelBand: text('travel_band'), // drive | regional | transcontinental | international
  lodgingTier: text('lodging_tier'), // none | standard | major
  nights: integer('nights'), // 0 is a real answer; null is not
  /**
   * Distance from the artist's home base, from OpenStreetMap — migration 0039
   * and src/lib/travelEnrich.ts. A cache, written by the hourly job and never
   * by a request: `geo_place` and `geo_home` say which place and which home
   * the numbers are for, so a stale pair is recomputed and nothing else is.
   */
  geoPlace: text('geo_place'),
  geoHome: text('geo_home'),
  geoStatus: text('geo_status'), // found | not_found
  geoLat: real('geo_lat'),
  geoLon: real('geo_lon'),
  roadKm: real('road_km'),
  roadHours: real('road_hours'),
  crowKm: real('crow_km'),
  distanceSource: text('distance_source'), // route | straight_line
  geoCheckedAt: text('geo_checked_at'),
  /**
   * showcase | paid. The fact that decides whether a US date needs a P-2
   * (about $800 and ninety days) or nothing at all. Nullable and treated as
   * an open question, never as "showcase".
   */
  performanceKind: text('performance_kind'),
  /** What they pay you. Distinct from `feeAmount`, which is what you pay them. */
  stipendAmount: real('stipend_amount'),
  guaranteeAmount: real('guarantee_amount'),
  snoozedUntil: text('snoozed_until'), // ISO date this comes back on its own
  snoozedAt: text('snoozed_at'), // when the snooze was set — see migration 0004
  discoveredAt: text('discovered_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  /** The shared catalog entry for this listing. See migration 0033. */
  opportunityId: integer('opportunity_id'),
  /** 'catalog' for a row Scout added from the shared catalog; null otherwise. See migration 0040. */
  origin: text('origin'),
})

export const syncTargets = sqliteTable('sync_targets', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  agencyType: text('agency_type'),
  contactEmail: text('contact_email'),
  contactRole: text('contact_role'),
  confirmationMethod: text('confirmation_method'),
  notes: text('notes'),
  pitchDraft: text('pitch_draft'),
  pitchSent: text('pitch_sent'),
  status: text('status').default('draft_ready'),
  snoozedUntil: text('snoozed_until'),
  snoozedAt: text('snoozed_at'),
  discoveredAt: text('discovered_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  reconciledAt: text('reconciled_at'),
  /** The shared catalog entry, for organisations. See migration 0033. */
  opportunityId: integer('opportunity_id'),
  /**
   * Whether they take pitches from people they do not know, and the evidence.
   * See migration 0036 and shared/syncTerms.ts.
   */
  website: text('website'),
  submissionPolicy: text('submission_policy'), // open | closed | null
  policyEvidence: text('policy_evidence'),
  policyUrl: text('policy_url'),
  policyCheckedAt: text('policy_checked_at'),
  policyOverriddenAt: text('policy_overridden_at'),
})

export const promoDrafts = sqliteTable('promo_drafts', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: integer('id').primaryKey({ autoIncrement: true }),
  month: text('month').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  status: text('status').default('draft'),
  /** Where it will be posted (`shared/promoChannels.ts`); null for a draft that never said. */
  channel: text('channel'),
  /** The text the agent first wrote, once the artist has changed it (`shared/promoFeedback.ts`). */
  originalContent: text('original_content'),
  editedAt: text('edited_at'),
  /** Comma-separated ids from `REJECT_REASONS`, on a rejected draft; read with `parseRejectReasons`. */
  rejectReasons: text('reject_reasons'),
  rejectNote: text('reject_note'),
  createdAt: text('created_at').notNull(),
})

export const referenceDocs = sqliteTable('reference_docs', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  updatedAt: text('updated_at').notNull(),
})

/**
 * The artist database. See migration 0009 and shared/artistAssets.ts.
 *
 * `reviewBy` and `questionKind` are the two columns that make this more than a
 * folder: one says when an asset stops being trustworthy, the other says which
 * canonical application question it answers.
 */
export const artistAssets = sqliteTable('artist_assets', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind').notNull(),
  label: text('label').notNull(),
  value: text('value'),
  questionKind: text('question_kind'),
  variant: text('variant'),
  charCount: integer('char_count'),
  credit: text('credit'),
  usageRights: text('usage_rights'),
  reviewBy: text('review_by'),
  source: text('source'),
  notes: text('notes'),
  sortOrder: integer('sort_order').default(0),
  archived: integer('archived').default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

/**
 * The questions one application asks, and the answer staged against each.
 * See migration 0011 and shared/application.ts.
 *
 * `answer_state` is the column that makes this more than a cache of somebody
 * else's form: it separates "the app proposed this" from "you read it and said
 * yes", which is the difference between an application and a pile of guesses.
 */
export const applicationFields = sqliteTable('application_fields', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: integer('id').primaryKey({ autoIncrement: true }),
  gigId: integer('gig_id').notNull(),
  fieldKey: text('field_key').notNull(),
  label: text('label').notNull(),
  fieldType: text('field_type').notNull().default('text'),
  /** JSON array for select/radio/checkbox. */
  options: text('options'),
  required: integer('required').default(0),
  maxLength: integer('max_length'),
  helpText: text('help_text'),
  position: integer('position').default(0),
  questionKind: text('question_kind'),
  answer: text('answer'),
  answerAssetId: integer('answer_asset_id'),
  answerState: text('answer_state').notNull().default('empty'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

/**
 * Replies found in the mailbox, and how each was read. See migration 0012 and
 * shared/replyClassify.ts.
 *
 * Every row is a proposal. `proposedStatus` is what the reading *would* do;
 * nothing acts on it until a person accepts, because a wrong auto-transition
 * tells you that you were rejected when you were not.
 */
export const gigReplies = sqliteTable('gig_replies', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: integer('id').primaryKey({ autoIncrement: true }),
  gmailMessageId: text('gmail_message_id').notNull(),
  gmailThreadId: text('gmail_thread_id').notNull(),
  /** Null while nothing matched, or while two gigs matched equally well. */
  gigId: integer('gig_id'),
  fromAddress: text('from_address').notNull(),
  fromName: text('from_name'),
  subject: text('subject'),
  snippet: text('snippet'),
  receivedAt: text('received_at').notNull(),
  inSpam: integer('in_spam').default(0),
  classification: text('classification').notNull().default('unclear'),
  classConfidence: text('class_confidence'),
  /** The organiser's own sentence, verbatim. */
  evidence: text('evidence'),
  proposedStatus: text('proposed_status'),
  matchScore: integer('match_score').default(0),
  matchSignals: text('match_signals'),
  matchAmbiguous: integer('match_ambiguous').default(0),
  resolution: text('resolution'),
  resolvedAt: text('resolved_at'),
  /**
   * What the organiser asked for, as JSON, read at scan time while the whole
   * body is in hand — the snippet is 400 characters and an ask can sit below
   * it. See migration 0015 and shared/replyDraft.ts.
   */
  asks: text('asks'),
  /** Request sentences that matched nothing this app knows how to answer. */
  unrecognisedAsks: text('unrecognised_asks'),
  createdAt: text('created_at').notNull(),
})

/**
 * Who writes about which opportunity, learned by confirmation.
 *
 * The answer to the problem that makes phase 4 hard: replies almost never come
 * from the festival's own domain, so the first match is worked out from the
 * event's name and every one after it is a lookup.
 */
export const gigCorrespondents = sqliteTable('gig_correspondents', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: integer('id').primaryKey({ autoIncrement: true }),
  gigId: integer('gig_id').notNull(),
  kind: text('kind').notNull(), // 'address' | 'thread'
  value: text('value').notNull(),
  createdAt: text('created_at').notNull(),
})

export const taskRuns = sqliteTable('task_runs', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: integer('id').primaryKey({ autoIncrement: true }),
  taskId: text('task_id').notNull(),
  runAt: text('run_at').notNull(),
  status: text('status').notNull(),
  summary: text('summary'),
  itemsAdded: integer('items_added').default(0),
})

export const reminders = sqliteTable('reminders', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: integer('id').primaryKey({ autoIncrement: true }),
  entityType: text('entity_type').notNull(), // 'gig' | 'sync'
  entityId: integer('entity_id').notNull(),
  reminderType: text('reminder_type').notNull(), // 'pre_deadline' | 'follow_up'
  scheduledFor: text('scheduled_for').notNull(),
  status: text('status').default('pending'), // 'pending' | 'sent' | 'dismissed'
  createdAt: text('created_at').notNull(),
})

/**
 * What the digest has already told you about each item, and under which
 * heading. See migration 0005 — the fingerprint is what makes "never repeat an
 * item that has not changed" enforceable.
 */
export const digestReports = sqliteTable('digest_reports', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id').notNull(),
  grp: text('grp').notNull(),
  fingerprint: text('fingerprint').notNull(),
  reportedAt: text('reported_at').notNull(),
})

/**
 * What you have already seen. See migration 0006 — there is no notifications
 * table because phase 1 carries only conditions, which are derived on read.
 */
export const notificationMarks = sqliteTable('notification_marks', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  dedupeKey: text('dedupe_key').primaryKey(),
  firstSeen: text('first_seen').notNull(),
  readAt: text('read_at'),
  dismissedAt: text('dismissed_at'),
})

/**
 * Notifications that are events rather than conditions. See migration 0007.
 *
 * The other half of the bell. `notificationMarks` above covers conditions,
 * which are recomputed on every read and need no row of their own; this covers
 * the things that happened at a moment and are gone if nobody wrote them down.
 */
export const notificationEvents = sqliteTable('notification_events', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind').notNull(), // 'automation' | 'digest' | 'reconcile'
  tier: text('tier').notNull(), // 'critical' | 'attention' | 'info'
  title: text('title').notNull(),
  body: text('body'),
  href: text('href'),
  actionLabel: text('action_label'),
  /** Set only where a writer needs at-most-once; unique when present. */
  dedupeKey: text('dedupe_key'),
  createdAt: text('created_at').notNull(),
  readAt: text('read_at'),
  dismissedAt: text('dismissed_at'),
})

/** Key/value settings that must be changeable without a deploy. */
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
})

/**
 * The same idea, per artist. See migration 0026.
 *
 * Apart from `app_settings` rather than a `tenant_id` column added to it,
 * because the two hold different kinds of fact and merging them would make
 * every read have to say which it wanted. `app_settings` is about the
 * deployment — the digest schedule, the one-shot markers, the rarity cache —
 * and has one right answer. This table is about an artist, and two artists
 * want different answers about their own calendars.
 *
 * It is the fifteenth scoped table, so it goes through `src/db/scope.ts` like
 * the fourteen before it, and `test/tenantScope.test.ts` fails on a query that
 * forgets.
 */
export const tenantSettings = sqliteTable(
  'tenant_settings',
  {
    tenantId: text('tenant_id'),
    key: text('key').notNull(),
    value: text('value').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.tenantId, t.key] }) }),
)

/**
 * Passkey login. See migration 0017 and docs/passkey-login.md.
 *
 * Single-user by design, so there is no `users` table: a registered
 * authenticator *is* the account, and the three tables below hold the three
 * lifetimes involved — a credential until it is revoked, a session for weeks,
 * a challenge for one round trip.
 */
export const passkeyCredentials = sqliteTable('passkey_credentials', {
  /** Which account this belongs to. See migration 0021. */
  userId: text('user_id'),
  /** base64url credential ID, as an assertion names it. */
  id: text('id').primaryKey(),
  /** base64url COSE public key — the only thing about the authenticator that is trusted. */
  publicKey: text('public_key').notNull(),
  counter: integer('counter').notNull().default(0),
  /** JSON array of transport hints. A UI hint for the next login, never a claim. */
  transports: text('transports'),
  deviceType: text('device_type'),
  backedUp: integer('backed_up').notNull().default(0),
  label: text('label').notNull(),
  createdAt: text('created_at').notNull(),
  lastUsedAt: text('last_used_at'),
})

export const authChallenges = sqliteTable('auth_challenges', {
  id: text('id').primaryKey(),
  challenge: text('challenge').notNull(),
  purpose: text('purpose').notNull(),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
})

export const authSessions = sqliteTable('auth_sessions', {
  /** Which account this belongs to. See migration 0021. */
  userId: text('user_id'),
  /** SHA-256 of the cookie value. The cookie itself is never stored. */
  id: text('id').primaryKey(),
  credentialId: text('credential_id'),
  label: text('label'),
  createdAt: text('created_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  /**
   * When this session last answered a passkey challenge, which is separate
   * from when it signed in. Null until it does; see `elevationState`.
   */
  elevatedAt: text('elevated_at'),
  /**
   * 'admin', or null for artist mode. See migration 0023 — a mode rather than
   * a second account, and the tenant is resolved from it.
   */
  mode: text('mode'),
})

export const authEnrolmentCodes = sqliteTable('auth_enrolment_codes', {
  /** Which account this belongs to. See migration 0021. */
  userId: text('user_id'),
  id: text('id').primaryKey(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: text('expires_at').notNull(),
  usedAt: text('used_at'),
  createdAt: text('created_at').notNull(),
})

/**
 * A Google authorisation granted in the browser. See migration 0019 and
 * src/lib/googleGrant.ts.
 *
 * Keyed by purpose rather than by scope string, so revoking the ability to
 * write drafts cannot also blind the read-only reply matcher.
 */
export const googleGrants = sqliteTable('google_grants', {
  /** Which artist's row this is. See migration 0021 and src/db/scope.ts. */
  tenantId: text('tenant_id'),
  purpose: text('purpose').primaryKey(),
  /** AES-GCM, key from a Worker secret. The one credential in this database. */
  refreshToken: text('refresh_token').notNull(),
  accountEmail: text('account_email'),
  /** Verbatim from Google — it may grant less than was asked for. */
  scopes: text('scopes').notNull(),
  grantedAt: text('granted_at').notNull(),
  lastUsedAt: text('last_used_at'),
  /**
   * For a `calendar` grant: the secondary calendar Scout created and is the
   * only one it may touch. Null for every other purpose. See migration 0025.
   */
  calendarId: text('calendar_id'),
  /**
   * For a `tasks` grant: the list Scout made and is the only one it writes to.
   * Null for every other purpose. See migration 0026.
   *
   * Its own column rather than a reuse of `calendarId`: a column named for
   * calendars holding a task list id is a name that lies, and this table is
   * keyed by purpose precisely so the two cannot be confused.
   */
  tasksListId: text('tasks_list_id'),
  /**
   * For a `drive` grant: the folder Scout made, the root of everything a
   * `drive.file` grant may touch. See migration 0028.
   */
  driveFolderId: text('drive_folder_id'),
})

/**
 * Outside services that already know something about the artist, read with
 * the artist's own credential. See migration 0027 and `shared/bandsintown.ts`.
 *
 * The sixteenth scoped table. One row per tenant per `kind`; the unique index
 * is in the migration, and writes are delete-then-insert like `storeGrant`, so
 * no statement names a conflict target.
 */
export const artistConnectors = sqliteTable('artist_connectors', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  /** Which artist's row this is. See src/db/scope.ts. */
  tenantId: text('tenant_id'),
  /** `bandsintown` today. */
  kind: text('kind').notNull(),
  /** What the service calls the artist — a Bandsintown artist name or id. */
  account: text('account').notNull(),
  /** AES-GCM, like a Google refresh token. Never returned by any route. */
  secret: text('secret'),
  /** The last probe: unverified | working | rejected | unreachable. */
  status: text('status').notNull().default('unverified'),
  /** The service's own words for the last outcome, trimmed. */
  statusNote: text('status_note'),
  /** What the daily profile re-read has announced. See shared/profileScan.ts. */
  seenSources: text('seen_sources'),
  checkedAt: text('checked_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

/**
 * What an artist chose, and what the screen showed them when they did. See
 * migration 0038 and `shared/decisionLog.ts`.
 *
 * The seventeenth scoped table. Append-only: nothing updates or deletes a row
 * except removing the whole tenant, because a record of a past decision that
 * can be edited is not a record. `entityId` names a row that may no longer
 * exist, so it is not a key.
 */
export const decisionLog = sqliteTable('decision_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  /** Which artist's row this is. See src/db/scope.ts. */
  tenantId: text('tenant_id'),
  /** `gig` or `sync`. */
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id').notNull(),
  /** The catalog entry the row was linked to at the time, when it was. */
  opportunityId: integer('opportunity_id'),
  /** `move`, `snooze`, `wake` or `remove`. */
  action: text('action').notNull(),
  fromValue: text('from_value'),
  toValue: text('to_value'),
  toStage: text('to_stage'),
  toOutcome: text('to_outcome'),
  /** Which door it came through. A step after a choice is not a choice. */
  via: text('via').notNull(),
  /** `user` or `agent`. */
  actor: text('actor').notNull(),
  /** JSON, built only by `shared/decisionLog.ts`. Never read as prose. */
  context: text('context').notNull(),
  decidedAt: text('decided_at').notNull(),
})

/* --------------------------------------------------------------------- */
/* Accounts. See migration 0021 and docs/multi-tenant-plan.md.            */
/* --------------------------------------------------------------------- */

/**
 * An artist. One row here owns every domain row carrying its id.
 *
 * Separate from `users` because the two will not stay one-to-one: a tenant is
 * the thing rows belong to, a user is the thing that signs in.
 */
export const tenants = sqliteTable('tenants', {
  id: text('id').primaryKey(),
  displayName: text('display_name'),
  createdAt: text('created_at').notNull(),
})

/** Somebody who can sign in. `role` is 'owner' | 'artist' and stays two values. */
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  role: text('role').notNull().default('artist'),
  tenantId: text('tenant_id'),
  displayName: text('display_name'),
  /** The recovery address, and the only place one may come from. Never typed. */
  email: text('email'),
  createdAt: text('created_at').notNull(),
  /**
   * The terms an account agreed to (migration 0041): `TERMS_VERSION` when the
   * invitation was redeemed, and the instant that happened. Null on every
   * account that predates the record, and deliberately never backfilled: null
   * says "nobody recorded an acceptance", which is true, where a date written
   * in afterwards would be a claim nobody made. Written in one place,
   * `redeemInvite`, and read by nothing yet.
   */
  termsVersion: text('terms_version'),
  termsAcceptedAt: text('terms_accepted_at'),
})

/** An invitation to create an account. Stored hashed — it is a credential. */
export const invites = sqliteTable('invites', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  issuedBy: text('issued_by').notNull(),
  expiresAt: text('expires_at').notNull(),
  redeemedAt: text('redeemed_at'),
  redeemedUserId: text('redeemed_user_id'),
  revokedAt: text('revoked_at'),
  createdAt: text('created_at').notNull(),
})

/** One row per tenant per day, written by the housekeeping tick. */
export const usageDaily = sqliteTable('usage_daily', {
  tenantId: text('tenant_id').notNull(),
  day: text('day').notNull(),
  domainRows: integer('domain_rows').notNull().default(0),
  gigRows: integer('gig_rows').notNull().default(0),
  promoRows: integer('promo_rows').notNull().default(0),
  apiRequests: integer('api_requests').notNull().default(0),
  agentRuns: integer('agent_runs').notNull().default(0),
  gmailDrafts: integer('gmail_drafts').notNull().default(0),
  aiCalls: integer('ai_calls').notNull().default(0),
  writtenAt: text('written_at').notNull(),
})

/**
 * A research agent's credential, per tenant. See migration 0022.
 *
 * `API_TOKEN` was a platform secret with no tenant attached, which is fine
 * with one artist and wrong with two: the agents POST gigs, and those gigs
 * belong to somebody. Stored hashed, like every other credential here.
 */
export const agentTokens = sqliteTable('agent_tokens', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  label: text('label').notNull(),
  createdAt: text('created_at').notNull(),
  lastUsedAt: text('last_used_at'),
  revokedAt: text('revoked_at'),
})

/**
 * A public link to the artist's EPK. See migration 0028.
 *
 * A credential with the agent token's shape: hashed, shown once, revocable,
 * looked up by hash before a tenant is known — so, like `agentTokens`, it is
 * not a domain table, and tenant removal deletes it by name.
 */
export const epkShares = sqliteTable('epk_shares', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  /** festival | sync | press — which cut of the EPK the link shows. */
  audience: text('audience').notNull().default('festival'),
  label: text('label').notNull(),
  createdAt: text('created_at').notNull(),
  lastViewedAt: text('last_viewed_at'),
  revokedAt: text('revoked_at'),
})

export type GigOpportunity = typeof gigOpportunities.$inferSelect
export type SyncTarget = typeof syncTargets.$inferSelect
export type PromoDraft = typeof promoDrafts.$inferSelect
export type ReferenceDoc = typeof referenceDocs.$inferSelect
export type ArtistAsset = typeof artistAssets.$inferSelect
export type ApplicationFieldRow = typeof applicationFields.$inferSelect
export type GigReplyRow = typeof gigReplies.$inferSelect
export type GigCorrespondentRow = typeof gigCorrespondents.$inferSelect
export type TaskRun = typeof taskRuns.$inferSelect
export type Reminder = typeof reminders.$inferSelect
export type DigestReport = typeof digestReports.$inferSelect
export type AppSetting = typeof appSettings.$inferSelect
export type TenantSetting = typeof tenantSettings.$inferSelect
export type NotificationMark = typeof notificationMarks.$inferSelect
export type NotificationEvent = typeof notificationEvents.$inferSelect
export type PasskeyCredentialRow = typeof passkeyCredentials.$inferSelect
export type AuthSessionRow = typeof authSessions.$inferSelect
export type AuthEnrolmentCodeRow = typeof authEnrolmentCodes.$inferSelect
export type GoogleGrantRow = typeof googleGrants.$inferSelect
export type TenantRow = typeof tenants.$inferSelect
export type UserRow = typeof users.$inferSelect
export type InviteRow = typeof invites.$inferSelect
export type UsageDailyRow = typeof usageDaily.$inferSelect
export type AgentTokenRow = typeof agentTokens.$inferSelect

/**
 * Feedback sent from the app to whoever runs it. See migration 0032.
 *
 * Not a scoped table: it is a message to the platform rather than the artist's
 * work, read on the oversight surface, and deleted by tenant removal by name.
 */
export const feedback = sqliteTable('feedback', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tenantId: text('tenant_id').notNull(),
  userId: text('user_id'),
  /** broken | idea | question — see shared/feedback.ts. */
  kind: text('kind').notNull(),
  message: text('message').notNull(),
  /** JSON the sender was shown before sending. */
  context: text('context').notNull(),
  createdAt: text('created_at').notNull(),
  readAt: text('read_at'),
})

export type FeedbackRow = typeof feedback.$inferSelect

/**
 * The shared opportunity catalog. See migration 0033 and
 * shared/opportunityCatalog.ts. No tenant: its facts belong to nobody.
 */
export const opportunities = sqliteTable('opportunities', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  catalogKey: text('catalog_key').notNull(),
  category: text('category').notNull(),
  name: text('name').notNull(),
  organizer: text('organizer'),
  kind: text('kind'),
  url: text('url'),
  deadline: text('deadline'),
  deadlineNote: text('deadline_note'),
  location: text('location'),
  country: text('country'),
  public: integer('public').notNull().default(0),
  /** The fee the listing states, uninterpreted. Migration 0034. */
  feeAmount: real('fee_amount'),
  feeCurrency: text('fee_currency'),
  /** What matching needs about the listing. All nullable, and null is "no claim". Migration 0040. */
  region: text('region'),
  genres: text('genres'), // JSON array of genre ids
  eligibility: text('eligibility'), // JSON, see shared/catalogMatch.ts
  opensAt: text('opens_at'),
  paysAmount: real('pays_amount'),
  paysCurrency: text('pays_currency'),
  foundBy: text('found_by'), // agent | poller | artist | owner
  sourceId: integer('source_id'),
  /** null = after the holding period, 'approved' = now, 'blocked' = never. */
  delivery: text('delivery'),
  checkedAt: text('checked_at'),
  /**
   * What a sync organisation's own site says about being pitched. Facts about
   * the organisation, nothing about anybody's relationship to it. Null is "no
   * claim" and never a green light. Migration 0042.
   */
  site: text('site'),
  submissionPolicy: text('submission_policy'), // open | closed | null
  policyEvidence: text('policy_evidence'),
  policyUrl: text('policy_url'),
  policyCheckedAt: text('policy_checked_at'),
  exclusivity: text('exclusivity'), // non_exclusive | exclusive | null
  exclusivityEvidence: text('exclusivity_evidence'),
  exclusivityUrl: text('exclusivity_url'),
  termsReadAt: text('terms_read_at'),
  /**
   * When the deadline last moved forward to the programme's next intake, and
   * when somebody last looked for one on its own page. Migration 0043.
   */
  reopenedAt: text('reopened_at'),
  intakeCheckedAt: text('intake_checked_at'),
  firstSeenAt: text('first_seen_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
})

/** "Request an invitation", from the logged-out landing page. Migration 0033. */
export const inviteRequests = sqliteTable('invite_requests', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  email: text('email').notNull(),
  message: text('message').notNull(),
  requesterHash: text('requester_hash'),
  /** new | invited | declined */
  status: text('status').notNull().default('new'),
  createdAt: text('created_at').notNull(),
  handledAt: text('handled_at'),
})

export type OpportunityRow = typeof opportunities.$inferSelect
export type InviteRequestRow = typeof inviteRequests.$inferSelect

/**
 * The artist survey's responses. Migration 0035; see
 * docs/artist-survey-questionnaire.md.
 *
 * A platform table with no tenant — the people answering have no account — and
 * nothing in it identifies anyone: no IP, no user agent, no email, no hash of
 * any of them. The `id` is a random token that doubles as the only credential
 * for the response it names.
 */
export const surveyResponses = sqliteTable('survey_responses', {
  id: text('id').primaryKey(),
  instrument: text('instrument').notNull(),
  language: text('language').notNull().default('en'),
  /** A tag from the link naming the channel, never a person. */
  source: text('source'),
  /** phone | computer */
  device: text('device'),
  /** JSON: what the respondent was shown. See shared/surveyDesign.ts. */
  plan: text('plan').notNull(),
  /** JSON, keyed by screen id. See shared/surveyAnswers.ts. */
  answers: text('answers').notNull().default('{}'),
  /** JSON: seconds spent on each screen, keyed by screen id. */
  seconds: text('seconds').notNull().default('{}'),
  /** in_progress | complete | screened_out */
  status: text('status').notNull().default('in_progress'),
  saves: integer('saves').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  completedAt: text('completed_at'),
})

export type SurveyResponseRow = typeof surveyResponses.$inferSelect

/**
 * Pages Scout keeps reading for calls: a feed, a calendar or a listing page.
 * See migration 0037 and `shared/catalogSources.ts`.
 *
 * A platform table, not a scoped one: a source belongs to nobody. Seeds follow
 * `shared/musicAssociations.ts`; an agent or the owner can add more.
 */
export const catalogSources = sqliteTable('catalog_sources', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  /** `<association>:<label slug>`. Never shown. */
  sourceKey: text('source_key').notNull(),
  association: text('association'),
  region: text('region'),
  label: text('label').notNull(),
  url: text('url').notNull(),
  /** `feed`, `calendar` or `page`. */
  kind: text('kind').notNull(),
  enabled: integer('enabled').notNull().default(1),
  /** `seed`, `agent` or `owner`. A seed follows the code. */
  addedBy: text('added_by').notNull().default('seed'),
  cadenceHours: integer('cadence_hours').notNull().default(24),
  nextDueAt: text('next_due_at'),
  lastFetchedAt: text('last_fetched_at'),
  lastOkAt: text('last_ok_at'),
  lastStatus: integer('last_status'),
  lastError: text('last_error'),
  etag: text('etag'),
  lastModified: text('last_modified'),
  contentHash: text('content_hash'),
  /** Consecutive reads that failed or found nothing. Drives the back-off. */
  failures: integer('failures').notNull().default(0),
  lastItemCount: integer('last_item_count'),
  newestItemAt: text('newest_item_at'),
  createdAt: text('created_at').notNull(),
})

/**
 * One item read from a source, and a verdict on whether it looks like a call.
 * Not a catalog entry: see migration 0037 for why nothing here reaches
 * `opportunities` yet.
 */
export const catalogCandidates = sqliteTable('catalog_candidates', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sourceId: integer('source_id').notNull(),
  itemKey: text('item_key').notNull(),
  title: text('title').notNull(),
  url: text('url'),
  publishedAt: text('published_at'),
  eventAt: text('event_at'),
  deadline: text('deadline'),
  deadlineNote: text('deadline_note'),
  placeText: text('place_text'),
  /** `opportunity`, `unclear` or `not_opportunity`. */
  verdict: text('verdict').notNull(),
  category: text('category'),
  kind: text('kind'),
  /** The sentence that decided the verdict, so it can be argued with. */
  reason: text('reason').notNull(),
  /** `new`, `ignored`, `stale` or `closed`. */
  status: text('status').notNull(),
  /** Set when this became a catalog entry, so it is not promoted twice. Migration 0040. */
  opportunityId: integer('opportunity_id'),
  firstSeenAt: text('first_seen_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
})

export type CatalogSourceRow = typeof catalogSources.$inferSelect
export type CatalogCandidateRow = typeof catalogCandidates.$inferSelect

/** One row per read of an external data source. Migration 0044. */
export const catalogSourceReads = sqliteTable('catalog_source_reads', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sourceId: integer('source_id').notNull(),
  readAt: text('read_at').notNull(),
  ok: integer('ok').notNull(),
  items: integer('items').notNull().default(0),
  added: integer('added').notNull().default(0),
  note: text('note').notNull().default(''),
})

/** A line per change made from admin mode. Migration 0045. */
export const adminChanges = sqliteTable('admin_changes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  at: text('at').notNull(),
  summary: text('summary').notNull(),
})
