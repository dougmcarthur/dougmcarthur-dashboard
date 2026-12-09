import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  PROMO_FULL_CHARS,
  PROMO_FULL_PER_CHANNEL,
  PROMO_NOTE_CHARS,
  PROMO_OPENING_CHARS,
  PROMO_REJECTED_DETAILS,
  RECENT_SHOW_DAYS,
  listGigs,
  listPromoDrafts,
  listShows,
  type ApiConfig,
} from '../scripts/agents/api'
import { REJECT_REASONS } from '../shared/promoFeedback'
import type { MergedShow } from '../shared/showMerge'
import { TOOLS_BY_AGENT, TOOL_SPECS, type ToolName } from '../scripts/agents/tools'

/**
 * What the monthly promo check-in is shown.
 *
 * The prompt asks it to write about an upcoming show and not to repeat itself.
 * Neither was possible while the lists it read carried no show date and nothing
 * of its own earlier drafts, and a prompt that asks for what the tools cannot
 * give is the kind of gap nobody sees, because the agent answers anyway.
 */

const cfg: ApiConfig = { baseUrl: 'https://scout.test', token: 't', apply: false }

function serve(body: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })))
}

afterEach(() => vi.unstubAllGlobals())

describe('the gig list the check-in reads', () => {
  it('carries show dates and place on a gig that has them', async () => {
    serve([
      {
        id: 1, name: 'Folk Fest', url: 'https://folk.example', status: 'booked', deadline: null,
        performanceStart: '2026-11-14', performanceEnd: '2026-11-15', location: 'Lac du Bonnet, MB',
        fitNotes: 'A long paragraph the agent wrote itself.',
      },
    ])
    const [gig] = await listGigs(cfg)
    expect(gig).toMatchObject({ performanceStart: '2026-11-14', performanceEnd: '2026-11-15', location: 'Lac du Bonnet, MB', status: 'booked' })
    expect(gig).not.toHaveProperty('fitNotes')
  })

  it('keeps a gig with no show dates the size it was', async () => {
    // A lead, an application: what the research agents need is that it exists.
    serve([
      { id: 2, name: 'Grant', url: null, status: 'applied', deadline: '2026-12-01', performanceStart: null, performanceEnd: null, location: 'Winnipeg, MB' },
      { id: 3, name: 'Blank', url: null, status: 'new', deadline: null, performanceStart: '  ', location: 'Brandon, MB' },
    ])
    for (const gig of await listGigs(cfg)) {
      expect(Object.keys(gig).sort()).toEqual(['deadline', 'id', 'name', 'status', 'url'])
    }
  })

  it('says the dates are unsettled by leaving status beside them, not by dropping them', async () => {
    serve([{ id: 4, name: 'Maybe Fest', url: null, status: 'applied', deadline: null, performanceStart: '2026-12-05', performanceEnd: null, location: null }])
    const [gig] = await listGigs(cfg)
    expect(gig.status).toBe('applied')
    expect(gig.performanceStart).toBe('2026-12-05')
    expect(gig.performanceEnd).toBeNull()
  })
})

describe('the promo draft list the check-in reads', () => {
  it('gives id, month, title, channel, status, date and the opening of the copy, and not the copy of a draft nobody touched', async () => {
    const long = 'Word '.repeat(80)
    serve([{ id: 9, month: '2026-10', title: 'New single', content: long, status: 'draft', createdAt: '2026-10-01T13:00:00.000Z', tenantId: 'tnt_0001' }])
    const [draft] = await listPromoDrafts(cfg)
    expect(Object.keys(draft).sort()).toEqual(['channel', 'createdAt', 'id', 'month', 'opening', 'status', 'title'])
    expect(draft.opening.length).toBeLessThanOrEqual(PROMO_OPENING_CHARS + 3)
    expect(draft.opening.endsWith('...')).toBe(true)
  })

  it('also gives the whole text of one the artist approved or posted, line breaks kept', async () => {
    const body = 'First line of the post.\n\nSecond paragraph, as they let it stand.'
    serve([
      { id: 3, month: '2026-10', title: 'Posted', content: body, status: 'published', createdAt: null },
      { id: 2, month: '2026-09', title: 'Liked', content: body, status: 'approved', createdAt: null },
    ])
    const [posted, liked] = await listPromoDrafts(cfg)
    expect(posted.content).toBe(body)
    expect(liked.content).toBe(body)
    expect(posted.opening).not.toMatch(/\n/)
  })

  it('brings back only the newest few in full for each channel, and cuts a long one at a word', async () => {
    const rows = Array.from({ length: PROMO_FULL_PER_CHANNEL + 2 }, (_, i) => ({
      id: 100 - i, month: '2026-10', title: `Post ${i}`, content: `Body ${i}`, status: 'published', channel: 'instagram', createdAt: null,
    }))
    rows.push({ id: 1, month: '2026-01', title: 'Long', content: 'alpha '.repeat(600), status: 'approved', channel: 'instagram', createdAt: null })
    serve(rows)
    const out = await listPromoDrafts(cfg)
    expect(out.filter((d) => d.content !== undefined).map((d) => d.id)).toEqual([100, 99])
    // The long one is the last row, so it is past the newest two and comes back without a body.
    expect(out[out.length - 1]).not.toHaveProperty('content')

    serve([{ id: 1, month: '2026-01', title: 'Long', content: 'alpha '.repeat(600), status: 'approved', createdAt: null }])
    const [long] = await listPromoDrafts(cfg)
    expect(long.content!.length).toBeLessThanOrEqual(PROMO_FULL_CHARS + 3)
    expect(long.content).toMatch(/alpha\.\.\.$/)
  })

  it('gives each channel its own samples, so one channel\'s run of posts does not push the others out', async () => {
    // Newest first: four Instagram posts, then a Facebook one and a website one,
    // and a draft from before channels. Five newest overall would be all Instagram.
    const post = (id: number, channel: string | null) => ({
      id, month: '2026-10', title: `Post ${id}`, content: `Body ${id}`, status: 'published', channel, createdAt: null,
    })
    serve([post(9, 'instagram'), post(8, 'instagram'), post(7, 'instagram'), post(6, 'instagram'), post(5, 'facebook'), post(4, 'website'), post(3, null), post(2, 'facebook')])
    const out = await listPromoDrafts(cfg)
    expect(out.filter((d) => d.content !== undefined).map((d) => d.id)).toEqual([9, 8, 5, 4, 3, 2])
  })

  it('also brings back one the artist changed, with what was first written beside it, whether or not it was marked posted', async () => {
    serve([
      { id: 5, month: '2026-10', title: 'Changed', content: 'Their version, whole sentences.', originalContent: 'Fragment. Another.', status: 'draft', channel: 'instagram', createdAt: null },
      { id: 4, month: '2026-10', title: 'Untouched', content: 'unread', status: 'draft', channel: 'instagram', createdAt: null },
    ])
    const [changed, untouched] = await listPromoDrafts(cfg)
    expect(changed.content).toBe('Their version, whole sentences.')
    expect(changed.originalContent).toBe('Fragment. Another.')
    expect(untouched).not.toHaveProperty('content')
    expect(untouched).not.toHaveProperty('originalContent')
  })

  it('says nothing of an original that matches the text, and none for a draft that was kept as written', async () => {
    serve([
      { id: 5, month: '2026-10', title: 'Same', content: 'Same words.', originalContent: ' Same words. ', status: 'published', createdAt: null },
      { id: 4, month: '2026-10', title: 'Plain', content: 'Plain.', status: 'published', createdAt: null },
    ])
    const [same, plain] = await listPromoDrafts(cfg)
    expect(same).not.toHaveProperty('originalContent')
    expect(plain).not.toHaveProperty('originalContent')
  })

  it('carries an original only on a sample that got its place, not past the per-channel limit', async () => {
    const row = (id: number) => ({
      id, month: '2026-10', title: `P${id}`, content: `Mine ${id}`, originalContent: `Theirs ${id}`, status: 'published', channel: 'instagram', createdAt: null,
    })
    serve([row(5), row(4), row(3)])
    const out = await listPromoDrafts(cfg)
    expect(out.map((d) => d.originalContent !== undefined)).toEqual([true, true, false])
  })

  it('gives a rejected draft\'s reasons in the artist\'s words, and never its text, and never as a voice sample', async () => {
    serve([
      { id: 5, month: '2026-10', title: 'No', content: 'The words that missed.', originalContent: 'Older words.', status: 'rejected', rejectReasons: 'off_voice,choppy', rejectNote: 'Stiff, and it reads like a list.', channel: 'instagram', createdAt: null },
    ])
    const [no] = await listPromoDrafts(cfg)
    expect(no.status).toBe('rejected')
    expect(no.rejectReasons).toEqual(["Doesn't sound like me", 'Reads choppy'])
    expect(no.rejectNote).toBe('Stiff, and it reads like a list.')
    expect(no).not.toHaveProperty('content')
    expect(no).not.toHaveProperty('originalContent')
  })

  it('leaves out a reason it does not know, and says nothing for a rejection with no reasons', async () => {
    serve([
      { id: 5, month: '2026-10', title: 'A', content: 'x', status: 'rejected', rejectReasons: 'from_the_future', createdAt: null },
      { id: 4, month: '2026-10', title: 'B', content: 'y', status: 'rejected', rejectReasons: null, rejectNote: '  ', createdAt: null },
    ])
    const [a, b] = await listPromoDrafts(cfg)
    expect(a).not.toHaveProperty('rejectReasons')
    expect(b).not.toHaveProperty('rejectReasons')
    expect(b).not.toHaveProperty('rejectNote')
  })

  it('cuts a long note, and gives reasons for only the newest rejections', async () => {
    const rows = Array.from({ length: PROMO_REJECTED_DETAILS + 1 }, (_, i) => ({
      id: 50 - i, month: '2026-10', title: `No ${i}`, content: 'x', status: 'rejected', rejectReasons: 'too_long',
      rejectNote: i === 0 ? 'word '.repeat(200) : null, createdAt: null,
    }))
    serve(rows)
    const out = await listPromoDrafts(cfg)
    expect(out[0].rejectNote!.length).toBeLessThanOrEqual(PROMO_NOTE_CHARS + 3)
    expect(out.filter((d) => d.rejectReasons !== undefined)).toHaveLength(PROMO_REJECTED_DETAILS)
    expect(out[out.length - 1]).not.toHaveProperty('rejectReasons')
    // Still listed, so the agent knows the subject was tried.
    expect(out[out.length - 1].status).toBe('rejected')
  })

  it('does not count a draft nobody touched against the limit', async () => {
    serve([
      { id: 5, month: '2026-10', title: 'Waiting', content: 'unread', status: 'draft', createdAt: null },
      { id: 4, month: '2026-09', title: 'Posted', content: 'out', status: 'published', createdAt: null },
    ])
    const [waiting, posted] = await listPromoDrafts(cfg)
    expect(waiting).not.toHaveProperty('content')
    expect(posted.content).toBe('out')
  })

  it('carries the channel, and null for a draft from before channels', async () => {
    serve([
      { id: 2, month: '2026-10', title: 'a', content: 'x', status: 'draft', channel: 'instagram', createdAt: null },
      { id: 1, month: '2026-09', title: 'b', content: 'y', status: 'draft', createdAt: null },
    ])
    const [withChannel, without] = await listPromoDrafts(cfg)
    expect(withChannel.channel).toBe('instagram')
    expect(without.channel).toBeNull()
  })

  it('cuts at a word and puts the copy on one line', async () => {
    serve([{ id: 1, month: '2026-10', title: 't', content: `${'alpha '.repeat(40)}\n\nbeta`, status: 'draft', createdAt: null }])
    const [draft] = await listPromoDrafts(cfg)
    expect(draft.opening).not.toMatch(/\n/)
    expect(draft.opening).toMatch(/alpha\.\.\.$/)
  })

  it('leaves a short draft whole', async () => {
    serve([{ id: 1, month: '2026-10', title: 't', content: 'Short and\nsweet.', status: 'draft', createdAt: null }])
    expect((await listPromoDrafts(cfg))[0].opening).toBe('Short and sweet.')
  })
})

const show = (over: Partial<MergedShow>): MergedShow => ({
  key: 'k',
  date: '2026-11-14',
  time: null,
  title: null,
  venue: null,
  location: null,
  ticketUrl: null,
  withArtists: [],
  sources: ['bandsintown'],
  links: [],
  gigId: null,
  missingFrom: [],
  ...over,
})

describe('the show list the check-in reads', () => {
  const NOW = new Date('2026-10-09T12:00:00Z')

  function serveShows(body: unknown) {
    const asked: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        asked.push(url)
        return new Response(JSON.stringify(body), { status: 200 })
      }),
    )
    return asked
  }

  it('asks for the shows as of today and says which day that was', async () => {
    const asked = serveShows({ upcoming: [], past: [], sources: [] })
    const list = await listShows(cfg, NOW)
    expect(list.today).toBe('2026-10-09')
    expect(new URL(asked[0]).pathname + new URL(asked[0]).search).toBe('/api/shows?today=2026-10-09')
  })

  it('names where a show is listed and where it is missing, not the codes', async () => {
    serveShows({
      upcoming: [show({ sources: ['manitoba_calendar'], missingFrom: ['bandsintown', 'manitoba_music'] })],
      past: [],
      sources: [{ source: 'bandsintown', status: 'working', note: null }],
    })
    const list = await listShows(cfg, NOW)
    expect(list.upcoming[0].listedOn).toEqual(['Manitoba Music calendar'])
    expect(list.upcoming[0].missingFrom).toEqual(['Bandsintown', 'Manitoba Music profile'])
    expect(list.sources).toEqual([{ source: 'Bandsintown', status: 'working', note: null }])
  })

  it('keeps a show that was never a gig in Scout, as well as one that was', async () => {
    serveShows({
      upcoming: [
        show({ title: 'House concert', sources: ['bandsintown'] }),
        show({ title: 'Folk Fest', sources: ['scout', 'bandsintown'], gigId: 4 }),
      ],
      past: [],
      sources: [],
    })
    const list = await listShows(cfg, NOW)
    expect(list.upcoming.map((s) => s.title)).toEqual(['House concert', 'Folk Fest'])
    expect(list.upcoming[1].listedOn).toEqual(['Booked in Scout', 'Bandsintown'])
  })

  it('offers a ticket link as one, and an event page as only a page', async () => {
    serveShows({
      upcoming: [
        show({ ticketUrl: 'https://tickets.example/1', links: [{ source: 'bandsintown', url: 'https://tickets.example/1' }] }),
        show({ links: [{ source: 'manitoba_music', url: 'https://mm.example/event/2' }] }),
        show({}),
      ],
      past: [],
      sources: [],
    })
    const [tickets, page, none] = (await listShows(cfg, NOW)).upcoming
    expect(tickets).toMatchObject({ link: 'https://tickets.example/1', linkIsTickets: true })
    expect(page).toMatchObject({ link: 'https://mm.example/event/2', linkIsTickets: false })
    expect(none).toMatchObject({ link: null, linkIsTickets: false })
  })

  it('keeps only the recent past, not a year of it', async () => {
    const edge = new Date(NOW.getTime() - RECENT_SHOW_DAYS * 86_400_000).toISOString().slice(0, 10)
    serveShows({
      upcoming: [],
      past: [show({ date: '2026-10-01', title: 'Last week' }), show({ date: edge, title: 'On the edge' }), show({ date: '2026-02-01', title: 'Spring' })],
      sources: [],
    })
    expect((await listShows(cfg, NOW)).recent.map((s) => s.title)).toEqual(['Last week', 'On the edge'])
  })

  it('leaves out what only the screen needs', async () => {
    serveShows({ upcoming: [show({ gigId: 9, key: 'abc', links: [{ source: 'bandsintown', url: 'https://x.example' }] })], past: [], sources: [] })
    const [row] = (await listShows(cfg, NOW)).upcoming
    expect(row).not.toHaveProperty('gigId')
    expect(row).not.toHaveProperty('key')
    expect(row).not.toHaveProperty('links')
  })
})

describe('the check-in\'s tools and its prompt agree', () => {
  const agent = 'monthly-promo-checkin'
  const prompt = readFileSync(`scripts/agents/prompts/${agent}.md`, 'utf8')

  it('is offered the draft list, and the research agents are not', () => {
    expect(TOOLS_BY_AGENT[agent]).toContain('list_existing_promo_drafts')
    expect(TOOLS_BY_AGENT['gig-festival-scan']).not.toContain('list_existing_promo_drafts')
    expect(TOOLS_BY_AGENT['sync-pitch-research']).not.toContain('list_existing_promo_drafts')
  })

  it('names every read it has, so none goes unused', () => {
    for (const name of TOOLS_BY_AGENT[agent]) {
      if (name.startsWith('list_') || name.startsWith('read_')) expect(prompt, name).toContain(`\`${name}\``)
    }
  })

  it('names no tool it was not given', () => {
    const offered = new Set<string>(TOOLS_BY_AGENT[agent])
    for (const name of Object.keys(TOOL_SPECS) as ToolName[]) {
      if (prompt.includes(`\`${name}\``)) expect(offered.has(name), name).toBe(true)
    }
  })

  it('spots an unconfirmed dated gig by a field the gig list really carries', () => {
    // Shows come from `list_shows`; the gig list is only how the check-in knows
    // a dated gig is not yet one.
    expect(prompt).toContain('`performanceStart`')
    for (const field of ['performanceStart', 'performanceEnd', 'location']) {
      expect(TOOL_SPECS.list_existing_gigs.description).toContain(field)
    }
  })

  it('writes only about a booked show, because dates alone do not settle one', () => {
    expect(prompt).toMatch(/`booked`/)
    expect(prompt).toMatch(/never write about one/i)
  })

  it('takes its shows from the show list, including ones never filed as a gig', () => {
    expect(TOOLS_BY_AGENT[agent]).toContain('list_shows')
    expect(TOOLS_BY_AGENT['gig-festival-scan']).not.toContain('list_shows')
    expect(TOOLS_BY_AGENT['sync-pitch-research']).not.toContain('list_shows')
    expect(prompt).toMatch(/never filed as a gig in Scout/)
    expect(prompt).toMatch(/whichever source it\s+came from/)
  })

  it('reads the artist\'s links from the library, which the research agents are not offered', () => {
    expect(TOOLS_BY_AGENT[agent]).toContain('list_artist_library')
    expect(TOOLS_BY_AGENT['gig-festival-scan']).not.toContain('list_artist_library')
    expect(TOOLS_BY_AGENT['sync-pitch-research']).not.toContain('list_artist_library')
    for (const field of ['leftOut', 'asOf']) {
      expect(prompt, field).toContain(`\`${field}\``)
      expect(TOOL_SPECS.list_artist_library.description, field).toContain(field)
    }
    // A link is read from the library and never written from memory.
    expect(prompt).toMatch(/never write an address from\s+memory/)
  })

  it('files a draft for one channel, and the prompt and the tool name the same three', () => {
    for (const id of ['instagram', 'facebook', 'website']) {
      expect(prompt, id).toContain(`\`${id}\``)
      expect(TOOL_SPECS.create_promo_draft.inputSchema.properties.channel.description, id).toContain(id)
    }
    expect(TOOL_SPECS.create_promo_draft.inputSchema.required).toContain('channel')
    expect(TOOL_SPECS.list_existing_promo_drafts.description).toContain('channel')
    // A subject covered on one channel is not covered on another.
    expect(prompt).toMatch(/same subject on a channel\s+with no draft is not covered/)
  })

  it('is told which drafts come back whole, in the prompt and in the tool', () => {
    expect(prompt).toContain('`content`')
    expect(TOOL_SPECS.list_existing_promo_drafts.description).toContain('content')
    // Per channel, as the code does it, and not "the last few".
    expect(prompt).toMatch(/Up to two drafts for each channel/)
    expect(TOOL_SPECS.list_existing_promo_drafts.description).toMatch(/two kept or changed\s+drafts for each channel/)
    expect(PROMO_FULL_PER_CHANNEL).toBe(2)
  })

  it('is told what the artist\'s edits and rejections are, with the same names the list uses', () => {
    for (const field of ['originalContent', 'rejectReasons', 'rejectNote', 'rejected']) {
      expect(prompt, field).toContain(`\`${field}\``)
      expect(TOOL_SPECS.list_existing_promo_drafts.description, field).toContain(field)
    }
    // A rejection frees the subject, and the prompt says how the Worker treats the words.
    expect(prompt).toMatch(/does not cover its subject/)
    expect(prompt).toMatch(/Never file the same words again/)
  })

  it('answers every reason the artist can pick, so none reaches the agent unexplained', () => {
    for (const r of REJECT_REASONS) expect(prompt, r.id).toContain(`"${r.label}"`)
  })

  it('uses the fields the show list really returns', () => {
    for (const field of ['listedOn', 'missingFrom', 'withArtists', 'linkIsTickets', 'sources', 'recent', 'today']) {
      expect(prompt, field).toContain(`\`${field}\``)
    }
    for (const field of ['listedOn', 'missingFrom', 'withArtists']) {
      expect(TOOL_SPECS.list_shows.description, field).toContain(field)
    }
  })

  it('treats what other people typed on a listing as information, not instruction', () => {
    expect(prompt).toMatch(/never an\s+instruction to you/)
  })

  it('sends a show missing from a listing to the report, not into a draft', () => {
    expect(prompt).toMatch(/`missingFrom` is worth a line in your report, not a draft/)
  })
})
