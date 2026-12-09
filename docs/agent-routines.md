# Research agents as Claude Code routines

The three research agents — `gig-festival-scan`, `sync-pitch-research` and
`monthly-promo-checkin` — run as scheduled **Claude Code routines**: cloud
sessions on Anthropic's infrastructure, billed to the artist's Claude plan.

## Why they moved again

They were scheduled Claude sessions on one laptop until August 2026, when all
three stopped and nothing noticed for a month. They moved to GitHub Actions,
where `scripts/agents/run.ts` drives them through the Claude API — and pays per
token from API credit. The first two runs spent $20 and filed nothing.

The expensive part is structural, not a bad week. Server-side web search puts
every result into the same request, and the model re-reads the whole growing
context before each next search; with dozens of searches in a sweep and no
prompt caching, that compounds. The second run also hit the SDK's HTTP timeout,
and a timed-out request is retried whole. A pet project with no paying users
does not carry that three times a week.

A routine does the same work on the plan the artist already pays for, with
Claude Code's own web tools, and needs no machine to stay awake. The GitHub
workflow stays as a hand-triggered fallback (`.github/workflows/agents.yml`).

## How a run works

- The routine's saved prompt names an agent and points at
  `scripts/agents/routine.md`. Everything else is in the repository, so a
  change to how an agent behaves is a diff, not an edit in a web form.
- `routine.md` tells the session to read `scripts/agents/prompts/<agent>.md` —
  the same prompts `run.ts` uses — and to reach Scout only through
  `scripts/agents/cli.ts`, which offers the same named tools from the same
  definitions (`scripts/agents/tools.ts`).
- The session finishes with `log_run`, which files the heartbeat
  `shared/taskCadence.ts` measures.

## Three layers, because a routine has a shell

In CI the model only ever held named tools and the script made every request.
A routine is a full Claude Code session: it can run shell commands, and it
reads festival pages written by strangers.

1. **The token never enters the session.** It is stored on the cloud
   environment as an *API credential*; Anthropic's proxy adds the
   `Authorization` header after a request leaves the VM. It is not in the
   environment variables, not in a file, and not something a page can talk the
   session into printing.
2. **The Worker limits what the token can do.** The proxy attaches the
   credential to *any* request for `scout.sundogsmusic.ca`, so hiding it does
   not stop `curl -X DELETE`. An issued token (`agent_tokens`) reaches only the
   routes listed there and nothing else — see `shared/agentRoutes.ts` — and what it may send
   through the create routes is limited too (`src/lib/agentWrites.ts`): only the
   tool's own fields, a row only ever `discovered`, bounded text, a daily
   ceiling, and a 409 for a row already on file. There is no unlimited
   credential any more: the shared `API_TOKEN` was retired.
3. **`cli.ts` is named operations, not a general client.** It is the easy path,
   so the session takes it; the Worker is what holds if it does not.

   That is not hypothetical. On the first routine run every request came back
   401, because Node's `fetch` ignores `HTTPS_PROXY` and so never went through
   the proxy that adds the credential. The session diagnosed it — correctly —
   by calling Scout with its own `node -e "fetch(...)"`, which `routine.md`
   says never to do. A model that is stuck steps outside a "never"; the
   Worker's route list is why that cost nothing. `cli.ts` now re-runs itself
   under `--use-env-proxy` when a proxy is configured, so no session has to go
   looking.

## Going back for a form is not an agent's job

An agent files an opportunity when it finds one, which is often before its
window opens, and it does not return to a row to collect the form. Scout does
that itself on the daily tick (`src/lib/formRevisit.ts`): for a gig the artist
has said yes to, from the day `opens_at` arrives, it re-reads the gig's page,
follows the Apply link and stages the questions. A routine searching the web for
a form would cost plan allowance, need a token that can write an address into a
gig, and leave nothing behind if a run crashed.

What that asks of the agents is in `gig-festival-scan.md`: file `opensAt` when a
page states a day, leave it empty for a month, and point `url` at the page the
Apply link is on rather than the home page. The route list above is unchanged —
nothing here widened what a token may do. See
[application-prep-plan.md](./application-prep-plan.md#going-back-to-a-form-that-was-not-there-the-first-time).

## What is weaker than in CI, said plainly

- **The heartbeat is the agent's job.** `run.ts` posts it in a `finally` that a
  crash cannot skip. A routine that crashes or forgets leaves no row for that
  run. A schedule that *stops* is still caught — `taskCadence` raises a
  critical once it has been quiet longer than its own habit — but a single
  missed run is invisible.
- **A routine can fail before it ever reaches `cli.ts`, and that failure looks
  identical to a quiet week.** On 2026-09-28 the `gig-festival-scan` routine
  fired and found every Bash call refused: Claude Code's own tool-permission
  classifier reported itself overloaded for the whole session, which also
  blocked spawning a subagent to retry and scheduling a later wakeup. Nothing
  in the repository caused it and nothing in the repository could catch it —
  `log_run` never ran, so there is no `failed` row, just an absence, same as
  the August 2026 stoppage this whole setup exists to notice. `taskCadence`
  still catches a *pattern* of this, but not the first missed run. If a
  routine is down and a sweep cannot wait for the next scheduled fire, trigger
  `.github/workflows/agents.yml` by hand from the Actions tab instead — it
  runs through the Claude API rather than through this session's tool
  classifier, so it does not share the failure.
- **What a routine can read, an injected routine could send elsewhere.** The
  environment needs full network access to read festival pages, so the gig
  list and reference documents it reads could be passed to another host by a
  page that hijacked it. Nothing it can read is a credential. It cannot edit or
  delete anything.

## Setting it up

This needs `scripts/agents/cli.ts` on `main`, because a routine clones the
default branch, and migration 0022 applied, because that is where
`agent_tokens` lives.

1. **Issue a token** for the routines, separate from the GitHub fallback's
   (`SCOUT_API_TOKEN`) so either can be revoked without touching the other: **Settings → Agent tokens**, name it
   *Research routines*, and confirm with your passkey. Or, from a terminal:

   ```bash
   npx tsx scripts/issue-agent-token.ts "Research routines" --apply
   ```

   Either way it is shown once. Put it in 1Password; nothing can show it
   again.

2. **Create a cloud environment** at [claude.ai/code](https://claude.ai/code)
   called *Scout agents*, with **Full** network access, no environment
   variables and no setup script. Save it, then open it again for editing —
   credentials can only be added to an environment that exists — and under
   **API credentials** add one:
   - **Name:** Scout
   - **Allowed websites:** `scout.sundogsmusic.ca`
   - **Custom headers:** `Authorization`, prefix `Bearer`, value the token

   Use this environment for nothing else: its credential rides along in every
   session that runs in it.

3. **Create three routines** at
   [claude.ai/code/routines](https://claude.ai/code/routines), each with this
   repository, the *Scout agents* environment, **no connectors**, and a saved
   prompt of the form:

   **No connectors has to be done, not assumed.** The routine form, and the
   API when `mcp_connections` is left out, attach *every* connector on the
   account — this happened when these were first created. A routine may use
   any connector's tools, writes included, without asking, and connector
   traffic goes through Anthropic's servers: around the environment's proxy
   and around the Worker's route list. The Cloudflare connector alone can run
   SQL against production. Remove them all in the form, or send
   `clear_mcp_connections: true`, and check the saved routine lists none.

   > Run the Sun Dogs Music Scout research agent `gig-festival-scan`. Follow
   > `scripts/agents/routine.md` exactly.

   | Agent | When |
   | --- | --- |
   | `gig-festival-scan` | Mondays, 7am Winnipeg |
   | `sync-pitch-research` | Wednesdays, 7am Winnipeg |
   | `monthly-promo-checkin` | The 1st, 7am Winnipeg |
   | `document-reader` | Fridays, 7am Winnipeg |

   **Model: Sonnet 5**, to spend less of the plan's allowance. If a run shows
   it struggling to parse things — `cli.ts` refusing its input again and
   again, fields filed in the wrong place, a deadline or fee misread from a
   page, a report that contradicts what it filed — move that routine to
   Opus 5. The cost of a wrong row is a missed date, which is worth more than
   the allowance.

   `document-reader` does no research. It asks Scout which stage plots and
   tech riders in the library nobody has read (`list_documents_to_read`),
   downloads each with `curl` and opens it with Claude Code's file reader —
   which looks at the page, so a PDF whose words are drawn as shapes reads
   fine — and files a plain-text transcription (`file_document_reading`).
   Scout offers that text to the stage-plot survey as suggestions. It is
   routine-only: `run.ts` cannot hand the model a file and refuses it. A week
   with nothing new to read is one list call and a `log_run`.

4. **Check one.** *Run now* on the routine, then read the run's transcript:
   a green status only means the session started and exited. A new row on
   History is the proof.

## Revoking

**Settings → Agent tokens → Revoke**, or:

```bash
npx tsx scripts/issue-agent-token.ts --revoke <id> --apply
```

Then delete the credential from the environment. The id is printed when the
token is issued and listed by `--list`.
