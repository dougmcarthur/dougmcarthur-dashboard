import { afterEach, describe, it, expect, vi } from 'vitest'
import { checkEnrolmentCode, issueEnrolmentCode, spendEnrolmentCode, codesIssuedToday, pruneAuth } from '../src/lib/auth'
import { ENROLMENT_CODE_DAILY_LIMIT, ENROLMENT_CODE_MAX_ATTEMPTS, isoAfter } from '../shared/auth'
import { app } from '../src/index'
import { sqliteD1 } from './support/sqliteD1'
import type { Env } from '../src/types'

const TODAY = new Date('2026-03-01T12:00:00.000Z')

// Only the ceremony's cryptography: the route around it is what is under test.
vi.mock('@simplewebauthn/server', async (original) => ({
  ...(await original<typeof import('@simplewebauthn/server')>()),
  verifyRegistrationResponse: async () => ({
    verified: true,
    registrationInfo: {
      credential: { id: 'new-key', publicKey: new Uint8Array([1]), counter: 0 },
      credentialDeviceType: 'singleDevice',
      credentialBackedUp: false,
    },
  }),
}))

afterEach(() => vi.useRealTimers())

const post = (path: string, body: unknown, env: unknown) =>
  app.request(
    `https://scout.test/api/auth/${path}`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    env as never,
  )

function setup() {
  const { d1, db } = sqliteD1()
  const env = { DB: d1, DASHBOARD_URL: 'https://scout.test', AUTH_EMAIL: 'o@example.com' } as unknown as Env
  const { id } = db.prepare("select id from users where role='owner'").get() as { id: string }
  return { env, db, userId: id }
}

describe('a setup code cannot be guessed at in bulk', () => {
  it('evaluates only the allowed guesses when they arrive together', async () => {
    const { env, db, userId } = setup()
    await issueEnrolmentCode(env, { userId, now: TODAY })
    const results = await Promise.all(
      Array.from({ length: 50 }, () => checkEnrolmentCode(env, userId, 'wrong', TODAY)),
    )
    const evaluated = results.filter((r) => !r.ok && r.reason === 'wrong').length
    expect(evaluated).toBeLessThan(ENROLMENT_CODE_MAX_ATTEMPTS)
    expect(db.prepare('select attempts from auth_enrolment_codes').get()).toMatchObject({
      attempts: ENROLMENT_CODE_MAX_ATTEMPTS,
    })
  })

  it('does not charge a right code, which is checked twice, and spends it once', async () => {
    const { env, userId } = setup()
    const { id, code } = await issueEnrolmentCode(env, { userId, now: TODAY })
    for (let i = 0; i < ENROLMENT_CODE_MAX_ATTEMPTS + 2; i++) {
      expect((await checkEnrolmentCode(env, userId, code, TODAY)).ok).toBe(true)
    }
    const spent = await Promise.all([spendEnrolmentCode(env, id, TODAY), spendEnrolmentCode(env, id, TODAY)])
    expect(spent.sort()).toEqual([false, true])
  })

  it('counts a day of codes, through housekeeping', async () => {
    const { env, userId } = setup()
    for (let i = 0; i < ENROLMENT_CODE_DAILY_LIMIT; i++) {
      await issueEnrolmentCode(env, { userId, now: new Date(isoAfter(TODAY, i * 60_000)) })
    }
    const later = new Date(isoAfter(TODAY, 3_600_000))
    await pruneAuth(env, later)
    expect(await codesIssuedToday(env, userId, later)).toBe(ENROLMENT_CODE_DAILY_LIMIT)
    expect(await codesIssuedToday(env, userId, new Date(isoAfter(TODAY, 2 * 86_400_000)))).toBe(0)
  })

  it('stops sending once the day is used up, without saying so', async () => {
    vi.useFakeTimers({ now: TODAY, toFake: ['Date'] })
    const { env, db, userId } = setup()
    for (let i = 0; i < ENROLMENT_CODE_DAILY_LIMIT; i++) {
      await issueEnrolmentCode(env, { userId, now: new Date(isoAfter(TODAY, -(i + 2) * 60_000)) })
    }
    const sent: unknown[] = []
    const mailing = { ...env, EMAIL: { send: async (m: unknown) => void sent.push(m) } }
    const res = await post('enrol/request', { email: 'o@example.com' }, mailing)
    expect(res.status).toBe(200)
    expect(sent).toHaveLength(0)
    expect(db.prepare('select count(*) as n from auth_enrolment_codes').get()).toMatchObject({ n: ENROLMENT_CODE_DAILY_LIMIT })
  })
})

describe('a new passkey', () => {
  it('is emailed to the account it was added to', async () => {
    vi.useFakeTimers({ now: TODAY, toFake: ['Date'] })
    const { env, userId } = setup()
    const { code } = await issueEnrolmentCode(env, { userId, now: TODAY })
    const sent: Array<{ to: unknown; subject: string }> = []
    const mailing = {
      ...env,
      MAIL_POSTAL_ADDRESS: 'PO Box 1',
      EMAIL: { send: async (m: (typeof sent)[number]) => void sent.push(m) },
    }
    const auth = { code, email: 'o@example.com' }
    const { ceremony } = (await (await post('register/options', auth, mailing)).json()) as { ceremony: string }
    const res = await post('register/verify', { ...auth, ceremony, response: {} }, mailing)
    expect(res.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0].subject).toContain('A passkey was added')
    expect(JSON.stringify(sent[0].to)).toContain('o@example.com')
  })
})
