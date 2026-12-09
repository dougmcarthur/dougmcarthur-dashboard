/**
 * Where a promo draft will be posted.
 *
 * One draft is written for one channel, because a caption, a Facebook post and a
 * newsletter email about the same show are different pieces of writing, and the
 * artist copies each to a different place. The list is closed on write (the
 * Worker refuses a channel it does not know) and open on read: a stored value
 * this list lacks is humanised and shown, never dropped.
 *
 * `website` is a post on the artist's own site that is also sent out as the
 * newsletter email, so it is written to be read as an email too.
 *
 * `limit` is the platform's own ceiling on the text, or null where there is no
 * practical one. A missing channel (a draft from before the column) has no
 * limit: nothing is guessed for it.
 */

import { humanise } from './humanise'

export const PROMO_CHANNELS = [
  { id: 'instagram', label: 'Instagram', limit: 2200 },
  { id: 'facebook', label: 'Facebook', limit: null },
  { id: 'website', label: 'Website post', limit: null },
] as const

export type PromoChannel = (typeof PROMO_CHANNELS)[number]['id']

/** The ids as a non-empty tuple, which is the shape `z.enum` wants. */
export const PROMO_CHANNEL_IDS = PROMO_CHANNELS.map((c) => c.id) as [PromoChannel, ...PromoChannel[]]

export function isPromoChannel(value: unknown): value is PromoChannel {
  return typeof value === 'string' && (PROMO_CHANNEL_IDS as string[]).includes(value)
}

/** A channel's name for a person, or null when the draft has none. */
export function channelLabel(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw.trim() === '') return null
  return PROMO_CHANNELS.find((c) => c.id === raw)?.label ?? humanise(raw)
}

/** The most characters the channel takes, or null for none or an unknown channel. */
export function channelLimit(raw: string | null | undefined): number | null {
  return PROMO_CHANNELS.find((c) => c.id === raw)?.limit ?? null
}
