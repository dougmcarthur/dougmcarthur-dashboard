import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
// posix, so paths read `frontend/src/components/ui/…` on Windows too and the
// `/ui/` exclusions below match there as well as in CI.
import { join } from 'node:path/posix'

/**
 * Source-level guards for mistakes that typecheck and render fine.
 *
 * Both of these shipped at least once: a hover state that was a no-op because
 * it named the colour the element already had, and the same input class string
 * declared under three names in five files.
 */
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return tsxFiles(p)
    return p.endsWith('.tsx') || p.endsWith('.ts') ? [p] : []
  })
}

const FILES = tsxFiles('frontend/src')

/** Source with comments removed, for rules about what a screen *says*. */
function withoutComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}


describe('no dead hover states', () => {
  it('never sets hover:bg-X on an element already painted bg-X', () => {
    const offenders: string[] = []
    for (const file of FILES) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        for (const m of line.matchAll(/"([^"]*)"/g)) {
          const cls = m[1]
          const bg = new Set([...cls.matchAll(/(?<!hover:)\bbg-([a-z0-9-]+)\b/g)].map((x) => x[1]))
          const hov = new Set([...cls.matchAll(/hover:bg-([a-z0-9-]+)\b/g)].map((x) => x[1]))
          for (const same of [...bg].filter((b) => hov.has(b))) {
            offenders.push(`${file}:${i + 1} bg-${same} + hover:bg-${same}`)
          }
        }
      })
    }
    expect(offenders).toEqual([])
  })
})

describe('form controls come from one place', () => {
  it('has no per-page copy of the input class string', () => {
    const copies = FILES.filter(
      (f) =>
        !/[\\/]ui[\\/]/.test(f) &&
        /border border-(?:line-strong|field) rounded-md[^'"]*focus:ring-accent/.test(readFileSync(f, 'utf8')),
    )
    expect(copies).toEqual([])
  })
})

/**
 * The decision surfaces must not keep their own list of gig statuses.
 *
 * Both of them did, and both were wrong. The Review pane's action bar offered
 * a fixed four — Will apply, Applied, Pass, Archive — whatever the row's
 * status was, and the Overview deck resolved its intents through a flat table
 * in the browser. `PATCH /api/gigs/:id` validates against `nextGigStatuses`,
 * so on a submitted gig every button in the bar returned a 400, and on an
 * invited one there was no way to record a booking at all. Nothing typechecked
 * wrong and nothing rendered wrong; you only found out by clicking.
 *
 * The rule: a screen that offers a gig transition asks the pipeline which ones
 * exist. Naming one inline is how the two drift apart again.
 */
describe('gig transitions are asked for, not listed', () => {
  const read = (f: string) => readFileSync(f, 'utf8')

  it('the review action bar writes no gig status it chose itself', () => {
    const src = read('frontend/src/pages/review/DecisionBar.tsx')
    // `onGig({ status: 'shortlisted' })` and its three siblings were the bug:
    // a fixed four buttons offered whatever the row's status was, while
    // `PATCH /api/gigs/:id` validates against `nextGigStatuses`. On a
    // submitted gig every one of them returned a 400; on an invited one there
    // was no way to record a booking at all. Nothing typechecked wrong and
    // nothing rendered wrong — you found out by clicking.
    expect(src).not.toMatch(/onGig\(\{\s*status:\s*['"`]/)
    expect(src).toContain('gigMoves')
  })

  it('the overview deck resolves gig intents through the shared table', () => {
    const src = read('frontend/src/components/DecisionDeck.tsx')
    // The gig column of STATUS_BY_INTENT used to live here, in the browser,
    // where nothing could consult the pipeline. It belongs beside the copy
    // that decides which actions a card may offer.
    expect(src).toContain('gig: GIG_STATUS_BY_INTENT')
    expect(src).not.toMatch(/gig:\s*\{/)
  })

  it('the overview deck draws each action with the icon the invariants check', () => {
    const src = withoutComments(read('frontend/src/components/DecisionDeck.tsx'))
    // `decisionCopy.test.ts` fails when a card carries two actions with one
    // icon, but it can only ask `actionGlyph`. An icon chosen in the JSX
    // instead — `a.tone === 'go' ? 'check' : 'x'` was how it read when a
    // promo card shipped with two identical checks — is one that test cannot see.
    expect(src).toContain('<ActionIcon name={actionGlyph(a)} />')
    expect(src).not.toMatch(/<ActionIcon name=\{(?!actionGlyph\(a\)\})/)
  })

  it('the review action bar takes promo moves from the shared table', () => {
    const src = withoutComments(read('frontend/src/pages/review/DecisionBar.tsx'))
    // A fixed Approve + Mark published pair offered Approve on copy that was
    // already published — the same pair the deck drew as two checks.
    expect(src).toContain('promoMoves(')
    expect(src).not.toMatch(/onPromo\(\{\s*status:\s*['"`]/)
  })

  it('the timing strip asks whether a move is legal rather than listing it', () => {
    expect(read('frontend/src/components/TimingStrip.tsx')).toContain('isGigTransitionAllowed')
  })

  it('the gigs table writes no gig status it chose itself', () => {
    const src = read('frontend/src/pages/GigsPage.tsx')
    // Missed when Review and Overview were fixed: the actions cell carried
    // `body: { status: 'shortlisted' }` and two siblings, gated on
    // `normaliseGigStatus(row.status) === 'discovered'`. All three happened
    // to be legal, which is why nobody noticed — a claim about the pipeline
    // that nothing checks is right only until the pipeline changes.
    expect(src).not.toMatch(/status:\s*['"`]/)
    expect(src).not.toMatch(/===\s*['"`](?:discovered|shortlisted|preparing|submitted|invited)['"`]/)
    expect(src).toContain('inlineGigMoves')
  })

  it("the row under it names a button for the move, not the state it lands in", () => {
    const src = read('frontend/src/pages/gigs/GigDetail.tsx')
    // Its quick buttons read `gigStatusMeta(s).label`: "Submitted" beside a
    // table that said "Applied" for the same click, and "Invited" where you
    // are recording that the organiser moved. `gigMoves` names each move in
    // the stage language, including who moved.
    expect(src).toContain('gigMoves(')
    expect(src).not.toMatch(/gigStatusMeta\([^)]*\)\.label/)
  })
})

/**
 * The browser's `today` is the reader's calendar date, never the UTC one.
 *
 * `toISOString().slice(0, 10)` is the UTC date, which from 7pm in Winnipeg is
 * already tomorrow — so every evening the visa lead time on a gig came up a
 * day short and the snooze picker would not accept tomorrow. `localToday()` in
 * frontend/src/format.ts is the one way to get it. The Worker is a different
 * matter and is not covered here: it runs in UTC and takes `today` as an
 * argument where it matters.
 */
describe('the frontend reads today on the local calendar', () => {
  it('never takes a date from toISOString', () => {
    const offenders = FILES.filter((f) =>
      /toISOString\(\)\.(?:slice\(0,\s*10\)|split\(['"`]T)/.test(withoutComments(readFileSync(f, 'utf8'))),
    )
    expect(offenders).toEqual([])
  })
})

/**
 * The deck card says why in a badge; the Review detail says why in a sentence.
 *
 * The sentence moved rather than went: a card is for deciding at a glance,
 * and the reasoning is read where the item is opened. Drop it from the detail
 * too and nothing anywhere says why an item is on your list — which is the
 * state the detail pane was in before, and nobody noticed.
 */
describe('the deck badges, and the detail explains', () => {
  const deck = withoutComments(readFileSync('frontend/src/components/DecisionDeck.tsx', 'utf8'))
  const detail = withoutComments(readFileSync('frontend/src/pages/review/Detail.tsx', 'utf8'))

  it('shows the badge on the card, not the sentence', () => {
    expect(deck).toContain('item.decision.badge')
    expect(deck).not.toMatch(/decision\.rationale/)
  })

  it('keeps the sentence in the Review detail', () => {
    expect(detail).toContain('item.decision.rationale')
  })

  it('deals from the deck filter, never from "needs a decision"', () => {
    const overview = readFileSync('frontend/src/pages/OverviewPage.tsx', 'utf8')
    expect(overview).toContain("api.review({ filter: 'deck' })")
  })
})

/**
 * A deadline is counted through the parser, against a date the screen was
 * handed.
 *
 * Most gig rows hold prose in `deadline`, and `new Date(prose)` is Invalid
 * Date: its countdown is NaN, never urgent and never an error, so the table
 * silently stopped warning about anything written as a sentence. And a cell
 * that reads `Date.now()` is logic reading the clock, which is how a queue
 * fixture passed one day and failed in CI the next.
 */
describe('the gigs table reads deadlines through the parser', () => {
  const src = readFileSync('frontend/src/pages/GigsPage.tsx', 'utf8')

  it('never turns the column into a Date itself', () => {
    expect(src).not.toMatch(/new Date\(|Date\.now\(\)/)
    expect(src).toContain('parseDeadline(')
  })
})

/**
 * The application panel drafts; it never submits.
 *
 * An application filed by automation is a good way to be blacklisted, so
 * phase 3's output is text you copy into somebody else's form by hand. That is
 * a rule about what the *screen* offers as much as about what the Worker does:
 * a button labelled "Submit" would be a promise the app has no intention of
 * keeping, and the one that says "Copy" is the whole design.
 */
describe('the application panel offers to copy, never to send', () => {
  const src = readFileSync('frontend/src/pages/gigs/ApplicationPanel.tsx', 'utf8')

  it('has no button that claims to send the application', () => {
    // Button labels, not prose: `>Submit<`, `>Send draft<`, `label="Submit"`.
    const offenders = [...src.matchAll(/(?:>|label=")\s*(Submit|Send|Apply now)\b/g)].map((m) => m[1])
    expect(offenders).toEqual([])
  })

  it('offers copying instead', () => {
    expect(src).toMatch(/navigator\.clipboard\.writeText|<CopyButton/)
  })

  it('offers a batch export of all application answers', () => {
    expect(src).toContain('Copy all answers')
  })
})

describe('the cost panel shows a range, and never a blended score', () => {
  const src = readFileSync('frontend/src/pages/gigs/CostPanel.tsx', 'utf8')

  it('renders every figure through formatCostRange', () => {
    // A midpoint on screen is the failure this whole module is shaped to
    // avoid: `$1,847` is a lie with a decimal place. Any number reaching the
    // page goes through the formatter that cannot print one.
    expect(src).toContain('formatCostRange(estimate.gross)')
    expect(src).toContain('formatCostRange(estimate.income)')
    expect(src).toContain('formatCostRange(line.amount)')
    expect(src).toContain('formatCostRange(pay.amount)')
  })

  it('shows an estimated total for the costs and for the pay', () => {
    // The sum is the answer a reader came for. Without it they add the rows up
    // themselves, and a range added by eye is how a $4,000 trip looks like $400.
    expect(src).toContain('Estimated total cost')
    expect(src).toContain('Estimated pay')
  })

  it('says investment and income, and never frames a showcase as a loss', () => {
    // Spending on being heard is not losing money, and the words on this panel
    // are what decides whether a showcase reads as a mistake. The wording
    // itself lives in `outlookOf`, which `gigCost.test.ts` holds to the same.
    expect(src).not.toMatch(/(loss|losses|lose|losing|lost|deficit|shortfall)/i)
    expect(src).toContain('outlook.label')
    expect(src).toContain('outlook.summary')
  })

  it('draws where the trip falls on a scale rather than adding more labels', () => {
    // The scale takes its positions from `outlookScale`, so the page never does
    // its own arithmetic on a range, and it carries no figures of its own.
    expect(src).toContain('outlookScale(net)')
    expect(src).toContain('Bigger investment')
    expect(src).toContain('Bigger payout')
    expect(src).toMatch(/role="img"/)
  })

  it('names no score, value or efficiency', () => {
    // Step F's scoring half is not built. A panel that showed a single number
    // beside the cost would be claiming five weights nobody has been asked
    // for — and "both numbers are always shown" is the rule that stops a 78
    // hiding a $4,000 trip. See docs/gig-pipeline-plan.md §7.
    expect(src).not.toMatch(/\b(efficiency|weightedValue|totalScore)\b/)
  })

  it('marks a band it guessed rather than showing it as recorded', () => {
    expect(src).toContain('line.inferred')
    expect(src).toContain('estimate.unknowns')
  })
})

describe('the source panel previews before it writes', () => {
  const src = readFileSync('frontend/src/pages/artist/SourcePanel.tsx', 'utf8')

  it('reads the preview endpoint before it can call the writing one', () => {
    // Two calls, and the write is behind a button that only exists once the
    // preview has come back. A "read the documents" button that inserted
    // thirty rows on the first click would be the same mistake as an
    // application panel with a Send button: the confirmation step is the
    // feature, not the friction.
    expect(src).toContain('api.artist.sourcePreview()')
    expect(src).toContain('api.artist.source()')
    const writeAt = src.indexOf('api.artist.source()')
    const previewAt = src.indexOf('api.artist.sourcePreview()')
    expect(previewAt).toBeLessThan(writeAt)
  })

  it('says what it could not file rather than only what it could', () => {
    expect(src).toContain('data.skipped')
  })

  it('says out loud that nothing added here has been reviewed', () => {
    expect(src).toMatch(/never reviewed/)
  })
})

describe('no fixture reads the clock', () => {
  // The failure this guards has now cost two deploys. `offset()` in
  // reviewQueue.test.ts counted from local midnight and serialised it as UTC,
  // while the queue read UTC directly — identical in Winnipeg, one day out
  // under `TZ=Pacific/Auckland`, and so it passed locally and failed in CI on
  // somebody else's change. A fixture must be relative to its own TODAY.
  const testFiles = readdirSync('test')
    .filter((f) => f.endsWith('.ts'))
    .map((f) => join('test', f))

  it('never calls new Date() or Date.now() with no argument', () => {
    const offenders: string[] = []
    for (const file of testFiles) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (line.trimStart().startsWith('*') || line.trimStart().startsWith('//')) return
        // Quoted text first — a test *named* after this mistake is not the
        // mistake, and this file contains exactly that.
        const code = line.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''")
        if (/\bnew Date\(\s*\)|\bDate\.now\(\s*\)/.test(code)) {
          offenders.push(`${file}:${i + 1} — ${line.trim()}`)
        }
      })
    }
    expect(offenders).toEqual([])
  })
})

describe('the reply draft offers to copy, never to send', () => {
  const src = readFileSync('frontend/src/components/ReplyDraftPanel.tsx', 'utf8')

  it('has no button that claims to send the reply', () => {
    // Sharper than the application's version of this rule: a wrong auto-reply
    // to a festival that just asked you a question is worse than a slow one.
    // A *label*, not prose: the verb has to be most of the element's text.
    // "Send it from your mail. Nothing here goes out on its own." is a
    // caption telling you to do it yourself, and a guard that cannot tell
    // those apart is one you end up wording around.
    const offenders = [
      ...src.matchAll(/>\s*(Send|Reply|Submit)\b[^<]{0,24}</g),
      ...src.matchAll(/label="\s*(Send|Reply|Submit)\b/g),
    ].map((m) => m[1])
    expect(offenders).toEqual([])
  })

  it('offers copying instead', () => {
    // Copying moved into DraftActions when the sync pitch needed the same
    // three affordances. The rule did not move: this panel must still put a
    // copy in reach, it just does it by mounting the shared shell.
    expect(src).toContain('<DraftActions')
  })

  it('quotes the sentence each ask was read from', () => {
    // The same rule the classification follows. A reading you cannot check is
    // a reading you should not trust.
    expect(src).toContain('ask.evidence')
  })

  it('says when the asks were re-read from the snippet', () => {
    expect(src).toContain('draft.approximate')
  })
})

describe('a panel that writes in bulk previews first', () => {
  // Two of these were written hours apart and came out the same shape line
  // for line. `Disclosure` is that shape, extracted at two copies rather than
  // at fourteen — which is where `Button` got extracted from.
  const BULK = [
    'frontend/src/pages/artist/SourcePanel.tsx',
    'frontend/src/components/NotesBackfillCard.tsx',
    'frontend/src/components/GmailDraftsPanel.tsx',
    'frontend/src/pages/artist/AssociationPanel.tsx',
    'frontend/src/pages/artist/DriveTab.tsx',
    'frontend/src/pages/artist/DriveImportPanel.tsx',
  ]

  it('uses the shared shell rather than a third hand-rolled one', () => {
    for (const file of BULK) {
      expect(readFileSync(file, 'utf8'), file).toContain('<Disclosure')
    }
  })

  it('reads a preview before it can call the writing one', () => {
    // The property the shell exists to keep: a bulk write you cannot look at
    // first is one you find out about afterwards.
    for (const file of BULK) {
      const src = readFileSync(file, 'utf8')
      // With or without an argument: a panel per association passes its id.
      const preview = src.search(/\.(?:preview|sourcePreview)\([\w.]*\)/)
      const write = src.search(/\.(?:apply|source)\([\w.]*\)/)
      expect(preview, file).toBeGreaterThan(-1)
      expect(write, file).toBeGreaterThan(-1)
      expect(preview, file).toBeLessThan(write)
    }
  })
})

/**
 * Login is a passkey. Email adds one; it does not sign you in.
 *
 * The dashboard was behind Cloudflare Access, which mailed a six-digit code
 * and also offered "Sign in with Cloudflare" — a button that authenticated
 * you into the Cloudflare *account* and landed you on `dash.cloudflare.com`
 * instead of here. Both are gone.
 *
 * What survives is a code that adds a passkey, and the distinction is the
 * only thing standing between this design and the one it replaced: a code
 * that opened a session would be the emailed login again, wearing the new
 * screen's clothes. It is a rule about labels as much as about routes — the
 * button that takes a code says "Add a passkey", and the day it says "Sign
 * in" the two have quietly become the same thing again.
 */
describe('the login screen signs in with a passkey, never with a code', () => {
  const src = readFileSync('frontend/src/components/LoginScreen.tsx', 'utf8')

  it('offers no password field', () => {
    expect(src).not.toMatch(/type=["']password["']/)
  })

  it('never offers to sign in with Cloudflare', () => {
    // The button that sent you to dash.cloudflare.com. It came from Access's
    // login page rather than from here, and nothing should reintroduce it.
    //
    // Comments are stripped first, because the file explains at some length
    // what it replaced — and a rule that forbids naming the old design is a
    // rule against writing down why the new one looks like this.
    expect(withoutComments(src).toLowerCase()).not.toContain('cloudflare')
  })

  it('sends the setup code to enrolment, never to a login endpoint', () => {
    // `registerVerify` is what a code may reach. `loginVerify` takes an
    // assertion from an authenticator and nothing else.
    const codePaths = [...src.matchAll(/api\.auth\.(\w+)\(\{[^}]*\bcode\b/g)].map((m) => m[1])
    expect(codePaths.every((name) => name.startsWith('register'))).toBe(true)
  })

  it('labels the code button as adding a passkey, not as signing in', () => {
    expect(src).toContain('Add a passkey')
  })
})

/**
 * Nothing renders before the Worker says who is asking.
 *
 * The real lock is the middleware in `src/index.ts` — a browser that skipped
 * the gate would render a dashboard of 401s rather than anyone's data. This
 * guards the other half: that the gate is mounted *outside* the app, so there
 * is no arrangement in which a page renders first and asks afterwards.
 */
describe('the app is mounted behind the auth gate', () => {
  const src = readFileSync('frontend/src/main.tsx', 'utf8')

  it('wraps App rather than sitting inside it', () => {
    expect(src).toMatch(/<AuthGate>[\s\S]*<App \/>[\s\S]*<\/AuthGate>/)
  })
})

/**
 * The shared draft actions copy and open; they never send.
 *
 * `ReplyDraftPanel` and the sync pitch both mount this, so the no-send rule
 * that each of them used to carry alone now has one place to be broken and
 * one place to be guarded. A `mailto:` or Gmail compose link is *not* a send —
 * it opens a window with the person's own Send button in it, which is the same
 * line this app has always stopped at.
 */
describe('the shared draft actions open a compose window, never send one', () => {
  const src = readFileSync('frontend/src/components/DraftActions.tsx', 'utf8')

  it('has no element that claims to send', () => {
    const offenders = [
      ...src.matchAll(/>\s*(Send|Submit)\b[^<]{0,24}</g),
      ...src.matchAll(/label="\s*(Send|Submit)\b/g),
    ].map((m) => m[1])
    expect(offenders).toEqual([])
  })

  it('keeps copy available unconditionally', () => {
    // Copy is the fallback that always works. It must never sit behind the
    // same length test that withholds the compose links, or a long draft
    // would leave nothing at all to do.
    expect(src).toContain('navigator.clipboard.writeText')
    expect(src).toMatch(/<Button[\s\S]{0,220}navigator\.clipboard\.writeText/)
  })

  it('renders a compose link only when the draft fits', () => {
    // Over the ceiling a mailto click does nothing — no client, no error.
    // Rendering the anchor anyway would be a button that lies about working.
    expect(src).toContain('.filter((link) => link.href)')
  })

  it('says why a missing handler is missing', () => {
    // A vanished button reads as a bug. A sentence reads as a fact.
    expect(src).toContain('tooLong')
    expect(src).toContain('unavailable')
  })
})

/**
 * Nothing user-facing prints an internal identifier.
 *
 * The bell said *"gig-festival-scan has not run in 28 days"*. That string is
 * the `task_id` an agent POSTs — a handle, not a name — and it had reached
 * three surfaces before anybody looked at it: the notification title, the
 * run-event title, and the History page. Slugs read as a leak in a product
 * and as a bug in a screenshot.
 *
 * `taskLabel` in `shared/taskLabels.ts` is the one way to render one, and it
 * humanises ids it has never seen rather than only the three that exist —
 * the agents live outside this repo and will invent more.
 */
describe('screens name things, they do not print identifiers', () => {
  const RENDERS_TASKS = ['frontend/src/components/ActivityList.tsx']

  it('renders a task through its label, never the raw id', () => {
    for (const file of RENDERS_TASKS) {
      const src = readFileSync(file, 'utf8')
      expect(src, file).toContain('taskLabel(')
      // `{run.taskId}` / `{r.taskId}` straight into JSX is the exact shape
      // that shipped. The id may still be passed around as a value — it is
      // what the filter queries on — but it may not be printed.
      expect(src, file).not.toMatch(/\{\s*\w+\.taskId\s*\}/)
    }
  })

  it('prints no task id on the screens that list runs', () => {
    // The History page and the bell never see a task id at all: a run's title
    // is built on the Worker from `taskLabel`, and the entry that reaches the
    // browser has no field to print. This fails if one is ever added and
    // rendered.
    for (const file of ['frontend/src/pages/HistoryPage.tsx', 'frontend/src/components/NotificationBell.tsx']) {
      expect(withoutComments(readFileSync(file, 'utf8')), file).not.toMatch(/\.taskId\b/)
    }
  })

  it('builds notification titles from labels too', () => {
    // The Worker writes these, so the guard has to reach past the frontend.
    // `runTitle` moved from the route to `shared/runEvents.ts` so History could
    // build the same title from the same run, and the guard went with it.
    for (const file of ['shared/notifications.ts', 'shared/runEvents.ts']) {
      const src = readFileSync(file, 'utf8')
      expect(src, file).toContain('taskLabel')
      expect(src, file).not.toMatch(/title:\s*`\$\{\s*(task\.)?taskId\s*\}/)
    }
  })

  it('prints no reference document id under its title', () => {
    // `doc_bio`, `artist-profile`: the key a document is stored under, shown
    // as a subtitle on Settings. A title is already its name. The documents
    // live on the Artist page now; the rule went with them.
    const src = readFileSync('frontend/src/pages/artist/DocumentsTab.tsx', 'utf8')
    expect(src).not.toMatch(/>\s*\{doc\.id\}\s*</)
  })

  it('shows a gig type in words, not as the stored value', () => {
    // CSS `capitalize` capitalises after a space, not an underscore, which is
    // how "House_concert" reached the Gigs table.
    const src = readFileSync('frontend/src/pages/GigsPage.tsx', 'utf8')
    expect(src).toContain('{humanise(type)}')
    expect(src).not.toMatch(/>\s*\{type\}\s*</)
  })

  it('says nothing about migrations to somebody reading Settings', () => {
    // "The columns that have been empty since 0001" — a migration number, in
    // the teaser of a card on the settings screen.
    for (const file of FILES.filter((f) => f.endsWith('.tsx'))) {
      const prose = withoutComments(readFileSync(file, 'utf8'))
      expect(prose, file).not.toMatch(/since 00\d\d|migration 00\d\d/i)
    }
  })

  it('points at no file inside this repository', () => {
    // Two cards said "See docs/gmail-setup.md". Nobody holding only the app
    // can open that, and once there is a second artist it is meaningless. The
    // variable names stay — on a configuration card they are the actionable
    // fact — but a path into a git repository is not a thing to render.
    for (const file of FILES.filter((f) => f.endsWith('.tsx'))) {
      const src = withoutComments(readFileSync(file, 'utf8'))
      expect(src, file).not.toMatch(/<code[^>]*>[^<]*\.md</)
    }
  })

  it('makes the routes that change who can sign in ask for the passkey', () => {
    // A session cookie is not a good enough credential for these two: a
    // stolen one would enrol its own passkey and delete yours, which outlives
    // "sign out everywhere" because that clears sessions and not credentials.
    // Both must consult `elevationState` — losing either guard is a change
    // that typechecks, renders and tests green.
    const src = readFileSync('src/routes/auth.ts', 'utf8')

    const revoke = src.slice(src.indexOf("auth.delete('/passkeys/:id'"))
    expect(revoke.slice(0, revoke.indexOf('\n})')), 'revoking a passkey').toContain(
      'elevationState',
    )

    const authorise = src.slice(src.indexOf('async function authoriseEnrolment'))
    const body = authorise.slice(0, authorise.indexOf('\n}'))
    expect(body, 'adding a passkey').toContain('elevationState')

    // ...and the emailed code must *not*, because it exists for the case
    // where there is no passkey left to touch. Requiring one to use it would
    // make recovery depend on the thing you are recovering from losing.
    const codePath = body.slice(body.indexOf('if (!code)'))
    expect(codePath, 'the emailed setup code').not.toContain('elevationState')
  })

  it('keeps WebAuthn vocabulary out of what a signed-out person reads', () => {
    // "relying party not configured" is precise and useless: it names our
    // internals and nothing the reader can act on. The log keeps the exact
    // version; the screen gets a sentence.
    const src = readFileSync('src/routes/auth.ts', 'utf8')
    const shown = [...src.matchAll(/error:\s*'([^']+)'/g)].map((m) => m[1])
    for (const message of shown) {
      expect(message.toLowerCase(), message).not.toContain('relying party')
      expect(message.toLowerCase(), message).not.toContain('binding')
    }
  })
})

describe('an explanation is offered, never imposed', () => {
  const explainer = readFileSync('frontend/src/components/ui/Explainer.tsx', 'utf8')

  it('opens on click and on nothing else', () => {
    // A hover popover appears because a pointer crossed something on its way
    // somewhere else, and then covers what the person was heading for.
    // Opening an explanation has to be a thing somebody decided to do.
    expect(explainer).not.toMatch(/onMouseEnter|onMouseOver|onPointerEnter/)
    expect(explainer).not.toMatch(/group-hover:(block|flex|opacity-100)/)
    expect(explainer).toContain('onClick')
  })

  it('closes on Escape, and deliberately not on a click elsewhere', () => {
    // The difference between this and a popover. One that floats over the page
    // has to get out of the way of the next click; one that expands in place
    // obstructs nothing, so closing it would take something away for no
    // reason. A click-away handler also closes the *previous* panel, so two
    // could never be open — and comparing two settings is exactly when you
    // want both. That was the shipped behaviour until a browser run caught it
    // contradicting the comment above it.
    expect(explainer).toContain("'Escape'")
    expect(explainer).not.toContain('mousedown')
  })

  it('says whether it is open, so it is not a mystery to a screen reader', () => {
    expect(explainer).toContain('aria-expanded')
    expect(explainer).toContain('aria-controls')
  })

  it('is the only place an info affordance is drawn', () => {
    // Fourteen button strings is how this repository learned the rule. One
    // icon, imported — a second drawing of it is the same mistake in miniature.
    const files = (function walk(dir: string): string[] {
      return readdirSync(dir).flatMap((name) => {
        const p = join(dir, name)
        return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : []
      })
    })('frontend/src')

    const drawing = files.filter(
      (f) =>
        !f.endsWith('Explainer.tsx') &&
        /<svg[^>]*>[\s\S]{0,300}?<circle[\s\S]{0,300}?M8 7\.25/.test(readFileSync(f, 'utf8')),
    )
    expect(drawing, 'a second info icon was drawn instead of importing InfoGlyph').toEqual([])
  })

  it('can be switched off wholesale, and only hides explanations when it is', () => {
    // Somebody who has read them should get the screen back. What goes is the
    // offer, not the answer — and nothing that is a warning, a count or an
    // error goes with it, because those are the app telling you something
    // rather than teaching you something.
    expect(explainer).toContain('showHints')
    const appearance = readFileSync('frontend/src/appearance.ts', 'utf8')
    expect(appearance).toContain('showHints: true')
  })

  it('leaves the settings cards with no explanatory paragraph of their own', () => {
    // The conversion, pinned. A card that grows its prose back gets a wall of
    // text on a screen the rest of which has none.
    for (const file of [
      'frontend/src/components/ProfileCard.tsx',
      'frontend/src/components/PasskeysCard.tsx',
      'frontend/src/components/AdminModeCard.tsx',
      'frontend/src/components/DigestSettingsCard.tsx',
      'frontend/src/components/NudgeRoutingCard.tsx',
      'frontend/src/components/AppearanceSettings.tsx',
    ]) {
      expect(readFileSync(file, 'utf8'), file).toContain('Explainer')
    }
  })
})

describe('the shapes that were being spelled out by hand', () => {
  const files = (function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const p = join(dir, name)
      return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : []
    })
  // Either separator: `join` writes backslashes on Windows, where a '/ui/'
  // test exempted nothing and failed on the shared components themselves.
  })('frontend/src').filter((f) => !/[\\/]ui[\\/]/.test(f))

  const sources = files.map((f) => [f, readFileSync(f, 'utf8')] as const)

  it('never writes the form label string again', () => {
    // Fifty-nine copies, the most repeated string in the app by a factor of
    // eight. `Field` exported the input and left the thing above it to be
    // typed out every time.
    for (const [f, src] of sources) {
      expect(src, f).not.toContain('block text-xs font-medium text-muted mb-1')
    }
  })

  it('never hand-rolls the card shell again', () => {
    // It had four spellings across roughly twenty uses, differing on padding,
    // on whether rows were divided, and on clipping — which is how a card
    // ends up looking subtly different on two screens for no reason.
    for (const [f, src] of sources) {
      expect(src.replace(/\s+/g, ' '), f).not.toMatch(
        /bg-surface border border-line rounded-xl shadow-card|rounded-xl border border-line bg-surface shadow-card p-/,
      )
    }
  })

  it('keeps one letter-spacing for section captions', () => {
    // `tracking-wide` and `tracking-wider` were both in use, ten against two.
    // A quarter-pixel difference between two lists is drift, not a decision.
    for (const [f, src] of sources) {
      expect(src, f).not.toContain('uppercase tracking-wider')
    }
  })

  it('does not draw a badge with nothing in it', () => {
    // A reply the scan never classified carries an empty label, and the pill
    // rendered anyway: eighteen pixels by six of border and background saying
    // nothing. Found by probing for painted boxes with no text.
    const inbox = readFileSync('frontend/src/components/ReplyInbox.tsx', 'utf8')
    expect(inbox).toMatch(/\{reply\.classLabel \? \(/)
  })
})

describe('density: a thing that is always the same is not information', () => {
  const gigs = readFileSync('frontend/src/pages/GigsPage.tsx', 'utf8')
  const review = readFileSync('frontend/src/pages/ReviewPage.tsx', 'utf8')
  const assetRow = readFileSync('frontend/src/pages/artist/AssetRow.tsx', 'utf8')
  const css = readFileSync('frontend/src/index.css', 'utf8')

  it('asks the data before drawing the Gigs columns nothing fills', () => {
    // `organizer` and `genreFitScore` are empty on all thirty-four production
    // rows because nothing extracts them — two of eight columns holding an
    // em-dash while `name` wrapped to three lines beside them. Asked rather
    // than dropped, because both are editable by hand, so a hard removal
    // would hide something somebody typed.
    expect(gigs).toContain('const showOrganizer =')
    expect(gigs).toContain('const showFit =')
    expect(gigs).toMatch(/\.\.\.\(showOrganizer/)
    expect(gigs).toMatch(/\.\.\.\(showFit/)
  })

  it('measures that against the whole result set, not the filtered view', () => {
    // Otherwise changing a status filter makes columns appear and disappear
    // underneath the cursor.
    // The parameter's own type has parentheses in it, so match the tail.
    expect(gigs).toContain('=> data.some(has)')
  })

  it('does not draw a destructive control on every Gigs row', () => {
    // Thirty-four delete buttons on a screen you open to read. It lives in the
    // expanded row now, beside Edit, which is where somebody who has decided
    // to delete a gig already is.
    expect(gigs).not.toContain('title="Delete"')
    expect(readFileSync('frontend/src/pages/gigs/GigDetail.tsx', 'utf8')).toContain('onDelete')
  })

  it('hides a Review filter that would find nothing, but never the one in use', () => {
    // `Contradictions 0` was a click that costs a redraw to tell you there is
    // nothing there. The active chip and `Everything` always stay, or
    // clearing a filter's last row would make the control you just pressed
    // vanish and take the way back with it.
    expect(review).toMatch(/counts\?\.\[f\.id\] \?\? 0\) > 0 \|\| filter === f\.id \|\| f\.id === 'all'/)
  })

  it('shows an asset review date only when the date is doing work', () => {
    // `assetHealth` already sorts `fresh` from the three states that want
    // something. This printed the date whatever it said, so a bio fine for
    // another eighteen months carried a 2027 date at the weight of the bio.
    expect(assetRow).toMatch(/asset\.reviewBy && asset\.health\.freshness !== 'fresh'/)
  })

  it('keeps row actions visible on a row that is asking for something', () => {
    // The first version hid them unconditionally, which left the press photo
    // with no photographer credit stating its problem and offering no way to
    // fix it. Found by looking at the screen, not by the types.
    expect(assetRow).toMatch(/const quiet =\s*asset\.health\.freshness === 'fresh' && !asset\.health\.problem/)
    expect(assetRow).toMatch(/\$\{quiet \? 'row-actions' : ''\}/)
  })

  it('reveals row actions on hover and on focus, and never hides them on touch', () => {
    // Gated on `(hover: hover)` rather than a Tailwind `hover:` variant: on a
    // touch screen there is no hover and so no way to reveal them, and the
    // default build would hide them on a phone with no way back.
    expect(css).toContain('@media (hover: hover)')
    expect(css).toMatch(/\.row-actions:focus-within/)
    // `opacity`, so the buttons stay in the tab order for `:focus-within` to
    // find. `display: none` would take them out of it.
    expect(css).toMatch(/\.row-actions \{\s*opacity: 0;/)
  })
})

/**
 * Every colour token has to accept an opacity modifier.
 *
 * The tokens were `var(--c-warn-bg)`, a finished colour, and Tailwind cannot
 * put an alpha on one — so for `bg-canvas/90` it emitted no rule at all. That
 * typechecks, builds and renders: the modal backdrop was transparent, so page
 * text showed straight through behind modal text, and the sticky header and
 * every warning banner had no background. Eleven classes, none of them visible
 * as a fault in the source.
 *
 * The fix is two halves that have to agree, so both are checked: the config
 * wraps each variable as `rgb(var(--c-x) / <alpha-value>)`, and the stylesheet
 * stores bare channels for that to wrap. A hex value on the CSS side makes
 * `rgb(#0b0c0b / 0.9)`, which is invalid and every bit as silently transparent.
 */
describe('colour tokens take an opacity modifier', () => {
  // The tokens live in the generated themes.css; index.css reads them.
  const css = readFileSync('frontend/src/themes.css', 'utf8') + readFileSync('frontend/src/index.css', 'utf8')

  it('declares every colour in the Tailwind config with <alpha-value>', async () => {
    const config = (await import('../tailwind.config.js')).default
    const colors = config.theme.extend.colors as Record<string, string>
    const bare = Object.entries(colors).filter(([, v]) => !v.includes('<alpha-value>'))
    expect(bare.map(([k, v]) => `${k}: ${v}`)).toEqual([])
    expect(Object.keys(colors).length).toBeGreaterThan(0)
  })

  it('stores every --c- colour as RGB channels, never a finished colour', () => {
    expect(css.match(/--c-canvas:/g)?.length ?? 0).toBeGreaterThan(5)
    const finished = [...css.matchAll(/(--c-[a-z-]+):\s*([^;]+);/g)]
      .filter(([, , value]) => !/^\d{1,3} \d{1,3} \d{1,3}$/.test(value.trim()))
      .map(([, name, value]) => `${name}: ${value}`)
    expect(finished).toEqual([])
  })

  it('wraps a --c- variable in rgb() wherever it is read directly', () => {
    const naked = [...css.matchAll(/(.{0,4})var\(--c-[a-z-]+\)/g)].filter(([, before]) => !before.endsWith('rgb('))
    expect(naked.map(([m]) => m)).toEqual([])
  })
})

/**
 * A modal's backdrop dims the page; it does not replace it.
 *
 * Seeing where you were is what makes a dialog feel like a detour you can
 * leave rather than a screen you have been moved to. The backdrop was a 90%
 * canvas wash: near-opaque, and in the light theme it lightened the page to
 * white instead of dimming it. `scrim` is dark in both themes, and the page
 * behind stays recognisable through a light blur.
 */
describe('a modal backdrop leaves the page in view', () => {
  const src = readFileSync('frontend/src/components/ui/Modal.tsx', 'utf8')
  const backdrop = src.match(/className="(fixed inset-0[^"]*)"/)?.[1] ?? ''

  it('tints with the scrim, translucently, never with a surface colour', () => {
    const alpha = Number(backdrop.match(/\bbg-scrim\/(\d+)\b/)?.[1])
    expect(alpha, backdrop).toBeGreaterThan(0)
    expect(alpha, backdrop).toBeLessThanOrEqual(60)
    expect(backdrop).not.toMatch(/\bbg-(canvas|surface|raised|sunken)\b/)
  })

  it('softens the page rather than hiding it', () => {
    expect(backdrop).toMatch(/\bbackdrop-blur(-sm|-\[\dpx\])?\b/)
  })

  it('never centres in a way that can push the top out of reach', () => {
    // `items-center` on a scrolling backdrop puts an over-tall dialog's top
    // above the scroll origin. On a phone held sideways that was the title
    // and the Close button, at -40px, with no way to scroll up to them. The
    // panel centres itself with an auto margin, which gives way instead.
    expect(backdrop).not.toMatch(/\bitems-center\b/)
    expect(src).toMatch(/className="[^"]*\bmy-auto\b[^"]*"/)
  })

  it('opens at the top rather than scrolled to fit', () => {
    // Focusing a dialog taller than the screen scrolls it into view, which
    // took the top margin away on a 320×640 phone.
    expect(src).toContain('focus({ preventScroll: true })')
  })
})

/**
 * Nothing is hidden behind a hover a phone cannot make.
 *
 * The notification dismiss button was `opacity-0 group-hover:opacity-100`, so
 * on every touch screen it was invisible: the only way to dismiss a
 * notification on a phone was to tap an empty-looking corner. `row-actions`
 * in index.css does the same job gated on `(hover: hover)`, which is the
 * whole reason it is a media query rather than a Tailwind variant.
 */
describe('a control hidden until hover is shown on a touch screen', () => {
  it('reveals on hover through row-actions, never through a hover variant', () => {
    const offenders = FILES.filter((f) =>
      /\b(group-)?hover:opacity-100\b/.test(withoutComments(readFileSync(f, 'utf8'))),
    )
    expect(offenders).toEqual([])
  })
})

/**
 * Choosing an item on a phone brings the item to you.
 *
 * Below `lg` the queue and the detail stack, and the queue is the whole list,
 * so the detail sat a screen or more below the row you tapped. The tap
 * changed something nobody could see and looked dead. `choose` scrolls the
 * detail into view after it renders; a row wired straight to
 * `setSelectedKey` would typecheck and quietly bring the dead tap back.
 */
describe('the review queue reveals what you chose', () => {
  const src = readFileSync('frontend/src/pages/ReviewPage.tsx', 'utf8')

  it('selects through choose, never by setting the key directly', () => {
    expect(src).toMatch(/onSelect=\{\(\) => choose\(item\.key\)\}/)
    expect(src).not.toMatch(/onSelect=\{\(\) => setSelectedKey/)
  })

  it('scrolls after the chosen item renders, not at the tap', () => {
    // At the tap the page still held the previous detail, and a longer new
    // one stopped short where the old page ended.
    const choose = src.slice(src.indexOf('const choose'), src.indexOf('useEffect(', src.indexOf('const choose')))
    expect(choose).toContain('pendingReveal.current = key')
    expect(choose).not.toMatch(/setSelectedKey\(key\)[\s\S]*reveal\(/)
  })
})

/**
 * FIELD fills its container; a width beside it is a second answer that loses.
 *
 * `${FIELD} w-20` put two widths on one element, and Tailwind emits `w-full`
 * after `w-20`, so the fee's currency select filled its whole column. It
 * could not shrink, and pushed the amount box outside the column — at every
 * width, desktop included, in both gig forms. A fixed width goes on a wrapper
 * and the field fills that.
 */
describe('a FIELD is sized by its container', () => {
  it('never adds a width utility to FIELD, which already says w-full', () => {
    const offenders = FILES.flatMap((f) =>
      [...withoutComments(readFileSync(f, 'utf8')).matchAll(/\$\{FIELD\}[^`]*?(?<![\w-])w-[\w[\]().-]+/g)].map(
        (m) => `${f}: ${m[0]}`,
      ),
    )
    expect(offenders).toEqual([])
  })
})

describe('zero browser-native confirm() calls in the frontend', () => {
  it('uses ConfirmModal or in-place confirmation instead of blocking window.confirm', () => {
    const offenders: string[] = []
    for (const file of FILES) {
      const src = withoutComments(readFileSync(file, 'utf8'))
      const lines = src.split('\n')
      lines.forEach((line, i) => {
        if (/\bwindow\.confirm\s*\(/.test(line) || /\bconfirm\s*\(\s*['"`]/.test(line)) {
          offenders.push(`${file}:${i + 1} ${line.trim()}`)
        }
      })
    }
    expect(offenders).toEqual([])
  })
})

describe('Phase 2 ergonomics and primitives', () => {
  it('supports polymorphism in Banner primitive', () => {
    const surface = readFileSync('frontend/src/components/ui/Surface.tsx', 'utf8')
    expect(surface).toContain("as?: 'div' | 'p'")
    expect(surface).toContain('role?: string')
  })

  it('provides readable triage labels for small screens on DecisionDeck', () => {
    const deck = readFileSync('frontend/src/components/DecisionDeck.tsx', 'utf8')
    expect(deck).toContain('sm:hidden')
  })

  it('tracks character count against the draft\'s own channel in the open panel', () => {
    // The fixed "under 300" hint was for a short-post platform the artist does not
    // use. The limit is the channel's (shared/promoChannels.ts), and a draft with
    // no channel is shown a count and nothing else, since nothing is guessed for it.
    // The count is drawn twice, for the text as it is and for the text being edited.
    const panel = readFileSync('frontend/src/pages/PromoDraftPanel.tsx', 'utf8')
    expect(panel).toContain('draft.content.length')
    expect(panel).toContain('text.length')
    expect(panel).toContain('channelLimit(draft.channel)')
    expect(panel.match(/Over the \{channel\} limit/g)).toHaveLength(2)
    expect(panel).not.toMatch(/fits short post/i)
  })

  it('filters by channel on PromoDraftsPage and sets it in the open panel, with a name on each control', () => {
    const promo = readFileSync('frontend/src/pages/PromoDraftsPage.tsx', 'utf8')
    expect(promo).toContain('aria-label="Filter by channel"')
    const panel = readFileSync('frontend/src/pages/PromoDraftPanel.tsx', 'utf8')
    expect(panel).toMatch(/aria-label=\{`Channel for \$\{label\}`\}/)
    expect(panel).toContain('channel: e.target.value || null')
  })

  it('edits a promo draft in place with an explicit Save, and asks before throwing text away', () => {
    // A change here is read by the agent that writes the next drafts, so it is
    // committed on purpose and not saved on every keystroke; and Cancel with
    // unsaved text is a loss that no Undo covers, so it asks.
    const panel = withoutComments(readFileSync('frontend/src/pages/PromoDraftPanel.tsx', 'utf8'))
    expect(panel).toMatch(/aria-label=\{`Edit \$\{label\}`\}/)
    expect(panel).toContain('disabled={pending || !dirty')
    expect(panel).toContain('Discard your changes?')
    expect(panel).toContain("e.key === 'Escape'")
    // Focus goes back to the button that opened the editor.
    expect(panel).toContain('editButton.current?.focus()')
  })

  it('shows what the artist changed and lets them put it back, asking first because that discards their edit', () => {
    const panel = withoutComments(readFileSync('frontend/src/pages/PromoDraftPanel.tsx', 'utf8'))
    expect(panel).toContain('wasEdited(draft)')
    expect(panel).toContain('Show original')
    expect(panel).toContain('Restore original')
    expect(panel).toMatch(/Restore the original\?/)
    expect(panel).toContain('aria-expanded={showOriginal}')
  })

  it('turns a promo draft down in one press, offers the reasons as optional toggles, and undoes without asking', () => {
    const panel = withoutComments(readFileSync('frontend/src/pages/PromoDraftPanel.tsx', 'utf8'))
    // The same predicate the Worker refuses by, so the screen cannot offer a move it will not make.
    expect(panel).toContain('canReject(draft.status)')
    expect(panel).not.toMatch(/draft\.status\s*[!=]==\s*['"]published['"]/)
    expect(panel).toContain("patch({ status: 'rejected' })")
    // Reversible, so there is no confirm on the way in or on the way out.
    expect(panel).toContain("patch({ status: 'draft' })")
    const reject = panel.slice(panel.indexOf("patch({ status: 'rejected' })") - 200, panel.indexOf("patch({ status: 'rejected' })"))
    expect(reject).not.toContain('confirm(')
    // Reasons come from the shared list, as chips that say whether they are pressed.
    expect(panel).toContain('REJECT_REASONS.map')
    expect(panel).toContain('<ToggleChip')
    expect(panel).toContain('Optional')
    // A control that saves without a button says that it did.
    expect(panel).toContain('role="status"')
    const chip = readFileSync('frontend/src/components/ui/Chip.tsx', 'utf8')
    expect(chip).toContain('aria-pressed={pressed}')
    expect(chip).toContain('max-md:min-h-11')
  })

  it('lays the Promo page out as the open draft beside the list on a desktop, and as an accordion below it', () => {
    // From 1024px the draft is read on the left and the list is on the right. Below it
    // the accordion stays, because two columns on a phone are two slivers. The width is
    // decided in script (useNarrow) so only one of them is mounted, and the open draft
    // is derived from the visible list so a delete or a filter cannot leave the pane empty.
    const page = withoutComments(readFileSync('frontend/src/pages/PromoDraftsPage.tsx', 'utf8'))
    expect(page).toContain('useNarrow()')
    expect(page).toContain('!narrow && selected')
    expect(page).toContain('visible.find((d) => d.id === selectedId) ?? visible[0] ?? null')
    // The draft is first in the grid and the list second.
    expect(page.indexOf('variant="pane"')).toBeLessThan(page.indexOf('aria-label="Promo drafts"'))
    // The list is a column of buttons that say which is open, and a hover that changes something.
    expect(page).toContain("aria-current={isSelected ? 'true' : undefined}")
    expect(page).toContain("isSelected ? 'bg-accent-soft' : 'hover:bg-sunken'")
    // Choosing another draft with typed text asks first, the same question as Cancel.
    expect(page).toContain('unsaved.current')
    expect(page).toContain('Discard your changes?')
    // The pane has Delete in words, since there is room, and the one that is a cross stays in the row.
    expect(page).toMatch(/aria-label=\{`Delete \$\{labelOf\(selected\)\}`\}/)
    const panel = withoutComments(readFileSync('frontend/src/pages/PromoDraftPanel.tsx', 'utf8'))
    expect(panel).toContain("variant?: 'row' | 'pane'")
    expect(panel).toContain('onDirtyChange?.(unsaved)')
  })

  it('explains how the artist\'s edits are used behind an info icon, and not as a paragraph on the panel', () => {
    const panel = withoutComments(readFileSync('frontend/src/pages/PromoDraftPanel.tsx', 'utf8'))
    expect(panel).toContain("useNote('how your edits and rejections are used')")
    expect(panel).toContain('{infoButton}')
    expect(panel).toContain('{explanation}')
  })

  it('provides search input on HelpPage', () => {
    const help = readFileSync('frontend/src/pages/HelpPage.tsx', 'utf8')
    expect(help).toContain('type="search"')
    expect(help).toContain('Search help topics...')
  })

  it('provides summary copy and CSV export on survey ResultsView', () => {
    const results = readFileSync('frontend/src/pages/survey/results/ResultsView.tsx', 'utf8')
    expect(results).toContain('Copy summary')
    expect(results).toContain('Download CSV')
  })

  it('tightens JoinScreen padding and provides a key icon', () => {
    const join = readFileSync('frontend/src/components/JoinScreen.tsx', 'utf8')
    expect(join).toContain('p-4 sm:p-6')
  })
})


/**
 * A filter in a page header has no visible label, so without an `aria-label` it
 * is announced as "combobox" and nothing else. The Gigs stage select and search,
 * the Sync status select and the Artist category select all shipped that way.
 */
function openingTag(src: string, start: number): string {
  let depth = 0
  for (let i = start; i < src.length; i++) {
    const c = src[i]
    if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && depth === 0) return src.slice(start, i + 1)
  }
  return src.slice(start)
}

describe('filter controls have a name', () => {
  it('gives every header filter an aria-label', () => {
    const offenders: string[] = []
    for (const file of FILES.filter((f) => !/[\/]ui[\/]/.test(f))) {
      const src = withoutComments(readFileSync(file, 'utf8'))
      for (const m of src.matchAll(/<(?:Select|select)\b/g)) {
        const tag = openingTag(src, m.index!)
        const isFilter = /\bfilter\b/.test(tag) || /\bFILTER\b/.test(tag)
        // Named by its own attribute, by an id that a label points at, or by
        // sitting inside a <label> that is still open.
        const before = src.slice(Math.max(0, m.index! - 600), m.index!)
        const wrapped = before.lastIndexOf('<label') > before.lastIndexOf('</label>')
        const named = /aria-label(?:ledby)?=/.test(tag) || /\bid=/.test(tag) || wrapped
        if (isFilter && !named) {
          offenders.push(`${file}: ${tag.replace(/\s+/g, ' ').slice(0, 70)}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
