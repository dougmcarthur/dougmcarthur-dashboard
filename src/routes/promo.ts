import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { eq, desc } from 'drizzle-orm'
import { getDb } from '../db'
import { promoDrafts } from '../db/schema'
import { scoped, withTenant } from '../db/scope'
import { tenantOf, type AppEnv } from '../context'
import { agentWrite } from '../lib/agentWrites'
import { PROMO_CHANNEL_IDS } from '../../shared/promoChannels'
import {
  REJECT_NOTE_MAX,
  REJECT_REASON_IDS,
  canReject,
  formatRejectReasons,
  trackEdit,
} from '../../shared/promoFeedback'

const promo = new Hono<AppEnv>()

const PromoInsertSchema = z.object({
  month: z.string().min(1),
  title: z.string().min(1),
  content: z.string().min(1),
  status: z.string().optional(),
  // Closed on write; null clears it. A draft with none is a draft from before channels.
  channel: z.enum(PROMO_CHANNEL_IDS).nullable().optional(),
})

/**
 * What the artist can say about a draft after it is written. Not on the POST: a
 * draft is born with neither an edit nor a reason, and the agent's own schema
 * (`AgentPromoSchema`) is strict about its fields.
 */
const PromoPatchSchema = PromoInsertSchema.partial().extend({
  rejectReasons: z.array(z.enum(REJECT_REASON_IDS)).max(REJECT_REASON_IDS.length).optional(),
  rejectNote: z.string().max(REJECT_NOTE_MAX).nullable().optional(),
})

promo.get('/', async (c) => {
  const db = getDb(c.env.DB)
  const tenant = tenantOf(c)
  const rows = await db
    .select()
    .from(promoDrafts)
    .where(scoped(promoDrafts, tenant))
    .orderBy(desc(promoDrafts.createdAt))
  return c.json(rows)
})

promo.post('/', agentWrite('promo'), zValidator('json', PromoInsertSchema), async (c) => {
  const db = getDb(c.env.DB)
  const b = c.req.valid('json')
  const ts = new Date().toISOString()

  const result = await db.insert(promoDrafts).values(withTenant(tenantOf(c), {
    month: b.month,
    title: b.title,
    content: b.content,
    status: b.status ?? 'draft',
    channel: b.channel ?? null,
    createdAt: ts,
  })).returning({ id: promoDrafts.id })

  return c.json({ id: result[0].id }, 201)
})

promo.patch('/:id', zValidator('json', PromoPatchSchema), async (c) => {
  const db = getDb(c.env.DB)
  const id = Number(c.req.param('id'))
  const { rejectReasons, rejectNote, ...b } = c.req.valid('json')

  const tenant = tenantOf(c)
  const where = scoped(promoDrafts, tenant, eq(promoDrafts.id, id))

  const row = await db.select().from(promoDrafts).where(where).get()
  // Somebody else's row answers 404, which is also what a row that does not
  // exist answers — the two are the same fact from here.
  if (!row) return c.json({ error: 'not found' }, 404)

  const set: Partial<typeof promoDrafts.$inferInsert> = { ...b }

  // An edit keeps the text the agent first wrote beside the new one, so what the
  // artist changed is still there for the next run to read.
  if (b.content !== undefined && b.content !== row.content) {
    Object.assign(set, trackEdit(row, b.content, new Date().toISOString()))
  }

  // Turning a draft down is a move the screen only offers while it is waiting on
  // the artist; a posted one is not a miss. And a reason means something only on
  // a rejected draft, so leaving that state takes the reasons with it.
  const next = b.status ?? row.status
  if (b.status === 'rejected' && row.status !== 'rejected' && !canReject(row.status)) {
    return c.json({ error: `A ${row.status} draft cannot be rejected.` }, 409)
  }
  if (b.status !== undefined && b.status !== 'rejected') {
    set.rejectReasons = null
    set.rejectNote = null
  }
  if (rejectReasons !== undefined || rejectNote !== undefined) {
    if (next !== 'rejected') {
      return c.json({ error: 'Only a rejected draft carries a reason.' }, 409)
    }
    if (rejectReasons !== undefined) set.rejectReasons = formatRejectReasons(rejectReasons)
    if (rejectNote !== undefined) set.rejectNote = rejectNote?.trim() || null
  }

  if (Object.keys(set).length > 0) await db.update(promoDrafts).set(set).where(where)

  return c.json(await db.select().from(promoDrafts).where(where).get())
})

promo.delete('/:id', async (c) => {
  const db = getDb(c.env.DB)
  await db
    .delete(promoDrafts)
    .where(scoped(promoDrafts, tenantOf(c), eq(promoDrafts.id, Number(c.req.param('id')))))
  return c.json({ ok: true })
})

export default promo
