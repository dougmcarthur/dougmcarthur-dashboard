import { useCallback, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type PromoDraft, type PromoPatch } from '../api'
import { StatusBadge } from '../components/StatusBadge'
import { Chevron } from '../components/Chevron'
import { SkeletonList } from '../components/Skeleton'
import { FILTER } from '../components/ui/Field'
import { Button } from '../components/ui/Button'
import { Banner, Card, EmptyState } from '../components/ui/Surface'
import { PageHeading } from '../components/PageHeading'
import { useNarrow } from '../hooks/useNarrow'
import { useConfirm } from '../components/ui/ConfirmModal'
import { titleLabel } from '../../../shared/humanise'
import { channelLabel } from '../../../shared/promoChannels'
import { PromoDraftPanel } from './PromoDraftPanel'

/** "2026-09" is a key, not a label. */
function monthLabel(m: string): string {
  const [y, mo] = m.split('-').map(Number)
  if (!y || !mo) return m
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** An agent may name a draft like a file (`august-show-run-social`), so the raw title is read here and nowhere else. */
function labelOf(draft: PromoDraft): string {
  return titleLabel(draft.title)
}

/** The line under a draft's title: when it is for, and where it goes. */
function subtitle(d: PromoDraft): string {
  const channel = channelLabel(d.channel)
  return `${monthLabel(d.month)}${channel ? ` · ${channel}` : ''}`
}

const MARK_PUBLISHED_HINT = 'Records that you posted this yourself. Scout does not post it for you.'

export function PromoDraftsPage() {
  const qc = useQueryClient()
  const { confirm, ConfirmDialog } = useConfirm()
  // From 1024px the page is a list with the open draft beside it; below that it is
  // an accordion. Decided in script so only one of them is mounted.
  const narrow = useNarrow()
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const unsaved = useRef(false)
  const onDirtyChange = useCallback((v: boolean) => {
    unsaved.current = v
  }, [])
  const [statusFilter, setStatusFilter] = useState('')
  const [monthFilter, setMonthFilter] = useState('')
  const [channelFilter, setChannelFilter] = useState('')

  const { data = [], isLoading, error } = useQuery({
    queryKey: ['promo'],
    queryFn: api.promo.list,
  })

  const patchMutation = useMutation({
    mutationFn: ({ id, body }: { id: number; body: PromoPatch }) =>
      api.promo.patch(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['promo'] }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.promo.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['promo'] }),
  })

  const toggleExpand = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })

  const markPublished = (id: number) =>
    patchMutation.mutate({ id, body: { status: 'published' } })

  const askDelete = async (draft: PromoDraft, label: string) => {
    const ok = await confirm({
      title: `Delete "${label}"?`,
      description: 'This promo draft will be permanently deleted.',
      destructive: true,
    })
    if (ok) deleteMutation.mutate(draft.id)
  }

  // Every draft is already on the client — this list is not paginated — so
  // filtering here costs nothing and responds instantly. Facets come from the
  // data rather than a hardcoded list, so no option is ever a dead click.
  const statuses = useMemo(
    () => [...new Set(data.map((d) => d.status))].sort(),
    [data],
  )
  const months = useMemo(
    () => [...new Set(data.map((d) => d.month).filter(Boolean))].sort().reverse(),
    [data],
  )

  // A draft from before channels has none, so it is a value of its own when
  // deciding whether there is anything to choose between.
  const channels = useMemo(
    () => [...new Set(data.map((d) => d.channel).filter((c): c is string => !!c))].sort(),
    [data],
  )
  const channelsDiffer = useMemo(() => new Set(data.map((d) => d.channel ?? '')).size > 1, [data])

  const visible = data.filter(
    (d) =>
      (statusFilter === '' || d.status === statusFilter) &&
      (monthFilter === '' || d.month === monthFilter) &&
      (channelFilter === '' || d.channel === channelFilter),
  )
  const filtered = statusFilter !== '' || monthFilter !== '' || channelFilter !== ''
  // The open draft is derived, not stored: delete it or filter it out and the
  // first one left takes its place, so the pane is never pointing at nothing.
  const selected = visible.find((d) => d.id === selectedId) ?? visible[0] ?? null
  const select = async (id: number) => {
    if (id === selected?.id) return
    if (unsaved.current) {
      const discard = await confirm({
        title: 'Discard your changes?',
        description: 'Your edits to this draft have not been saved.',
        confirmLabel: 'Discard',
        destructive: true,
      })
      if (!discard) return
    }
    setSelectedId(id)
  }
  const posted = data.filter((d) => d.status === 'published').length

  if (error) {
    return (
      <Banner>
        Failed to load promo drafts: {(error as Error).message}
      </Banner>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <PageHeading page="promo" title="Promo" />
        {/* Three filters are wider than a phone, so they wrap. */}
        <div className="flex items-center gap-2 flex-wrap">
          {statuses.length > 1 && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className={FILTER}
            >
              <option value="">All statuses</option>
              {statuses.map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </select>
          )}
          {months.length > 1 && (
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              aria-label="Filter by month"
              className={FILTER}
            >
              <option value="">All months</option>
              {months.map((m) => (
                <option key={m} value={m}>{monthLabel(m)}</option>
              ))}
            </select>
          )}
          {channelsDiffer && (
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              aria-label="Filter by channel"
              className={FILTER}
            >
              <option value="">All channels</option>
              {channels.map((c) => (
                <option key={c} value={c}>{channelLabel(c)}</option>
              ))}
            </select>
          )}
          {filtered && (
            <Button variant="neutral"
              onClick={() => { setStatusFilter(''); setMonthFilter(''); setChannelFilter('') }}
            >
              Clear
            </Button>
          )}
        </div>
      </div>

      {isLoading ? (
        <SkeletonList rows={4} />
      ) : !narrow && selected ? (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] gap-4 items-start">
          <Card pad="none" as="section" aria-labelledby="promo-draft-title">
            <div className="flex items-start gap-x-3 gap-y-2 flex-wrap px-6 pt-5 pb-3">
              <div className="flex-1 min-w-0">
                <h2 id="promo-draft-title" className="text-lg font-semibold text-ink break-words">
                  {labelOf(selected)}
                </h2>
                <p className="text-xs text-muted mt-0.5">{subtitle(selected)}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <StatusBadge status={selected.status} />
                {selected.status === 'draft' && (
                  <Button variant="good" size="sm"
                    disabled={patchMutation.isPending}
                    title={MARK_PUBLISHED_HINT}
                    onClick={() => markPublished(selected.id)}
                  >
                    Mark published
                  </Button>
                )}
                <Button variant="quiet" size="sm"
                  disabled={deleteMutation.isPending}
                  onClick={() => void askDelete(selected, labelOf(selected))}
                  className="hover:text-danger-fg hover:bg-danger-bg"
                  aria-label={`Delete ${labelOf(selected)}`}
                >
                  Delete
                </Button>
              </div>
            </div>
            <PromoDraftPanel
              key={selected.id}
              variant="pane"
              draft={selected}
              label={labelOf(selected)}
              pending={patchMutation.isPending}
              confirm={confirm}
              onDirtyChange={onDirtyChange}
              patch={(body, handlers) =>
                patchMutation.mutate({ id: selected.id, body }, handlers)
              }
            />
          </Card>

          {/* The list stays in view while a long draft scrolls, and scrolls on its
              own when there are more drafts than the screen is tall. */}
          <Card pad="none" clip className="sticky top-20">
            <ul
              aria-label="Promo drafts"
              className="divide-y divide-line max-h-[calc(100vh-7rem)] overflow-y-auto"
            >
              {visible.map((draft) => {
                const isSelected = draft.id === selected.id
                return (
                  <li key={draft.id}>
                    <button
                      type="button"
                      onClick={() => void select(draft.id)}
                      aria-current={isSelected ? 'true' : undefined}
                      className={`w-full text-left flex items-center gap-3 px-4 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
                        isSelected ? 'bg-accent-soft' : 'hover:bg-sunken'
                      }`}
                    >
                      <span className="flex-1 min-w-0">
                        <span
                          className={`block text-sm truncate ${
                            isSelected ? 'font-semibold text-ink' : 'font-medium text-body'
                          }`}
                        >
                          {labelOf(draft)}
                        </span>
                        <span className="block text-xs text-muted mt-0.5">{subtitle(draft)}</span>
                      </span>
                      <StatusBadge status={draft.status} />
                    </button>
                  </li>
                )
              })}
            </ul>
          </Card>
        </div>
      ) : (
        <Card pad="none" divided>
          {visible.map((draft) => {
            const isOpen = expanded.has(draft.id)
            // An agent may name a draft like a file (`august-show-run-social`).
            const label = labelOf(draft)
            return (
              <div key={draft.id}>
                <div
                  onClick={() => toggleExpand(draft.id)}
                  className={`flex items-center gap-x-3 gap-y-2 flex-wrap sm:flex-nowrap px-4 py-3 cursor-pointer transition-colors ${
                    isOpen ? 'bg-sunken' : 'hover:bg-sunken'
                  }`}
                >
                  <Chevron open={isOpen} />
                  <div className="flex-1 min-w-[9rem] sm:min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{label}</p>
                    <p className="text-xs text-muted mt-0.5">{subtitle(draft)}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge status={draft.status} />
                    {draft.status === 'draft' && (
                      <Button variant="good" size="sm"
                        disabled={patchMutation.isPending}
                        title={MARK_PUBLISHED_HINT}
                        onClick={(e) => {
                          e.stopPropagation()
                          markPublished(draft.id)
                        }}
                      >
                        Mark published
                      </Button>
                    )}
                    <Button
                      variant="quiet"
                      size="sm"
                      disabled={deleteMutation.isPending}
                      onClick={(e) => {
                        e.stopPropagation()
                        void askDelete(draft, label)
                      }}
                      className="w-6 h-6 p-0 flex items-center justify-center text-muted hover:text-danger-fg hover:bg-danger-bg max-md:w-11 max-md:h-11"
                      title="Delete"
                      aria-label={`Delete ${label}`}
                    >
                      ×
                    </Button>
                  </div>
                </div>

                {isOpen && (
                  <PromoDraftPanel
                    draft={draft}
                    label={label}
                    pending={patchMutation.isPending}
                    confirm={confirm}
                    patch={(body, handlers) =>
                      patchMutation.mutate({ id: draft.id, body }, handlers)
                    }
                  />
                )}
              </div>
            )
          })}
          {visible.length === 0 && (
            <EmptyState>
              {filtered ? 'No drafts match these filters.' : 'No promo drafts.'}
            </EmptyState>
          )}
        </Card>
      )}

      {!isLoading && (
        <p className="text-xs text-muted tabular-nums">
          {filtered
            ? `${visible.length} of ${data.length} ${data.length === 1 ? 'draft' : 'drafts'}`
            : `${data.length} ${data.length === 1 ? 'draft' : 'drafts'}${posted > 0 ? `, ${posted} marked published` : ''}`}
        </p>
      )}
      {ConfirmDialog}
    </div>
  )
}
