import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type PromoPatch } from '../api'
import { StatusBadge } from '../components/StatusBadge'
import { Chevron } from '../components/Chevron'
import { SkeletonList } from '../components/Skeleton'
import { FILTER } from '../components/ui/Field'
import { Button } from '../components/ui/Button'
import { Banner, Card, EmptyState } from '../components/ui/Surface'
import { PageHeading } from '../components/PageHeading'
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


export function PromoDraftsPage() {
  const qc = useQueryClient()
  const { confirm, ConfirmDialog } = useConfirm()
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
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
      ) : (
        <Card pad="none" divided>
          {visible.map((draft) => {
            const isOpen = expanded.has(draft.id)
            // An agent may name a draft like a file (`august-show-run-social`).
            const label = titleLabel(draft.title)
            const channel = channelLabel(draft.channel)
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
                    <p className="text-xs text-muted mt-0.5">
                      {monthLabel(draft.month)}
                      {channel ? ` · ${channel}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge status={draft.status} />
                    {draft.status === 'draft' && (
                      <Button variant="good" size="sm"
                        disabled={patchMutation.isPending}
                        title="Records that you posted this yourself. Scout does not post it for you."
                        onClick={(e) => {
                          e.stopPropagation()
                          patchMutation.mutate({ id: draft.id, body: { status: 'published' } })
                        }}
                      >
                        Mark published
                      </Button>
                    )}
                    <Button
                      variant="quiet"
                      size="sm"
                      disabled={deleteMutation.isPending}
                      onClick={async (e) => {
                        e.stopPropagation()
                        const ok = await confirm({
                          title: `Delete "${label}"?`,
                          description: 'This promo draft will be permanently deleted.',
                          destructive: true,
                        })
                        if (ok) deleteMutation.mutate(draft.id)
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
