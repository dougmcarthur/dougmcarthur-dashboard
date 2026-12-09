/**
 * What the promo check-in may read of the artist's library.
 *
 * The agent writes posts for strangers to read, so the rule is the one a share
 * link already follows (`buildPublicEpk`): only what the artist has confirmed,
 * and only what is meant for the public. This module narrows that for a writer
 * and never widens it. It adds two things a page does not need:
 *
 * - **A figure past its review date is not offered.** A public page can show an
 *   overdue bio, which was claimed once and is still the artist's. A follower
 *   count that was right in the spring is a wrong sentence in a caption, and
 *   nobody reads it twice before posting. It is named in `leftOut` so the
 *   report can say so.
 * - **An unreviewed entry is named, not offered.** It is a suggestion lifted
 *   from a document or a profile, so it stays out of a post, but the artist
 *   will want to hear that a link they never confirmed is the reason a post
 *   has a gap in it.
 *
 * Documents are left out whole (a stage plot is not promotion), as is anything
 * private. Pure, like everything in shared/: `today` is an argument.
 */

import { assetHealth, type ArtistAsset } from './artistAssets'
import { buildPublicEpk, type PublicItem } from './publicEpk'

/** The one allow-listed fact that is a number, and so is only as true as its date. */
const PERISHABLE_FACTS = new Set(['streaming_stats'])

export interface LibraryItem {
  label: string
  value: string
  /** A bio's length name, or a release date. */
  variant: string | null
  /** A photo's credit line, which a caption should carry. */
  credit: string | null
  /** When the artist last confirmed it. */
  asOf: string
}

export interface LibraryLeftOut {
  label: string
  reason: string
}

export interface PromoLibrary {
  name: string | null
  bios: LibraryItem[]
  taglines: LibraryItem[]
  /** Genre, hometown, press quotes, career highlights and the like. */
  facts: LibraryItem[]
  videos: LibraryItem[]
  audio: LibraryItem[]
  photos: LibraryItem[]
  /** Streaming profiles, socials, a website: where a post sends people. */
  links: LibraryItem[]
  leftOut: LibraryLeftOut[]
}

export const LEFT_OUT_REASONS = {
  unreviewed: 'Nobody has confirmed this yet, so it is a suggestion and not something to state.',
  overdueFigure: 'A figure past its review date, so it may be out of date.',
} as const

function plain(item: PublicItem): LibraryItem {
  return { label: item.label, value: item.value, variant: item.variant, credit: item.credit, asOf: item.asOf }
}

export function buildPromoLibrary(
  assets: ArtistAsset[],
  options: { name: string | null; today: string },
): PromoLibrary {
  // A figure past its review date comes off before the cut is made, so nothing
  // downstream can put it back.
  const stale = assets.filter(
    (a) =>
      !a.archived &&
      (a.value ?? '').trim() !== '' &&
      PERISHABLE_FACTS.has(a.questionKind ?? '') &&
      assetHealth(a, options.today).freshness === 'overdue',
  )
  const staleIds = new Set(stale.map((a) => a.id))

  // 'festival' is the widest cut that still carries the facts (press quotes,
  // career highlights, streaming figures) and the audio; documents are not read.
  const epk = buildPublicEpk(
    assets.filter((a) => !staleIds.has(a.id)),
    { audience: 'festival', today: options.today },
  )

  const leftOut: LibraryLeftOut[] = stale.map((a) => ({ label: a.label, reason: LEFT_OUT_REASONS.overdueFigure }))
  for (const w of epk.withheld) {
    if (w.reason === 'unreviewed' && w.kind !== 'document') {
      leftOut.push({ label: w.label, reason: LEFT_OUT_REASONS.unreviewed })
    }
  }

  return {
    name: options.name,
    bios: epk.bios.map(plain),
    taglines: epk.taglines.map(plain),
    facts: epk.facts.map(plain),
    videos: epk.videos.map(plain),
    audio: epk.audio.map(plain),
    photos: epk.photos.map(plain),
    links: epk.links.map(plain),
    leftOut,
  }
}
