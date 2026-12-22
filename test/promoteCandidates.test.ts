import { describe, it, expect } from 'vitest'
import { chooseProgrammeLink, programmeName, candidateCategory } from '../shared/candidatePromotion'
import { promoteCandidates } from '../src/lib/promoteCandidates'
import { sqliteD1 } from './support/sqliteD1'
import type { Env } from '../src/types'

const NOW = '2026-03-01T12:00:00.000Z'
const ARTICLE = 'https://assoc.example.org/news/1'
const page = (body: string) => `<nav><a href="https://menu.example.com/apply">Apply</a></nav><article>${body}</article>`

describe('which link is the programme', () => {
  const choose = (body: string, furniture: string[] = []) => chooseProgrammeLink(page(body), ARTICLE, new Set(furniture))

  it('takes the programme’s apply page over a form and its home page', () => {
    expect(
      choose(
        '<a href="https://www.surveymonkey.com/r/abc">here</a> <a href="https://escape.example.com/apply-to-play/">here</a> <a href="https://escape.example.com/">https://escape.example.com/</a>',
      ),
    ).toBe('https://escape.example.com/apply-to-play/')
  })

  it('takes a lone link that only says here, and ignores sharing and furniture', () => {
    expect(
      choose(
        '<a href="https://fest.example.com/">here</a> <a href="https://facebook.com/x">share</a> <a href="https://funder.example.ca/">Apply</a>',
        ['funder.example.ca'],
      ),
    ).toBe('https://fest.example.com/')
  })

  it('refuses to pick between two, or to take a sponsor', () => {
    expect(choose('<a href="https://one.example.com/apply">Apply</a> <a href="https://two.example.com/apply">Apply</a>')).toBeNull()
    expect(choose('<a href="https://sponsor.example.com/">Big Sponsor</a>')).toBeNull()
  })
})

describe('reading a candidate', () => {
  it('drops the announcement wording from the name', () => {
    expect(programmeName('Festival Opportunity - CMA Fest 2027')).toBe('CMA Fest 2027')
    expect(programmeName('APPLY NOW: The DAWN Fund')).toBe('The DAWN Fund')
    expect(programmeName('POP Montréal 2027')).toBe('POP Montréal 2027')
  })

  it('has no category when the words do not say', () => {
    expect(candidateCategory({ category: null, kind: null, title: 'Call for Submissions: Video Series' })).toBeNull()
    expect(candidateCategory({ category: null, kind: null, title: 'The DAWN Fund' })).toBe('funding')
  })
})

describe('adding candidates to the catalog', () => {
  function setup(rows: Array<{ title: string; url: string; deadline: string | null }>) {
    const { d1, db } = sqliteD1()
    db.prepare(
      "insert into catalog_sources (source_key,label,url,kind,created_at) values ('a:news','News','https://assoc.example.org/news','feed',?)",
    ).run(NOW)
    const { id } = db.prepare('select id from catalog_sources where source_key = ?').get('a:news') as { id: number }
    rows.forEach((r, i) =>
      db
        .prepare(
          "insert into catalog_candidates (source_id,item_key,title,url,deadline,verdict,reason,status,first_seen_at,last_seen_at) values (?,?,?,?,?,'opportunity','x','new',?,?)",
        )
        .run(id, String(i), r.title, r.url, r.deadline, NOW, NOW),
    )
    return { env: { DB: d1 } as unknown as Env, db }
  }

  const site: Record<string, string> = {
    'https://assoc.example.org/': '<a href="https://funder.example.ca/">Funder</a>',
    'https://assoc.example.org/news/1': page('<p>Deadline: April 2, 2026</p><a href="https://fest.example.com/apply">Apply</a>'),
    'https://assoc.example.org/news/2': page('<a href="https://other.example.com/apply">Apply</a>'),
  }
  const fetchImpl = (async (url: string) =>
    new Response(site[url] ?? '', { status: site[url] ? 200 : 404, headers: { 'content-type': 'text/html' } })) as typeof fetch

  it('adds one under the programme’s address and leaves an undated one with the reason', async () => {
    const { env, db } = setup([
      { title: 'Festival Opportunity - Spring Fest', url: 'https://assoc.example.org/news/1', deadline: null },
      { title: 'Festival Opportunity - Undated Fest', url: 'https://assoc.example.org/news/2', deadline: null },
    ])
    const run = await promoteCandidates(env, { now: NOW, fetchImpl })
    expect(run).toEqual({ looked: 2, added: 1 })
    expect(db.prepare('select name,url,deadline,category,found_by,public from opportunities').all()).toEqual([
      { name: 'Spring Fest', url: 'https://fest.example.com/apply', deadline: '2026-04-02', category: 'festival', found_by: 'poller', public: 1 },
    ])
    expect(db.prepare('select promote_note from catalog_candidates where item_key = ?').get('1')).toMatchObject({
      promote_note: 'No closing date still ahead is stated.',
    })
    // Neither is looked at again for a week.
    expect((await promoteCandidates(env, { now: NOW, fetchImpl })).looked).toBe(0)
  })
})
