/**
 * What the artist did with a promo draft, kept so the next one can be better.
 *
 * The agent that writes the drafts only ever learned from the ones the artist
 * liked. Two signals were thrown away: an edit (the text was overwritten, so
 * what the artist changed was gone) and a "no" (the only way to say it was to
 * delete the row, which erased the evidence). Both are kept here.
 *
 * - **An edit** keeps the text the agent first wrote beside the text the artist
 *   settled on (`original_content`). That pair is the closest account there is
 *   of the gap between how the agent writes and how the artist does.
 * - **A rejection** is a status, with optional reasons from a closed list and a
 *   note in the artist's own words. The reasons are a closed list because an
 *   agent can act on "reads choppy" and cannot act on a click.
 *
 * Pure: no clock, no database. The Worker passes `now`.
 */

export interface RejectReason {
  id: string
  /** What the chip says, and what the agent reads. */
  label: string
}

/**
 * Five, because a list of reasons past that stops being a quick tap. Each is a
 * thing this agent has actually got wrong: copy that is not the artist's
 * voice, a run of fragments, a post that goes on, a fact that is not so, and a
 * subject that was never worth a post. Anything else goes in the note.
 */
export const REJECT_REASONS = [
  { id: 'off_voice', label: "Doesn't sound like me" },
  { id: 'choppy', label: 'Reads choppy' },
  { id: 'too_long', label: 'Too long' },
  { id: 'wrong_facts', label: 'Gets something wrong' },
  { id: 'off_topic', label: 'Not worth posting' },
] as const satisfies readonly RejectReason[]

export type RejectReasonId = (typeof REJECT_REASONS)[number]['id']

/** For `z.enum`, which wants a non-empty tuple of literals. */
export const REJECT_REASON_IDS = REJECT_REASONS.map((r) => r.id) as [RejectReasonId, ...RejectReasonId[]]

/** A note is a sentence or two, not an essay. */
export const REJECT_NOTE_MAX = 500

const LABELS: Record<string, string> = Object.fromEntries(REJECT_REASONS.map((r) => [r.id, r.label]))

/** The chip's words for a reason id, or null for one this list has never held. */
export function rejectReasonLabel(id: string): string | null {
  return LABELS[id] ?? null
}

/**
 * The reasons stored on a row, as ids in the list's own order.
 *
 * The column is comma-separated ids. A value this list does not hold is
 * dropped rather than shown, and a repeat counts once, so a row written by a
 * later version of the list still reads cleanly here.
 */
export function parseRejectReasons(stored: string | null | undefined): RejectReasonId[] {
  if (!stored) return []
  const held = new Set(stored.split(',').map((s) => s.trim()))
  return REJECT_REASONS.filter((r) => held.has(r.id)).map((r) => r.id)
}

/** The stored form of a choice of reasons: null when none are chosen. */
export function formatRejectReasons(ids: readonly string[]): string | null {
  const held = new Set(ids)
  const kept = REJECT_REASONS.filter((r) => held.has(r.id)).map((r) => r.id)
  return kept.length ? kept.join(',') : null
}

/**
 * A draft can be turned down while it is waiting on the artist. A posted one
 * cannot: it went out, and calling it a miss would teach the agent that the
 * posts the artist actually used were the bad ones. The Promo screen offers the
 * move from this and the Worker refuses it from this, so neither can drift.
 */
export function canReject(status: string | null | undefined): boolean {
  return status === 'draft' || status === 'approved' || status == null
}

/** Line endings and the space around a draft are not an edit. */
function same(a: string, b: string): boolean {
  const flat = (s: string) => s.replace(/\r\n/g, '\n').trim()
  return flat(a) === flat(b)
}

/**
 * What to store as the original and the edit time when `next` replaces the
 * row's text.
 *
 * The original is the first text the agent wrote, and it stays that however
 * many times the artist edits, because "what the agent wrote" is one fact and
 * each later edit only moves the other half of the pair. Putting the text back
 * as it was is no edit at all, so both go back to null rather than leaving a
 * pair of identical strings that says "edited" over nothing.
 */
export function trackEdit(
  row: { content: string; originalContent?: string | null },
  next: string,
  now: string,
): { originalContent: string | null; editedAt: string | null } {
  const first = row.originalContent ?? row.content
  if (same(next, first)) return { originalContent: null, editedAt: null }
  return { originalContent: first, editedAt: now }
}

/** Whether the artist has changed the text from what was first written. */
export function wasEdited(row: { originalContent?: string | null; content: string }): boolean {
  return !!row.originalContent && !same(row.originalContent, row.content)
}
