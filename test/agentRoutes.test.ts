import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGENT_ROUTES, agentMayCall } from '../shared/agentRoutes'
import {
  DEFAULT_BASE_URL,
  createGig,
  createPromoDraft,
  createSyncTarget,
  listArtistLibrary,
  listGigs,
  listPromoDrafts,
  listReferenceDocs,
  listShows,
  listSyncTargets,
  logRun,
  resolveBaseUrl,
  fileDocumentReading,
  listDocumentsToRead,
  type ApiConfig,
} from '../scripts/agents/api'
import { TOOL_SPECS, fieldLines, inputProblem } from '../scripts/agents/tools'

/**
 * An issued agent token reaches the routes in shared/agentRoutes.ts and nothing else.
 *
 * The routines that hold one are Claude Code sessions with a shell, and the
 * proxy attaches their credential to any request for the host — so the list in
 * shared/agentRoutes.ts, not the tool list, is what stands between a festival
 * page and `DELETE /api/gigs/12`.
 */
describe('what an issued agent token may call', () => {
  it('admits the research routes, with or without a trailing slash', () => {
    for (const route of AGENT_ROUTES) {
      expect(agentMayCall(route.method, route.path), `${route.method} ${route.path}`).toBe(true)
      expect(agentMayCall(route.method.toLowerCase(), `${route.path}/`)).toBe(true)
    }
  })

  it('refuses anything that edits, deletes, or reaches past a listed path', () => {
    const refused: Array<[string, string]> = [
      ['DELETE', '/api/gigs/12'],
      ['PATCH', '/api/gigs/12'],
      ['GET', '/api/gigs/12'],
      ['PUT', '/api/gigs'],
      ['POST', '/api/gigs/12/application'],
      ['POST', '/api/sync/reconcile'],
      ['DELETE', '/api/sync/3'],
      // The promo list is exact-path: reading drafts is not editing or removing them.
      ['PATCH', '/api/promo/3'],
      ['DELETE', '/api/promo/3'],
      ['GET', '/api/promo/3'],
      // The show list is a read. The Bandsintown key lives behind the connectors
      // route, which is the artist's alone.
      ['POST', '/api/shows'],
      ['GET', '/api/shows/1'],
      ['GET', '/api/connectors'],
      ['PUT', '/api/connectors/bandsintown'],
      ['GET', '/api/task-runs'],
      ['GET', '/api/agent-tokens'],
      ['POST', '/api/agent-tokens'],
      ['GET', '/api/artist'],
      // Only the library's public cut is a read; the rest of it holds contact
      // details, fees and paperwork.
      ['GET', '/api/artist/epk'],
      ['GET', '/api/artist/library/1'],
      ['POST', '/api/artist/library'],
      ['POST', '/api/backfill/notes'],
      ['GET', '/api/admin/artists'],
      ['GET', '/api/document-readings'],
      ['POST', '/api/document-readings/pending'],
      ['GET', '/api//gigs'],
    ]
    for (const [method, path] of refused) {
      expect(agentMayCall(method, path), `${method} ${path}`).toBe(false)
    }
  })

  it('is applied by the middleware to every agent, with no exemption', () => {
    // Source-level beside the behavioural test in routes.test.ts, because what
    // must not come back is the carve-out: it used to read
    // `agent.tokenId !== null && …`, which let the shared API_TOKEN past the
    // limit. There is no unlimited bearer now.
    const src = readFileSync(fileURLToPath(new URL('../src/index.ts', import.meta.url)), 'utf8')
    expect(src).toMatch(/if \(!agentMayCall\(c\.req\.method, path\)\)/)
    expect(src).not.toMatch(/tokenId !== null/)
  })

  it('reads no shared API_TOKEN anywhere in the Worker', () => {
    // Retired: a secret with no tenant, no route limit and no way to revoke it
    // short of a redeploy. A read of it coming back is the credential coming
    // back, whatever the comment beside it says.
    const offenders = (function walk(dir: string): string[] {
      return readdirSync(dir).flatMap((name) => {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) return walk(p)
        return p.endsWith('.ts') && /env\.API_TOKEN\b|\bAPI_TOKEN\?\s*:/.test(readFileSync(p, 'utf8')) ? [p] : []
      })
    })('src')
    expect(offenders).toEqual([])
  })
})

describe('the agent runners ask only for what the Worker allows', () => {
  afterEach(() => vi.unstubAllGlobals())

  function recordRequests() {
    const seen: Array<{ method: string; path: string; headers: Record<string, string> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        const path = new URL(url).pathname
        seen.push({ method, path, headers: (init?.headers ?? {}) as Record<string, string> })
        // The show list is an object, not a list of rows.
        const body = method === 'POST' ? { id: 1 } : path === '/api/shows' ? { upcoming: [], past: [], sources: [] } : []
        return new Response(JSON.stringify(body), { status: 200 })
      }),
    )
    return seen
  }

  it('makes no request an issued token would be refused', async () => {
    const seen = recordRequests()
    const cfg: ApiConfig = { baseUrl: 'https://scout.test', token: 't', apply: true }
    vi.spyOn(console, 'log').mockImplementation(() => {})

    await listReferenceDocs(cfg)
    await listGigs(cfg)
    await listSyncTargets(cfg)
    await listPromoDrafts(cfg)
    await listShows(cfg)
    await listArtistLibrary(cfg)
    await createGig(cfg, { name: 'x' })
    await createSyncTarget(cfg, { name: 'x' })
    await createPromoDraft(cfg, { title: 'x' })
    await logRun(cfg, { taskId: 'gig-festival-scan', status: 'ok', summary: 's', itemsAdded: 0 })
    await listDocumentsToRead(cfg).catch(() => {})
    await fileDocumentReading(cfg, { assetId: 1, url: 'https://x.test/plot.pdf', text: 't' })

    expect(seen).toHaveLength(12)
    for (const { method, path } of seen) expect(agentMayCall(method, path), `${method} ${path}`).toBe(true)
  })

  it('sends no Authorization header when it holds no token', async () => {
    // In a routine the proxy adds the credential. `Bearer ` with nothing after
    // it would be a header the Worker refuses, sitting where that one goes.
    const seen = recordRequests()
    await listGigs({ baseUrl: 'https://scout.test', token: '', apply: false })
    expect(seen[0].headers).not.toHaveProperty('Authorization')
  })

  it('falls back to production when SCOUT_API_URL is empty, not only when it is missing', () => {
    expect(resolveBaseUrl('')).toBe(DEFAULT_BASE_URL)
    expect(resolveBaseUrl(undefined)).toBe(DEFAULT_BASE_URL)
    expect(resolveBaseUrl('https://scout.test/')).toBe('https://scout.test')
  })
})

describe('tool input, checked before a command line sends it', () => {
  const gig = TOOL_SPECS.create_gig_opportunity

  it('accepts an input that fits', () => {
    expect(inputProblem(gig, { name: 'Folk Fest', type: 'festival', fitRationale: 'Fits.', paid: false })).toBeNull()
    expect(inputProblem(TOOL_SPECS.list_existing_gigs, {})).toBeNull()
  })

  it('names the field it does not know, and the ones it does', () => {
    const problem = inputProblem(gig, { name: 'x', type: 'festival', fitRationale: 'y', status: 'invited' })
    expect(problem).toContain('"status"')
    expect(problem).toContain('fitRationale')
  })

  it('says what is missing', () => {
    expect(inputProblem(gig, { name: 'x' })).toContain('type, fitRationale')
  })

  it('refuses the wrong type, including null', () => {
    expect(inputProblem(gig, { name: 'x', type: 'festival', fitRationale: 'y', paid: 'yes' })).toContain('paid')
    expect(inputProblem(gig, { name: 'x', type: 'festival', fitRationale: 'y', url: null })).toContain('null')
  })

  it('refuses something that is not an object', () => {
    expect(inputProblem(gig, ['x'])).toContain('one JSON object')
  })
})

/**
 * A routine learns a tool from `cli.ts help`, not from the schema run.ts sends,
 * so a field description that help drops is one no routine ever reads.
 */
describe('help carries every field description', () => {
  it('prints each description beside its field', () => {
    for (const spec of Object.values(TOOL_SPECS)) {
      const lines = fieldLines(spec)
      for (const [field, def] of Object.entries(spec.inputSchema.properties)) {
        const line = lines.find((l) => l.startsWith(`${field}?:`) || l.startsWith(`${field}:`))
        expect(line, `${spec.name}.${field}`).toBeDefined()
        if ('description' in def && def.description) expect(line).toContain(def.description)
      }
    }
  })

  it('marks optional fields and leaves required ones bare', () => {
    const lines = fieldLines(TOOL_SPECS.create_gig_opportunity)
    expect(lines).toContain('name: string — The festival, venue or programme name')
    expect(lines).toContain('organizer?: string')
    expect(lines.find((l) => l.startsWith('country?:'))).toContain('CA, US')
  })
})

/**
 * The Settings card, read off the source.
 *
 * The token is a credential that writes to the account, so the rules are the
 * invitation's: the list never carries it, issuing and revoking go through the
 * passkey, and the issued value stays in the card's own state rather than the
 * query cache, where every later render of the list could reach it.
 */
describe('the agent token card', () => {
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const read = (rel: string) =>
    strip(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'))
  const card = read('../frontend/src/components/AgentTokensCard.tsx')
  const route = read('../src/routes/agentTokens.ts')

  it('never gets a token from the list route', () => {
    const list = route.slice(route.indexOf("tokens.get('/'"), route.indexOf("tokens.post('/'"))
    expect(list).not.toMatch(/\btoken\b|tokenHash/)
  })

  it('asks for the passkey on both writes', () => {
    expect(card).toContain('withConfirmation(() => api.agentTokens.issue(')
    expect(card).toContain('withConfirmation(() => api.agentTokens.revoke(')
  })

  it('keeps the issued token out of the query cache', () => {
    expect(card).not.toMatch(/setQueryData/)
  })

  it('says a failed read failed, before it can say there are none', () => {
    // An empty list because the request failed rendered "None issued".
    const failed = card.indexOf('tokens.isError')
    const none = card.indexOf('None issued')
    expect(failed, 'the card never checks whether the list loaded').toBeGreaterThan(-1)
    expect(failed).toBeLessThan(none)
  })

  it('cannot issue a second token over one still on screen', () => {
    // It is shown once, so replacing it before it was copied lost it for good.
    expect(card).toMatch(/\{!issued && \(\s*<form/)
  })
})
