import type { CredentialHealth } from '../../shared/credentialHealth'
import type { HintPage } from '../../shared/pageHints'
import type { FeedbackContext, FeedbackKind } from '../../shared/feedback'
import type { GenreId, GoalId, Goals, OnboardingStep, Profile, ReachId, RegionId } from '../../shared/onboarding'
import type { StagePlot } from '../../shared/stagePlot'
import type { PaletteId } from '../../shared/themes'
import type { DocumentReading } from '../../shared/documentReadings'
import type { PublicOpportunity } from '../../shared/opportunityCatalog'
import type { StartLanes } from '../../shared/startLanes'
import type { InviteRequestStatus } from '../../shared/inviteRequests'
import type { Plan as SurveyPlan } from '../../shared/surveyDesign'
import type { AnswerMap as SurveyAnswers } from '../../shared/surveyAnswers'
import type { Summary as SurveySummary } from '../../shared/surveyAnalysis'
import type { PublicResults } from '../../shared/surveyPublic'
import { noteError } from './diagnostics'
import type { NudgePreferences } from '../../shared/nudgeRouting'
// Entity shapes live in shared/ because the Worker builds the review queue
// from them too — see shared/types.ts. Re-exported here so UI code can keep
// importing everything it needs from one module.
export type {
  GigStatus,
  SyncStatus,
  GigOpportunity,
  SyncTarget,
  PromoDraft,
} from '../../shared/types'

import type { GigOpportunity, SyncTarget, PromoDraft } from '../../shared/types'
import type { ReviewFilter, ReviewItem, QueueSummary } from '../../shared/reviewQueue'

export type {
  ReviewFilter,
  ReviewItem,
  QueueSummary,
  TimingRow,
  TimingBand,
  Backlog,
  DataHealth,
} from '../../shared/reviewQueue'

export interface ReviewQueue {
  items: ReviewItem[]
  total: number
  counts: Record<ReviewFilter, number>
  /** Blocks C and D of the Overview — see summariseQueue(). */
  summary: QueueSummary
}

export type {
  ArtistAsset,
  AssetKind,
  AssetHealth,
  Epk,
  EpkAudience,
} from '../../shared/artistAssets'

import type { ArtistAsset, AssetHealth, Epk, EpkAudience } from '../../shared/artistAssets'
import type { MergedShow, ShowSource } from '../../shared/showMerge'
import type { PublicEpk } from '../../shared/publicEpk'
import type { PlannedChange, Subfolder } from '../../shared/driveOrganise'

/** An asset with the freshness the server worked out, which the UI never recomputes. */
export type ArtistAssetWithHealth = ArtistAsset & { health: AssetHealth }

export interface ArtistAssetPage {
  items: ArtistAssetWithHealth[]
  total: number
  /** Counted over everything, not the filtered view. */
  needsReview: number
  unreviewed: number
}

/** A library entry a reference document proposes. See shared/artistSource.ts. */
export interface AssetProposal {
  kind: string
  label: string
  value: string
  questionKind: string | null
  variant: string | null
  source: string
  notes: string | null
}

/** A document section nothing could be filed from, named rather than dropped. */
export interface SkippedSection {
  heading: string
  reason: string
}

export interface SourcePreview {
  proposals: AssetProposal[]
  skipped: SkippedSection[]
  existing: string[]
  wouldAdd: number
}

export interface SourceResult {
  added: number
  existing: number
  skipped: SkippedSection[]
}

export interface ArtistAssetInput {
  kind: string
  label: string
  value?: string | null
  questionKind?: string | null
  variant?: string | null
  credit?: string | null
  usageRights?: string | null
  reviewBy?: string | null
  source?: string | null
  notes?: string | null
  sortOrder?: number
  archived?: boolean
}

/** Phase 3 — see shared/application.ts. The Worker assembles this per read. */
export type {
  AnswerState,
  ApplicationField,
  PreparedField,
  ChecklistItem,
  Readiness,
  FieldProblem,
  PrepStatus,
} from '../../shared/application'
export type { EmailDraft, DraftGap } from '../../shared/applicationEmail'

import type { ApplicationPacket } from '../../shared/application'
import type { EmailDraft } from '../../shared/applicationEmail'

export interface Application extends ApplicationPacket {
  gig: {
    id: number
    name: string
    status: string
    submissionMethod: string | null
    url: string | null
    applicationUrl: string | null
    deadline: string | null
  }
  /** Only for opportunities submitted by email — null everywhere else. */
  email: EmailDraft | null
}

/** What a re-read of the form found, alongside the packet it produced. */
export interface ApplicationRead extends Application {
  read: { status: string; note: string | null; fields: number }
}

/** Phase 4 — see shared/replyClassify.ts and shared/replyMatch.ts. */
export type { ReplyClass, Classification } from '../../shared/replyClassify'
export { REPLY_CLASS_LABELS } from '../../shared/replyClassify'
export type { MatchSignal, MatchConfidence } from '../../shared/replyMatch'

import type { MatchSignal, MatchConfidence } from '../../shared/replyMatch'

export interface ReplyCandidateSummary {
  gigId: number
  gigName: string
  score: number
  confidence: MatchConfidence
  /** A learned binding hit, rather than evidence weighed against evidence. */
  bound: boolean
  signals: MatchSignal[]
}

export interface GigReply {
  id: number
  gmailMessageId: string
  gmailThreadId: string
  gigId: number | null
  fromAddress: string
  fromName: string | null
  subject: string | null
  snippet: string | null
  receivedAt: string
  inSpam: boolean
  classification: string
  classLabel: string
  classConfidence: string | null
  /** The organiser's own sentence. Never a paraphrase. */
  evidence: string | null
  proposedStatus: string | null
  matchScore: number
  matchSignals: ReplyCandidateSummary[]
  matchAmbiguous: boolean
  resolution: string | null
  gig: { id: number; name: string | null; status: string | null } | null
}

export interface ReplyFeed {
  items: GigReply[]
  unresolved: number
}

/** An answer the reply asked for. See shared/replyDraft.ts. */
export interface RecognisedAsk {
  id: string
  label: string
  questionKind: string | null
  attachment: boolean
  /** The sentence it was read from, verbatim. */
  evidence: string
}

export interface ReplyDraft {
  subject: string
  body: string
  asks: RecognisedAsk[]
  answered: string[]
  missing: string[]
  attachments: string[]
  unrecognised: string[]
  gaps: Array<{ marker: string; prompt: string }>
  /** Re-read from the stored snippet rather than the email. */
  approximate: boolean
}

export interface ReplyDraftResponse {
  replyId: number
  gig: { id: number; name: string; status: string } | null
  draft: ReplyDraft
}

/** What a scan asked for, and how far back it reached. */
export interface ReplyScanResult {
  queries: string[]
  windowDays: number
  oldestSubmission: string | null
  gigCount: number
  found: number
  stored: number
  skipped: number
  /** Read, and about none of your applications. */
  unmatched: number
  /** Of those, the ones an earlier scan had filed and this one removed. */
  cleared: number
}

export interface ReconcileResult {
  id: number
  name: string
  contactEmail: string | null
  currentStatus: string
  statusChange: { from: string; to: string } | null
  sentEmail: { date: string; subject: string; body: string }
  pitchDraft: string | null
  pitchSent: string | null
  isNew: boolean
}

export interface ReconcilePreview {
  results: ReconcileResult[]
  unmatched: Array<{ id: number; name: string; contactEmail: string | null; currentStatus: string }>
}

export interface TaskRun {
  id: number
  taskId: string
  runAt: string
  status: string
  summary: string | null
  itemsAdded: number
}

export interface DueReminder {
  id: number
  reminderType: string
  scheduledFor: string
  entityId: number
  entityType: string
  gigName: string | null
  gigDeadline: string | null
  gigStatus: string | null
}

export interface Overview {
  stats: { totalGigs: number; totalSync: number; totalPromo: number }
  recentRuns: TaskRun[]
  dueReminders: DueReminder[]
}

export interface ReferenceDoc {
  id: string
  title: string
  content: string
  updatedAt: string
}

// Re-exported rather than restated: the Worker returns exactly these, and a
// second declaration of the same shape is a place for the two to drift.
export type {
  Tier as NotificationTier,
  NotificationKind,
  Notification as AppNotification,
} from '../../shared/notifications'
export { KIND_LABELS } from '../../shared/notifications'

import type { Notification as AppNotification } from '../../shared/notifications'
import type { HistoryFeed } from '../../shared/history'
import type { AnswersFeed } from '../../shared/answersAtHand'

export interface NotificationFeed {
  items: AppNotification[]
  unread: number
  unreadCritical: number
  /** Including anything past the pane's cap, which lives in History. */
  total: number
}

export type { HistoryEntry, HistoryFeed, DayGroup } from '../../shared/history'
export type {
  Answer,
  AnswerSection,
  AnswersFeed,
  MissingAnswer,
} from '../../shared/answersAtHand'
export type { RunReport, RunEntry } from '../../shared/runSummary'

export interface HealthStatus {
  /**
   * The Worker secrets every browser-made grant needs before a consent can be
   * started at all. Empty when connecting is possible.
   */
  grantMissingSecrets: string[]
  calendarConfigured: boolean
  calendarMissingSecrets: string[]
  gmailConfigured: boolean
  gmailMissingSecrets: string[]
  emailConfigured: boolean
  /**
   * Whether the connections above are about this account at all. False for an
   * artist, whose Gmail mailbox and sending address do not exist: those are the
   * owner's server secrets.
   */
  platform: boolean
  /**
   * Whether each connection actually *works*, as last checked.
   *
   * The booleans above say the secrets are set, which a credential Google
   * stopped accepting also satisfies. See `shared/credentialHealth.ts`.
   */
  credentials: CredentialHealth[]
  /** The artist's own calendar grant. When connected, this is what gets used. */
  calendarGrant: CalendarGrant
  /** The Gmail drafting grant, the other thing the artist connects themselves. */
  gmailGrant: CalendarGrant
  /** Google Tasks, where the application work goes. */
  tasksGrant: CalendarGrant
  /** The opt-in that writes into the artist's own calendars. */
  primaryCalendarGrant: CalendarGrant
  /** The EPK folder in the artist's Drive. */
  driveGrant: CalendarGrant
  /** Whether this deployment offers that opt-in at all. */
  primaryCalendarOffered: boolean
}

/** One Google account and the services it is connected for. */
export interface GoogleAccount {
  email: string | null
  purposes: string[]
  connectedAt: string | null
}

export interface GoogleAccountList {
  configured: boolean
  /** What one press of "Connect Google account" asks for. */
  bundle: string[]
  accounts: GoogleAccount[]
}

export interface CalendarGrant {
  connected: boolean
  accountEmail: string | null
  grantedAt: string | null
  lastUsedAt: string | null
  /** Whether Google actually granted the scope that was asked for. */
  canDraft: boolean
  /** The calendar Scout made and is the only one it may write to. */
  calendarId: string | null
  /** The task list Scout made and is the only one it writes to. */
  tasksListId: string | null
  /** Whether this deployment can offer connecting at all. */
  configured: boolean
}

export type { CredentialHealth, CredentialState } from '../../shared/credentialHealth'

export type Weekday = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat'

export interface DigestSettings {
  enabled: boolean
  recipient: string
  sender: string
  /** Only the owner's digest has a recipient that can be changed. An artist's goes to the address they sign in with. */
  recipientEditable: boolean
}

export interface DigestSchedule {
  day: Weekday
  hour: number
  timezone: string
  /** "Mondays at 08:00" */
  describes: string
  nextRun: string | null
  lastSentAt: string | null
  /** The account picked its time zone, as opposed to being handed the platform's. */
  zoneChosen: boolean
}

export interface DigestLine {
  key: string
  kind: string
  id: number
  title: string
  rationale: string
  href: string
}

export interface DigestPreview {
  empty: boolean
  subject: string
  groups: Array<{ id: string; heading: string; lines: DigestLine[] }>
  html: string
  text: string
  settings: DigestSettings
  mailerConfigured: boolean
  wouldSend: boolean
  schedule: DigestSchedule
}

/**
 * Fired when the Worker says the session is gone.
 *
 * Every screen makes its own requests, so the first one to be turned away is
 * arbitrary — which is why this is an event rather than a return value. The
 * gate listens once and re-asks who is signed in; without it a session that
 * expires mid-visit reads as every panel on the page failing separately with
 * "not signed in".
 */
export const UNAUTHENTICATED_EVENT = 'mhq:unauthenticated'

/**
 * The server wants the passkey touched again before it will do this.
 *
 * Thrown rather than returned so that a caller which has not been taught to
 * re-assert still fails visibly instead of silently doing nothing.
 */
export class ElevationRequired extends Error {}

/** The viewer's own date, `YYYY-MM-DD`, for routes that ask what "today" is. */
function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const what = `${init?.method ?? 'GET'} ${path}`
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      headers: { 'Content-Type': 'application/json' },
      // The session cookie is same-origin and would be sent anyway; saying so
      // keeps it working if the API ever moves to its own host.
      credentials: 'same-origin',
      ...init,
    })
  } catch (err) {
    noteError(what, null, err instanceof Error ? err.message : 'Network error')
    throw err
  }
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event(UNAUTHENTICATED_EVENT))
    const err = (await res.json().catch(() => ({ error: res.statusText }))) as {
      error?: unknown
      needsElevation?: boolean
    }
    // Every refusal this app writes by hand says `error` in a sentence. A route
    // checked by zod's validator answers with an object there instead, and
    // reading that as a sentence put a JavaScript error in front of the person
    // (and lost the diagnostics line with it).
    const message =
      typeof err.error === 'string' && err.error
        ? err.error
        : res.statusText || `That was not accepted (${res.status}).`
    // Not an error to show: the caller is expected to ask for the passkey and
    // try again. Carried on the error rather than returned, because every
    // caller that does not know about it should keep failing loudly.
    if (err.needsElevation) throw new ElevationRequired(message)
    // Kept in this tab for the feedback form, and nowhere else. A 401 is
    // being signed out, which is not a fault anybody writes in about.
    if (res.status !== 401) noteError(what, res.status, message)
    throw new Error(message)
  }
  return res.json()
}

/** The owner's view of the survey: whether it can open, and what the responses say. */
export interface SurveyConfigView {
  /** Open to the public: switched on, and with a contact address. */
  open: boolean
  /** The owner's switch, whether or not it can take effect. */
  asked: boolean
  contact: string | null
  siteKey: string | null
  /** The Turnstile secret is present on the Worker. Never sent here, only noticed. */
  secretSet: boolean
  /** Both Turnstile halves are set, so a start is actually checked. */
  botCheck: boolean
  /** Where the notice tells respondents the summary will be posted. */
  resultsUrl: string
  /** When the switch last changed, or null if it never has. */
  changedAt: string | null
}

/** The owner's view of the Google picker's two public values. */
export interface DrivePickerView {
  /** Both are set, so artists can add files to their folder. */
  available: boolean
  apiKey: string | null
  /** The Cloud project number. Digits, not the project's name. */
  appId: string | null
  /** The number the Worker's own Google client ID names, when it has one. */
  clientProjectNumber: string | null
}

export interface SurveyResults {
  config: SurveyConfigView
  summary: SurveySummary
  /** True when there are more responses than the summary reads. */
  truncated: boolean
}

/** What the owner sees before publishing the survey's summary, and what is public now. */
export interface SurveyPublication {
  /** Why nothing can be published yet. Empty when something can. */
  blockers: string[]
  /** What would be published, built just now. */
  preview: PublicResults | null
  /** Digest of the preview. Publishing carries it, so what goes public is what was looked at. */
  fingerprint: string | null
  published: {
    publishedAt: string
    n: number
    leftOut: PublicResults['leftOut']
    /** Responses have come in, or the exclusions changed, since it was published. */
    outOfDate: boolean
  } | null
}

/** What the survey page needs to know before it can open. */
export interface SurveyStatus {
  open: boolean
  contact: string | null
  resultsUrl: string
  /** Turnstile's public site key, when the spam check is configured. */
  siteKey: string | null
  instrument: string
}

/** Which surface this session is on. See docs/multi-tenant-plan.md. */
export type SessionMode = 'artist' | 'admin'

/** Who is signed in, and what the login screen may offer. */
export interface SessionState {
  authenticated: boolean
  label: string | null
  /**
   * 'owner' decides whether the mode switch is offered at all. Null when
   * signed out. Not a grant — every admin route checks it again, because a
   * hidden button is still a URL.
   */
  role: 'owner' | 'artist' | null
  /** Which surface the app should render. Artist unless the session says so. */
  mode: SessionMode
  /** Whether any passkey exists yet. False means set-up, not sign-in. */
  enrolled: boolean
  /** Whether an emailed setup code can be sent at all. */
  recoveryAvailable: boolean
}

/** One artist, as the oversight surface sees them: a name, a date, numbers. */
export interface AdminArtist {
  id: string
  displayName: string | null
  since: string
  accounts: number
  owner: boolean
  usage: {
    day: string
    domainRows: number
    gigRows: number
    promoRows: number
    agentRuns: number
  } | null
}

export interface AdminArtists {
  items: AdminArtist[]
  /** Which usage fields have a writer. The rest are gaps, not zeroes. */
  measured: string[]
}

/** What removing an artist would destroy: a size per table, never content. */
export interface RemovalPreview {
  tenantId: string
  rows: Array<{ table: string; count: number }>
  total: number
  users: number
}

export interface RemovalResult {
  tenantId: string
  rowsDeleted: number
  usersDeleted: number
}

/** Whether every row on the platform belongs to somebody. */
export interface TenantHealth {
  tables: Array<{ table: string; unscoped: number }>
  unscoped: number
}

/** A connector, as Settings sees it. Never the key. */
export interface ConnectorSummary {
  kind: string
  account: string
  hasKey: boolean
  /** unverified | working | rejected | unreachable */
  status: string
  statusNote: string | null
  checkedAt: string | null
}

export interface ConnectorList {
  canStore: boolean
  bandsintown: ConnectorSummary | null
  /** `account` is the profile address; `statusNote` the name read off it. */
  manitobaMusic: ConnectorSummary | null
}

/** What a Manitoba Music profile says about who it belongs to. */
export interface MmIdentity {
  url: string
  name: string
  photo: string | null
  genres: string[]
  counts: { bio: number; links: number; videos: number; releases: number; files: number; photos: number }
}

export interface AssociationSummary {
  id: string
  name: string
  region: string
  url: string
  profileName: string | null
  status: string
  statusNote: string | null
  checkedAt: string | null
}

export interface AssociationList {
  connected: AssociationSummary[]
  /** Profile addresses already in the artist's library, not yet connected. */
  fromLibrary: Array<{ id: string; name: string; url: string }>
  directory: Array<{ id: string; name: string; region: string; profiles: boolean; note: string | null }>
}

export type AssociationIdentity = MmIdentity & { association: { id: string; name: string } }

export type AssociationImportPlan =
  | { connected: false }
  | { connected: true; error: string }
  | {
      connected: true
      association: { id: string; name: string }
      name: string
      url: string
      proposals: AssetProposal[]
      skipped: Array<{ heading: string; reason: string }>
      existing: number
      wouldAdd: number
    }

export type MmImportPlan =
  | { connected: false }
  | { connected: true; error: string }
  | {
      connected: true
      name: string
      url: string
      proposals: AssetProposal[]
      skipped: Array<{ heading: string; reason: string }>
      existing: number
      wouldAdd: number
    }

/** One show, merged across every source. See shared/showMerge.ts. */
export type { MergedShow, ShowSource }

export interface ShowsResponse {
  /** Listings that are connected, whether or not they answered. */
  connected: Array<ShowSource>
  /** How each connected listing answered this time. */
  sources: Array<{ source: ShowSource; status: string; note: string | null }>
  upcoming: Array<MergedShow>
  past: Array<MergedShow>
}

/** The EPK as a page: what a share link shows, and for the artist what it leaves out. */
export interface EpkPage {
  name: string | null
  audience: EpkAudience
  epk: PublicEpk
  shows: { upcoming: MergedShow[]; past: MergedShow[] }
}

export type { PublicEpk }

/** A share link, as the artist's list shows it. Never the token. */
export interface EpkShare {
  id: string
  label: string
  audience: EpkAudience
  createdAt: string
  lastViewedAt: string | null
  revokedAt: string | null
}

export interface DriveStatus {
  connected: boolean
  configured: boolean
  accountEmail: string | null
  driveFolderId: string | null
  folderUrl: string | null
  picker: { available: boolean; apiKey: string | null; appId: string | null }
}

export interface DriveFileRow {
  id: string
  name: string
  mimeType: string
  size: number | null
  folder: Subfolder | null
  belongsIn: Subfolder
  width: number | null
  height: number | null
  viewUrl: string | null
  downloadUrl: string | null
}

export type DriveFiles =
  | { connected: false }
  | { connected: true; folderUrl: string; shared: boolean; files: DriveFileRow[] }

export interface DriveImportPlan {
  proposals: AssetProposal[]
  skipped: SkippedSection[]
  existing: number
  wouldAdd: number
  totalFiles: number
  needsOrganise: number
  shared: boolean
  folderUrl: string
}

export interface DriveImportResult {
  added: number
  existing: number
  skipped: SkippedSection[]
  needsOrganise: number
  shared: boolean
  folderUrl: string
}

export type { PlannedChange, Subfolder }

/** A research agent's credential, as Settings sees it. Never the token. */
export interface AgentTokenSummary {
  id: string
  label: string
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

/** The one moment an agent token exists outside the agent's configuration. */
export interface IssuedAgentToken {
  id: string
  label: string
  token: string
}

/** An invitation, as the oversight surface sees it. Never the token. */
export interface InviteSummary {
  id: string
  email: string
  displayName: string | null
  state: 'valid' | 'redeemed' | 'revoked' | 'expired'
  createdAt: string
  expiresAt: string
  redeemedAt: string | null
  revokedAt: string | null
}

export interface InviteList {
  items: InviteSummary[]
  /** Whether Scout can email the link itself. False with no mail binding. */
  canMail: boolean
}

/** The one moment the token exists outside the invitee's browser. */
export interface IssuedInvite {
  id: string
  token: string
  expiresAt: string
  /** True when it was emailed as well. The link is returned either way. */
  mailed: boolean
  mailError: string | null
}

/**
 * What the join screen learns before asking anybody to touch anything.
 *
 * Only the success shape, deliberately. A dead invitation answers 404 or 410
 * and `apiFetch` turns that into a thrown `Error` carrying the sentence the
 * server wrote — so the refusal reaches the screen the same way every other
 * refusal does, rather than as a second success type the caller has to
 * remember to check.
 */
export interface JoinCheck {
  email: string
  displayName: string | null
}

export interface PasskeySummary {
  id: string
  label: string
  createdAt: string
  lastUsedAt: string | null
  /** False means losing the device loses the passkey. */
  backedUp: boolean
  /** The one this browser signed in with. */
  current: boolean
}


/** A Google authorisation granted in the browser. See src/lib/googleGrant.ts. */
export interface GmailGrant {
  connected: boolean
  accountEmail: string | null
  grantedAt: string | null
  lastUsedAt: string | null
  /** False when Google handed back less than was asked for. */
  canDraft: boolean
  /** Whether the deployment can offer this at all. */
  configured: boolean
}

export interface GmailDraftPlan {
  ready: Array<{ id: number; name: string; to: string; subject: string; body: string }>
  skipped: Array<{ id: number; name: string; reason: string }>
  grant: GmailGrant
}

export interface GmailDraftResult {
  created: Array<{ id: number; name: string; draftId: string }>
  failed: Array<{ id: number; name: string; error: string }>
  skipped: Array<{ id: number; name: string; reason: string }>
}

export const api = {
  auth: {
    session: () => apiFetch<SessionState>('/auth/session'),
    logout: () => apiFetch<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
    logoutEverywhere: () => apiFetch<{ ok: boolean }>('/auth/logout-everywhere', { method: 'POST' }),
    loginOptions: () =>
      apiFetch<{ ceremony: string; options: Record<string, unknown> }>('/auth/login/options', {
        method: 'POST',
      }),
    loginVerify: (body: { ceremony: string; response: unknown }) =>
      apiFetch<{ ok: boolean; label: string }>('/auth/login/verify', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    requestCode: (body: { email: string }) =>
      apiFetch<{ accepted: boolean; message: string }>('/auth/enrol/request', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    registerOptions: (body: { code?: string; email?: string }) =>
      apiFetch<{ ceremony: string; options: Record<string, unknown> }>('/auth/register/options', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    registerVerify: (body: { ceremony: string; response: unknown; code?: string; email?: string; label?: string }) =>
      apiFetch<{ ok: boolean; label: string }>('/auth/register/verify', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    elevateOptions: () =>
      apiFetch<{ ceremony: string; options: Record<string, unknown> }>('/auth/elevate/options', {
        method: 'POST',
      }),
    elevateVerify: (body: { ceremony: string; response: unknown }) =>
      apiFetch<{ ok: boolean; confirmedUntil: string | null }>('/auth/elevate/verify', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    /**
     * Move this session between the artist and oversight surfaces.
     *
     * Entering admin mode answers 403 with `needsElevation` until the passkey
     * is touched, so callers wrap it in `withConfirmation` like any other
     * action that changes who can get in.
     */
    setMode: (mode: SessionMode) =>
      apiFetch<{ mode: SessionMode }>('/auth/mode', {
        method: 'POST',
        body: JSON.stringify({ mode }),
      }),
    /**
     * Redeeming an invitation: signing up and signing in at once.
     *
     * The token travels in a body rather than a path, because a credential in
     * a URL is a credential in an access log and a browser history.
     */
    joinCheck: (token: string) =>
      apiFetch<JoinCheck>('/auth/join/check', { method: 'POST', body: JSON.stringify({ token }) }),
    joinOptions: (token: string) =>
      apiFetch<{ ceremony: string; options: Record<string, unknown> }>('/auth/join/options', {
        method: 'POST',
        body: JSON.stringify({ token }),
      }),
    joinVerify: (body: { token: string; ceremony: string; response: unknown; label?: string }) =>
      apiFetch<{ ok: boolean; label: string }>('/auth/join/verify', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    passkeys: () => apiFetch<{ items: PasskeySummary[] }>('/auth/passkeys'),
    revoke: (id: string) =>
      apiFetch<{ ok: boolean; remaining: number }>(`/auth/passkeys/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },
  /**
   * Gmail drafting. Connecting is a browser navigation rather than a fetch —
   * it ends at Google's consent screen, which is not something an XHR can
   * show you.
   */
  gmail: {
    status: () => apiFetch<GmailGrant>('/gmail/status'),
    preview: () => apiFetch<GmailDraftPlan>('/gmail/drafts'),
    apply: (ids?: number[]) =>
      apiFetch<GmailDraftResult>('/gmail/drafts', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      }),
    disconnect: () => apiFetch<{ ok: boolean }>('/gmail/disconnect', { method: 'POST' }),
    connectHref: '/api/gmail/connect',
  },
  /**
   * The oversight surface.
   *
   * Every call here 403s unless the session is in admin mode, and every call
   * *outside* here 403s while it is — the two surfaces are separate rather
   * than nested, so the app renders one or the other and never both.
   */
  admin: {
    artists: () => apiFetch<AdminArtists>('/admin/artists'),
    removalPreview: (id: string) =>
      apiFetch<RemovalPreview>(`/admin/artists/${encodeURIComponent(id)}/removal`),
    remove: (id: string) =>
      apiFetch<RemovalResult>(`/admin/artists/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    /** Rows with no owner, per table. Should be zero, and is worth checking. */
    health: () => apiFetch<TenantHealth>('/admin/health'),
    invites: () => apiFetch<InviteList>('/admin/invites'),
    feedback: () => apiFetch<{ items: FeedbackItem[] }>('/admin/feedback'),
    inviteRequests: () => apiFetch<{ items: InviteRequestItem[] }>('/admin/invite-requests'),
    survey: (flags: { failedCheck: boolean; speeders: boolean }) =>
      apiFetch<SurveyResults>(`/admin/survey?failedCheck=${flags.failedCheck ? 1 : 0}&speeders=${flags.speeders ? 1 : 0}`),
    /** What would be published now, and what is public. Built fresh on every call. */
    surveyPublication: (flags: { failedCheck: boolean; speeders: boolean }) =>
      apiFetch<SurveyPublication>(`/admin/survey/publication?failedCheck=${flags.failedCheck ? 1 : 0}&speeders=${flags.speeders ? 1 : 0}`),
    /** Publish what was previewed. Carries only its digest and the exclusions: the Worker builds the page itself. */
    publishSurvey: (body: { fingerprint: string; failedCheck: boolean; speeders: boolean }) =>
      apiFetch<{ published: NonNullable<SurveyPublication['published']> }>('/admin/survey/publication', { method: 'POST', body: JSON.stringify(body) }),
    unpublishSurvey: () => apiFetch<{ ok: boolean }>('/admin/survey/publication', { method: 'DELETE' }),
    /** Open or close the survey, set who to contact, set the spam check's site key. */
    setSurvey: (patch: { open?: boolean; contact?: string | null; siteKey?: string | null }) =>
      apiFetch<{ config: SurveyConfigView }>('/admin/survey/settings', { method: 'PATCH', body: JSON.stringify(patch) }),
    drivePicker: () => apiFetch<DrivePickerView>('/admin/drive-picker'),
    /** Null or empty clears a value. Both are public: the picker runs in the artist's browser. */
    setDrivePicker: (patch: { apiKey?: string | null; appId?: string | null }) =>
      apiFetch<DrivePickerView>('/admin/drive-picker', { method: 'PATCH', body: JSON.stringify(patch) }),
    setInviteRequest: (id: number, status: InviteRequestStatus) =>
      apiFetch<{ ok: boolean }>(`/admin/invite-requests/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    /** One screenful of the catalog, newest first, with the count behind it. `q` searches name and organiser. */
    listings: (opts: { limit: number; offset: number; q?: string }) =>
      apiFetch<{ total: number; items: ListingItem[] }>(
        `/admin/listings?limit=${opts.limit}&offset=${opts.offset}${opts.q ? `&q=${encodeURIComponent(opts.q)}` : ''}`,
      ),
    setListingPublic: (id: number, isPublic: boolean) =>
      apiFetch<{ ok: boolean }>(`/admin/listings/${id}`, { method: 'PATCH', body: JSON.stringify({ public: isPublic }) }),
    /** The pages Scout reads for calls, how each is doing, and what it found there. */
    catalogSources: () => apiFetch<CatalogSources>('/admin/catalog/sources'),
    catalogCandidates: (opts: { view: CandidateView; limit: number; offset: number; source?: number }) =>
      apiFetch<{ view: CandidateView; total: number; items: CatalogCandidateItem[] }>(
        `/admin/catalog/candidates?view=${opts.view}&limit=${opts.limit}&offset=${opts.offset}${
          opts.source ? `&source=${opts.source}` : ''
        }`,
      ),
    pollCatalog: () => apiFetch<CatalogPollReport>('/admin/catalog/poll', { method: 'POST' }),
    changes: (opts: { limit: number; offset: number }) =>
      apiFetch<{ total: number; items: Array<{ id: number; at: string; summary: string }> }>(
        `/admin/changes?limit=${opts.limit}&offset=${opts.offset}`,
      ),
    /** What wants the owner's attention, as three numbers, for the sidebar. */
    badges: () => apiFetch<AdminBadges>('/admin/badges'),
    search: (q: string) =>
      apiFetch<{ q: string; groups: Array<{ section: string; label: string; hits: Array<{ id: string; text: string }> }> }>(
        `/admin/search?q=${encodeURIComponent(q)}`,
      ),
    /** The newest reads of one source, newest first. */
    sourceReads: (id: number) =>
      apiFetch<{ items: Array<{ at: string; ok: boolean; items: number; added: number; note: string }> }>(
        `/admin/catalog/sources/${id}/reads`,
      ),
    /** Read one source now, due or not, and say what came of it. */
    readSource: (id: number) =>
      apiFetch<{ source: string; ok: boolean; items: number; added: number; note: string }>(
        `/admin/catalog/sources/${id}/poll`,
        { method: 'POST' },
      ),
    /** Whether a source is read, and how often. Either or both. */
    updateSource: (id: number, patch: { enabled?: boolean; cadenceHours?: number }) =>
      apiFetch<{ ok: boolean }>(`/admin/catalog/sources/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    markFeedbackRead: (id: number) =>
      apiFetch<{ ok: boolean }>(`/admin/feedback/${id}/read`, { method: 'POST' }),
    invite: (body: { email: string; displayName?: string; send?: boolean }) =>
      apiFetch<IssuedInvite>('/admin/invites', { method: 'POST', body: JSON.stringify(body) }),
    revokeInvite: (id: string) =>
      apiFetch<{ id: string; revoked: boolean }>(`/admin/invites/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },
  /**
   * Outside services read with the artist's own credential. `today` is the
   * viewer's local date, so a show tonight is still upcoming tonight.
   */
  connectors: {
    list: () => apiFetch<ConnectorList>('/connectors'),
    saveBandsintown: (body: { account: string; apiKey: string }) =>
      apiFetch<{ bandsintown: ConnectorSummary; upcoming: number }>(
        `/connectors/bandsintown?today=${localToday()}`,
        { method: 'PUT', body: JSON.stringify(body) },
      ),
    checkBandsintown: () =>
      apiFetch<{ bandsintown: ConnectorSummary }>(`/connectors/bandsintown/check?today=${localToday()}`, {
        method: 'POST',
      }),
    removeBandsintown: () => apiFetch<{ ok: boolean }>('/connectors/bandsintown', { method: 'DELETE' }),
  },
  /**
   * Member profiles on the provincial music associations' sites. Check writes
   * nothing; save needs the "Is this you?" yes. Import is preview, then apply —
   * the reference documents' shape, and the guard in uiConsistency holds it.
   */
  associations: {
    list: () => apiFetch<AssociationList>('/connectors/associations'),
    check: (url: string) =>
      apiFetch<AssociationIdentity>('/connectors/associations/check', { method: 'POST', body: JSON.stringify({ url }) }),
    save: (url: string) =>
      apiFetch<{ association: AssociationSummary }>('/connectors/associations', { method: 'PUT', body: JSON.stringify({ url }) }),
    remove: (id: string) => apiFetch<{ ok: boolean }>(`/connectors/associations/${id}`, { method: 'DELETE' }),
    /** Re-read every connected profile now; new items ring the bell, nothing is written to the library. */
    scan: () => apiFetch<{ read: number; announced: number }>('/connectors/associations/scan', { method: 'POST' }),
    preview: (id: string) => apiFetch<AssociationImportPlan>(`/connectors/associations/${id}/import`),
    apply: (id: string) =>
      apiFetch<{ added: number; existing: number }>(`/connectors/associations/${id}/import`, { method: 'POST' }),
  },

  /**
   * The research agents' credentials. Issuing and revoking both come back
   * asking for the passkey, so callers go through `withConfirmation`.
   */
  agentTokens: {
    list: () => apiFetch<{ items: AgentTokenSummary[] }>('/agent-tokens'),
    issue: (label: string) =>
      apiFetch<IssuedAgentToken>('/agent-tokens', {
        method: 'POST',
        body: JSON.stringify({ label }),
      }),
    revoke: (id: string) =>
      apiFetch<{ id: string; revoked: boolean }>(`/agent-tokens/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },
  /** The artist's own view of their EPK page, and the links that share it. */
  epk: {
    preview: (audience: EpkAudience) =>
      apiFetch<EpkPage>(`/epk/preview?audience=${audience}&today=${localToday()}`),
    shares: () => apiFetch<{ items: EpkShare[] }>('/epk/shares'),
    share: (body: { label: string; audience: EpkAudience }) =>
      apiFetch<EpkShare & { token: string }>('/epk/shares', { method: 'POST', body: JSON.stringify(body) }),
    revoke: (id: string) =>
      apiFetch<{ id: string; revoked: boolean }>(`/epk/shares/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },
  /**
   * The public read a share link opens. The token comes from the URL fragment
   * and travels in the body, like an invitation's — never in a path.
   */
  publicEpk: (token: string) =>
    apiFetch<EpkPage>('/public/epk', { method: 'POST', body: JSON.stringify({ token, today: localToday() }) }),
  /**
   * The artist survey, which anybody may take. Every call that names a response
   * carries its id in the body and never in a path: the id is the only credential
   * for that response, and the request logger prints paths.
   */
  survey: {
    status: () => apiFetch<SurveyStatus>('/public/survey/status'),
    /** The published summary, if there is one. Nothing is computed on this call. */
    results: () => apiFetch<{ published: false } | { published: true; results: PublicResults }>('/public/survey/results'),
    start: (body: { source?: string; device?: 'phone' | 'computer'; token?: string; website?: string }) =>
      apiFetch<{ id: string; plan: SurveyPlan }>('/public/survey/start', { method: 'POST', body: JSON.stringify(body) }),
    resume: (id: string) =>
      apiFetch<{ status: string; plan: SurveyPlan; answers: SurveyAnswers }>('/public/survey/resume', {
        method: 'POST',
        body: JSON.stringify({ id }),
      }),
    answer: (body: { id: string; screen: string; answer: unknown; seconds: number }) =>
      apiFetch<{ ok: boolean; status: string }>('/public/survey/answer', { method: 'POST', body: JSON.stringify(body) }),
    complete: (id: string) =>
      apiFetch<{ ok: boolean }>('/public/survey/complete', { method: 'POST', body: JSON.stringify({ id }) }),
    discard: (id: string) =>
      apiFetch<{ ok: boolean }>('/public/survey/discard', { method: 'POST', body: JSON.stringify({ id }) }),
  },
  drive: {
    status: () => apiFetch<DriveStatus>('/drive/status'),
    files: () => apiFetch<DriveFiles>('/drive/files'),
    pickerToken: () =>
      apiFetch<{ accessToken: string; folderId: string; apiKey: string; appId: string }>('/drive/picker-token'),
    adopt: (fileIds: string[]) =>
      apiFetch<{ copied: number; failed: Array<{ id: string; error: string }> }>('/drive/adopt', {
        method: 'POST',
        body: JSON.stringify({ fileIds }),
      }),
    share: (shared: boolean) =>
      apiFetch<{ shared: boolean }>('/drive/share', { method: 'POST', body: JSON.stringify({ shared }) }),
    disconnect: () => apiFetch<{ ok: boolean }>('/drive/disconnect', { method: 'POST' }),
    connectHref: '/api/drive/connect',
  },
  /** Tidying the Drive folder: preview, then apply, like every bulk write. */
  driveOrganise: {
    preview: () => apiFetch<{ changes: PlannedChange[] }>('/drive/organise'),
    apply: () =>
      apiFetch<{ applied: number; failed: Array<{ name: string; error: string }> }>('/drive/organise', {
        method: 'POST',
      }),
  },
  /** Building the artist library from files in the Drive folder: preview, then apply. */
  driveImport: {
    preview: () => apiFetch<DriveImportPlan>('/drive/import'),
    apply: () => apiFetch<DriveImportResult>('/drive/import', { method: 'POST' }),
  },
  /** Every show from every source, merged. `today` is the viewer's own date. */
  shows: () => apiFetch<ShowsResponse>(`/shows?today=${localToday()}`),
  /** The colour theme, kept with the account. Nothing else about appearance is. */
  appearance: {
    read: () => apiFetch<{ palette: PaletteId | null }>('/appearance'),
    save: (palette: PaletteId | null) =>
      apiFetch<{ palette: PaletteId | null }>('/appearance', { method: 'PUT', body: JSON.stringify({ palette }) }),
  },
  /** Which pages' first-visit lines this account has put away. */
  pageHints: {
    read: () => apiFetch<{ dismissed: HintPage[] }>('/page-hints'),
    dismiss: (page: HintPage) =>
      apiFetch<{ dismissed: HintPage[] }>('/page-hints/dismiss', { method: 'POST', body: JSON.stringify({ page }) }),
  },
  /** What to call this artist. One field, set by them, read by oversight. */
  onboarding: {
    read: () => apiFetch<OnboardingState>('/onboarding'),
    saveGoals: (goals: { goals: GoalId[]; reach: ReachId[]; note: string | null }) =>
      apiFetch<{ goals: Goals | null }>('/onboarding/goals', { method: 'PUT', body: JSON.stringify(goals) }),
    saveProfile: (profile: { region?: RegionId | null; city?: string | null; genres?: GenreId[] }) =>
      apiFetch<{ profile: Profile | null }>('/onboarding/profile', { method: 'PUT', body: JSON.stringify(profile) }),
    hide: () => apiFetch<{ hidden: boolean }>('/onboarding/hide', { method: 'POST' }),
    show: () => apiFetch<{ hidden: boolean }>('/onboarding/show', { method: 'POST' }),
  },
  matching: {
    /** What a new account is shown before it has said anything. Writes nothing. */
    start: () => apiFetch<StartPreview>(`/matching/start?today=${localToday()}`),
    /** Festivals, showcases and grants from the lanes. Each id is checked again on the server. */
    addToList: (ids: number[]) =>
      apiFetch<{ added: number; names: string[] }>(`/matching/start/add?today=${localToday()}`, {
        method: 'POST',
        body: JSON.stringify({ ids }),
      }),
    /** One sync company onto the Sync list, carrying what its own site said. */
    addSync: (id: number) =>
      apiFetch<{ added: boolean; id: number | null; name: string }>(`/matching/start/sync?today=${localToday()}`, {
        method: 'POST',
        body: JSON.stringify({ id }),
      }),
    decline: () => apiFetch<{ ok: boolean }>('/matching/starter/decline', { method: 'POST' }),
    settings: () => apiFetch<{ enabled: boolean }>('/matching/settings'),
    setEnabled: (enabled: boolean) =>
      apiFetch<{ enabled: boolean }>('/matching/settings', { method: 'PUT', body: JSON.stringify({ enabled }) }),
  },
  /** The logged-out landing page. Public routes: no session needed or sent. */
  publicSite: {
    opportunities: () =>
      apiFetch<{ sample: PublicOpportunity[]; asOf: string }>('/public/opportunities'),
    requestInvite: (body: { name: string; email: string; message: string; website?: string }) =>
      apiFetch<{ ok: boolean; message: string }>('/public/invite-requests', { method: 'POST', body: JSON.stringify(body) }),
  },
  stagePlot: {
    read: () => apiFetch<{ plot: StagePlot | null }>('/stage-plot'),
    save: (plot: Omit<StagePlot, 'updatedAt'>) =>
      apiFetch<{ plot: StagePlot | null }>('/stage-plot', { method: 'PUT', body: JSON.stringify(plot) }),
    remove: () => apiFetch<{ plot: null }>('/stage-plot', { method: 'DELETE' }),
  },
  documentReadings: {
    list: () =>
      apiFetch<{ readings: DocumentReading[]; pending: Array<{ assetId: number; label: string; url: string }> }>(
        '/document-readings',
      ),
  },
  feedback: {
    send: (body: { kind: FeedbackKind; message: string; context: FeedbackContext }) =>
      apiFetch<{ ok: boolean }>('/feedback', { method: 'POST', body: JSON.stringify(body) }),
  },
  profile: {
    read: () => apiFetch<{ displayName: string | null }>('/profile'),
    save: (displayName: string | null) =>
      apiFetch<{ displayName: string | null }>('/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName }),
      }),
  },
  overview: () => apiFetch<Overview>('/overview'),
  review: (params?: { filter?: ReviewFilter; limit?: number }) => {
    const qs = params
      ? '?' + new URLSearchParams(
          Object.entries(params).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
        ).toString()
      : ''
    return apiFetch<ReviewQueue>(`/review${qs}`)
  },
  /** Defer an item to a date, or pass `until: null` to bring it back now. */
  snooze: (body: { kind: 'gig' | 'sync'; id: number; until: string | null }) =>
    apiFetch<{ kind: string; id: number; snoozedUntil: string | null }>('/review/snooze', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  gigs: {
    list: (params?: Record<string, string>) => {
      const qs = params ? '?' + new URLSearchParams(params).toString() : ''
      return apiFetch<GigOpportunity[]>(`/gigs${qs}`)
    },
    patch: (id: number, body: Partial<GigOpportunity>) =>
      apiFetch<GigOpportunity>(`/gigs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    delete: (id: number) => apiFetch<{ ok: boolean }>(`/gigs/${id}`, { method: 'DELETE' }),
    // Snooze fields are excluded, not defaulted: nothing can be created
    // already deferred, and a create form should not have to say so.
    create: (body: Omit<GigOpportunity, 'id' | 'discoveredAt' | 'updatedAt' | 'snoozedUntil' | 'snoozedAt'>) =>
      apiFetch<{ id: number }>('/gigs', { method: 'POST', body: JSON.stringify(body) }),
  },
  sync: {
    list: (params?: Record<string, string>) => {
      const qs = params ? '?' + new URLSearchParams(params).toString() : ''
      return apiFetch<SyncTarget[]>(`/sync${qs}`)
    },
    create: (body: Omit<SyncTarget, 'id' | 'discoveredAt' | 'updatedAt' | 'reconciledAt' | 'pitchSent' | 'snoozedUntil' | 'snoozedAt'>) =>
      apiFetch<{ id: number }>('/sync', { method: 'POST', body: JSON.stringify(body) }),
    // `overrideTerms` is the artist's "pitch anyway", which is not a column of
    // the target: see PATCH /api/sync/:id.
    patch: (id: number, body: Partial<SyncTarget> & { overrideTerms?: boolean }) =>
      apiFetch<SyncTarget>(`/sync/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    /** Read the target's own site for its rules about unsolicited pitches. */
    checkTerms: (id: number) => apiFetch<SyncTarget>(`/sync/${id}/check-terms`, { method: 'POST' }),
    delete: (id: number) => apiFetch<{ ok: boolean }>(`/sync/${id}`, { method: 'DELETE' }),
    reconcile: {
      preview: () => apiFetch<ReconcilePreview>('/sync/reconcile'),
      apply: (updates: Array<{ id: number; newStatus?: string; pitchSent?: string; learnFromSent?: boolean }>) =>
        apiFetch<{ applied: number[] }>('/sync/reconcile/apply', { method: 'POST', body: JSON.stringify({ updates }) }),
    },
  },
  promo: {
    list: () => apiFetch<PromoDraft[]>('/promo'),
    patch: (id: number, body: Partial<PromoDraft>) =>
      apiFetch<PromoDraft>(`/promo/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    delete: (id: number) => apiFetch<{ ok: boolean }>(`/promo/${id}`, { method: 'DELETE' }),
  },
  reminders: {
    dismiss: (id: number) =>
      apiFetch<{ id: number }>(`/reminders/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }),
  },
  /** The artist database — see shared/artistAssets.ts. */
  artist: {
    list: (params?: { kind?: string; freshness?: string }) => {
      const qs = new URLSearchParams()
      if (params?.kind) qs.set('kind', params.kind)
      if (params?.freshness) qs.set('freshness', params.freshness)
      return apiFetch<ArtistAssetPage>(`/artist${qs.size ? `?${qs}` : ''}`)
    },
    epk: (audience: EpkAudience) => apiFetch<Epk>(`/artist/epk?audience=${audience}`),
    /**
     * The library cut for the moment a form is open. `today` is the reader's own
     * day, because an entry is overdue on their calendar and the Worker's is UTC.
     */
    answers: (today: string) =>
      apiFetch<AnswersFeed>(`/artist/answers?today=${encodeURIComponent(today)}`),
    create: (body: ArtistAssetInput) =>
      apiFetch<{ id: number }>('/artist', { method: 'POST', body: JSON.stringify(body) }),
    patch: (id: number, body: Partial<ArtistAssetInput>) =>
      apiFetch<ArtistAsset>(`/artist/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    /** Still good: pushes the review date out by the kind's own interval. */
    reviewed: (id: number) => apiFetch<ArtistAsset>(`/artist/${id}/reviewed`, { method: 'POST' }),
    delete: (id: number) => apiFetch<{ ok: boolean }>(`/artist/${id}`, { method: 'DELETE' }),
    /**
     * What the reference documents would add to the library, and then adding
     * it. Two calls rather than one, because a preview you cannot look at
     * before it writes is not a preview.
     */
    sourcePreview: () => apiFetch<SourcePreview>('/artist/source'),
    source: () =>
      apiFetch<SourceResult>('/artist/source', { method: 'POST' }),
  },
  /**
   * The application packet — the form's questions with an answer staged
   * against each. Nothing here submits anything; see shared/application.ts.
   */
  application: {
    get: (gigId: number) => apiFetch<Application>(`/gigs/${gigId}/application`),
    /** Read (or re-read) the form. `url` is remembered on the gig row. */
    prepare: (gigId: number, body: { url?: string } = {}) =>
      apiFetch<ApplicationRead>(`/gigs/${gigId}/application/prepare`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    patchField: (
      gigId: number,
      fieldId: number,
      body: { answer?: string | null; answerState?: string; useAssetId?: number | null },
    ) =>
      apiFetch<Application>(`/gigs/${gigId}/application/fields/${fieldId}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
  },
  /**
   * Replies found in the mailbox. Note what is missing: nothing here changes a
   * gig's status. Accepting a reply records the judgement and remembers the
   * sender; moving the row is `gigs.patch`, which is the one place that owns
   * what a transition means.
   */
  replies: {
    list: (params?: { resolved?: boolean }) =>
      apiFetch<ReplyFeed>(`/replies${params?.resolved ? '?resolved=true' : ''}`),
    scan: () => apiFetch<ReplyScanResult>('/replies/scan', { method: 'POST' }),
    accept: (id: number, body: { gigId?: number; remember?: boolean } = {}) =>
      apiFetch<{ id: number; gigId: number; gigName: string; currentStatus: string; proposedStatus: string | null; remembered: boolean }>(
        `/replies/${id}/accept`,
        { method: 'POST', body: JSON.stringify(body) },
      ),
    dismiss: (id: number) =>
      apiFetch<{ id: number; resolution: string }>(`/replies/${id}/dismiss`, { method: 'POST' }),
    /**
     * The answer to their question, drafted from the artist database.
     * Composed on read, so an entry added since the mail arrived appears
     * without a re-scan. Nothing here sends anything.
     */
    draft: (id: number) => apiFetch<ReplyDraftResponse>(`/replies/${id}/draft`),
  },
  /**
   * Filling the columns migration 0001 added and nobody wrote to. Preview
   * first, then apply — a bulk write you cannot look at is one you find out
   * about afterwards.
   */
  backfill: {
    preview: () => apiFetch<BackfillPlan>('/backfill/notes'),
    apply: () => apiFetch<BackfillResult>('/backfill/notes', { method: 'POST' }),
  },
  /** Where the artist travels from — trip distances are measured from here. */
  travel: {
    home: () => apiFetch<{ home: { place: string } | null }>('/travel/home'),
    setHome: (place: string) =>
      apiFetch<{ home: { place: string } }>('/travel/home', { method: 'PUT', body: JSON.stringify({ place }) }),
    clearHome: () => apiFetch<{ home: null }>('/travel/home', { method: 'DELETE' }),
  },
  referenceDocs: {
    list: () => apiFetch<ReferenceDoc[]>('/reference-docs'),
    create: (body: { id: string; title: string; content: string }) =>
      apiFetch<ReferenceDoc>('/reference-docs', { method: 'POST', body: JSON.stringify(body) }),
    patch: (id: string, body: { title?: string; content?: string }) =>
      apiFetch<ReferenceDoc>(`/reference-docs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    delete: (id: string) => apiFetch<{ ok: boolean }>(`/reference-docs/${id}`, { method: 'DELETE' }),
  },
  health: () => apiFetch<HealthStatus>('/health'),
  /** Google as accounts: one connect for every service, one disconnect per account. */
  google: {
    accounts: () => apiFetch<GoogleAccountList>('/google/accounts'),
    connectHref: '/api/google/connect',
    /** The same consent with Gmail never requested — see GoogleConsentModal. */
    connectWithoutGmailHref: '/api/google/connect?gmail=skip',
    disconnect: (email: string | null) =>
      apiFetch<{ ok: boolean; removed: string[] }>('/google/disconnect', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
  },
  /** Spend each refresh token once and record what Google said. */
  checkCredentials: () =>
    apiFetch<{ credentials: CredentialHealth[] }>('/health/check', { method: 'POST' }),
  tasks: {
    status: () => apiFetch<CalendarGrant>('/tasks/status'),
    connectUrl: '/api/tasks/connect',
    disconnect: () => apiFetch<{ ok: boolean }>('/tasks/disconnect', { method: 'POST' }),
  },

  nudges: {
    get: () => apiFetch<NudgePreferences>('/nudges'),
    patch: (body: Partial<NudgePreferences>) =>
      apiFetch<NudgePreferences>('/nudges', { method: 'PATCH', body: JSON.stringify(body) }),
  },

  calendar: {
    /** A full page load, not a fetch: the browser has to go to Google. */
    connectUrl: '/api/calendar/connect',
    disconnect: () => apiFetch<{ ok: true }>('/calendar/disconnect', { method: 'POST' }),
    primaryConnectUrl: '/api/calendar/connect/primary',
    disconnectPrimary: () =>
      apiFetch<{ ok: true }>('/calendar/disconnect/primary', { method: 'POST' }),
  },
  notifications: {
    list: () => apiFetch<NotificationFeed>('/notifications'),
    /** One page of the timeline. The first (no `before`) also carries the counts. */
    history: (params: { kind?: string | null; before?: string | null }) => {
      const qs = new URLSearchParams()
      if (params.kind) qs.set('kind', params.kind)
      if (params.before) qs.set('before', params.before)
      return apiFetch<HistoryFeed>(`/notifications/history${qs.size ? `?${qs}` : ''}`)
    },
    read: (body: { keys?: string[]; all?: boolean }) =>
      apiFetch<{ readAt: string }>('/notifications/read', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    dismiss: (key: string) =>
      apiFetch<{ dismissed: string }>('/notifications/dismiss', {
        method: 'POST',
        body: JSON.stringify({ key }),
      }),
  },
  digest: {
    preview: () => apiFetch<DigestPreview>('/digest/preview'),
    send: () =>
      apiFetch<{ sent: boolean; reason?: string; to?: string; subject?: string }>('/digest/send', {
        method: 'POST',
      }),
    patch: (
      body: Partial<DigestSettings> & { day?: Weekday; hour?: number; timezone?: string },
    ) =>
      apiFetch<DigestSettings>('/digest/settings', { method: 'PATCH', body: JSON.stringify(body) }),
  },
}

/** One row a notes backfill would touch. See src/routes/backfill.ts. */
export interface BackfillRowPlan {
  table: 'gig' | 'sync'
  id: number
  name: string
  changes: Array<{ column: string; from: string | number | null; to: string | number | null }>
}

export interface BackfillPlan {
  scanned: number
  wouldChange: number
  byColumn: Record<string, number>
  rows: BackfillRowPlan[]
  /** When the one-shot cron run did this, or null if it never has. */
  ranAt: string | null
}

export interface BackfillResult {
  scanned: number
  changed: number
  byColumn: Record<string, number>
}

/** What a new account is shown, and whether they have already answered it. See shared/startLanes.ts. */
export interface StartPreview {
  /** They have already added from it or said not now. */
  answered: boolean
  /** They switched suggestions off. */
  off: boolean
  /** They have a list of their own, so this is not a first visit. */
  established: boolean
  /** Null whenever there is nothing to show: answered, off, or established. */
  lanes: StartLanes | null
}

/** The first-run checklist. See shared/onboarding.ts. */
export interface OnboardingState {
  steps: OnboardingStep[]
  done: number
  total: number
  complete: boolean
  goals: Goals | null
  /** Where they are based and what they play. Null until they have said. */
  profile: Profile | null
  next: Array<{ label: string; href: string }>
  hidden: boolean
  options: {
    goals: ReadonlyArray<{ id: GoalId; label: string }>
    reach: ReadonlyArray<{ id: ReachId; label: string }>
    regions: ReadonlyArray<{ id: RegionId; label: string }>
    genres: ReadonlyArray<{ id: GenreId; label: string }>
    maxGenres: number
  }
}

/** One message in the owner's feedback inbox. */
export interface FeedbackItem {
  id: number
  /** The sender's artist name, or null when they have not given one. */
  from: string | null
  kind: FeedbackKind
  message: string
  /** Null only if the stored context could not be read back. */
  context: FeedbackContext | null
  createdAt: string
  readAt: string | null
}

/** A request for an invitation, from the landing page. */
export interface InviteRequestItem {
  id: number
  name: string
  email: string
  message: string
  status: InviteRequestStatus
  createdAt: string
  handledAt: string | null
}

export type SourceStateId = 'off' | 'never' | 'working' | 'overdue' | 'stale' | 'empty' | 'refused' | 'unreachable'

/** A page Scout reads for calls, as the owner's panel shows it. */
export interface CatalogSourceItem {
  id: number
  label: string
  kind: 'feed' | 'calendar' | 'page'
  url: string
  enabled: boolean
  /** How often it is read, in hours: one of `SOURCE_CADENCES`. */
  cadenceHours: number
  addedBy: string
  lastOkAt: string | null
  lastFetchedAt: string | null
  nextDueAt: string | null
  itemCount: number | null
  newestItemAt: string | null
  state: SourceStateId
  /** A sentence: what the last read says about it. */
  note: string
  counts: { calls: number; unclear: number; past: number; ignored: number }
}

export interface AdminBadges {
  feedbackUnread: number
  requestsOpen: number
  sourcesFailing: number
}

export interface CatalogSources {
  lastPoll: { at: string; polled: number; ok: number; failed: number; added: number } | null
  /** What the cron can read in a day, whatever the frequencies chosen ask for. */
  capacityPerDay: number
  items: CatalogSourceItem[]
}

export type CandidateView = 'calls' | 'unclear' | 'ignored' | 'past'

export interface CatalogCandidateItem {
  id: number
  title: string
  url: string | null
  verdict: 'opportunity' | 'unclear' | 'not_opportunity'
  category: string | null
  kind: string | null
  /** The sentence that decided the verdict. */
  reason: string
  deadline: string | null
  deadlineNote: string | null
  placeText: string | null
  opportunityId: number | null
  promoteNote: string | null
  publishedAt: string | null
  firstSeenAt: string
  source: string
}

export interface CatalogPollReport {
  polled: number
  ok: number
  failed: number
  added: number
  results: Array<{ source: string; ok: boolean; items: number; added: number; note: string }>
}

/** A catalog entry as the admin listings panel shows it. */
export interface ListingItem {
  id: number
  category: string
  name: string
  organizer: string | null
  url: string | null
  deadline: string | null
  location: string | null
  public: boolean
  firstSeenAt: string
}
