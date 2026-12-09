import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PromoDraft, PromoPatch } from '../api'
import { Button } from '../components/ui/Button'
import { ToggleChip } from '../components/ui/Chip'
import { FILTER, Input, Textarea } from '../components/ui/Field'
import { useNote } from '../components/ui/Explainer'
import type { ConfirmOptions } from '../components/ui/ConfirmModal'
import { CopyButton } from '../components/CopyButton'
import { PROMO_CHANNELS, channelLabel, channelLimit, isPromoChannel } from '../../../shared/promoChannels'
import {
  REJECT_NOTE_MAX,
  REJECT_REASONS,
  canReject,
  parseRejectReasons,
  wasEdited,
} from '../../../shared/promoFeedback'

type Saving = 'idle' | 'saved' | 'failed'

export interface PromoDraftPanelProps {
  draft: PromoDraft
  /** The name a screen reader and a dialog use for this draft. */
  label: string
  /** Sends a change. The handlers run when it has been saved, or has not. */
  patch: (body: PromoPatch, handlers?: { onSuccess?: () => void; onError?: () => void }) => void
  pending: boolean
  confirm: (options: ConfirmOptions) => Promise<boolean>
  /**
   * `row` is the panel opened under a list row, on its own tinted ground. `pane` is
   * the panel as the whole of a screen's detail side: the card around it is its
   * surface, so it draws none, and the text is set larger because it is what the
   * page is for.
   */
  variant?: 'row' | 'pane'
  /** Called with whether there is typed text that saving or cancelling would settle. */
  onDirtyChange?: (unsaved: boolean) => void
}

/**
 * One open draft: its text, and what the artist can do with it.
 *
 * Three things go back to the agent that writes the next ones (see
 * `shared/promoFeedback.ts`), so each is made cheap to do and its result is kept
 * where it can be seen:
 *
 * - **Edit** is in place, with Save and Cancel rather than saving as you type: a
 *   change here is read by the agent, so it is committed on purpose. Save
 *   stays disabled until the text differs, and Cancel with unsaved text asks
 *   first, because that is a loss no Undo covers.
 * - **Reject** is one press. It writes at once, then offers reasons as chips and
 *   a note, all optional and each saved as it is set. There is no confirmation,
 *   because it is reversible: Undo is on the same panel.
 * - **Original** is a toggle, not a diff. A caption is a few lines, and the
 *   artist wrote the change a moment ago; what they need is the way back.
 */
export function PromoDraftPanel({
  draft,
  label,
  patch,
  pending,
  confirm,
  variant = 'row',
  onDirtyChange,
}: PromoDraftPanelProps) {
  const pane = variant === 'pane'
  const rejected = draft.status === 'rejected'
  const edited = wasEdited(draft)
  const channel = channelLabel(draft.channel)
  const limit = channelLimit(draft.channel)

  const { button: infoButton, note } = useNote('how your edits and rejections are used')

  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [showOriginal, setShowOriginal] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)

  const dirty = text.trim() !== draft.content.trim()

  // Tell the screen when leaving would lose typed text, so choosing another
  // draft can ask first. Cleared on unmount, or a closed panel would hold it.
  const unsaved = editing && dirty
  useEffect(() => {
    onDirtyChange?.(unsaved)
  }, [unsaved, onDirtyChange])
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])

  // Put focus back on the button that opened the editor, so a keyboard user
  // is not dropped at the top of the page when it closes.
  const editButton = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus()
    wasEditing.current = editing
  }, [editing])

  const startEdit = () => {
    setText(draft.content)
    setSaveFailed(false)
    setEditing(true)
  }

  const save = () => {
    setSaveFailed(false)
    patch(
      { content: text.trim() },
      { onSuccess: () => setEditing(false), onError: () => setSaveFailed(true) },
    )
  }

  const cancel = async () => {
    if (dirty) {
      const discard = await confirm({
        title: 'Discard your changes?',
        description: `Your edits to "${label}" have not been saved.`,
        confirmLabel: 'Discard',
        destructive: true,
      })
      if (!discard) return
    }
    setEditing(false)
  }

  const restore = async () => {
    const ok = await confirm({
      title: 'Restore the original?',
      description: 'Your edits to this draft will be replaced with the text that was first written.',
      confirmLabel: 'Restore',
    })
    if (ok && draft.originalContent) {
      patch({ content: draft.originalContent }, { onSuccess: () => setShowOriginal(false) })
    }
  }

  const explanation = note(
    'The next time Scout writes promo drafts, it reads what you did here. Change a draft and it sees both versions. ' +
      'Reject one, with a reason if you have one, and it sees what to avoid. Nothing is posted for you.',
  )

  return (
    <div
      className={
        pane
          ? 'px-6 pb-6 pt-1 space-y-4'
          : 'px-6 pb-5 pt-3 bg-sunken border-t border-line space-y-3'
      }
    >
      {editing ? (
        <div className="space-y-2">
          <Textarea
            aria-label={`Edit ${label}`}
            value={text}
            rows={Math.min(16, Math.max(6, text.split('\n').length + 2))}
            autoFocus
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                void cancel()
              }
            }}
          />
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap text-xs text-muted tabular-nums">
              <span>
                {text.length.toLocaleString()} characters
                {limit !== null ? ` of ${limit.toLocaleString()}` : ''}
              </span>
              {limit !== null && text.length > limit && (
                <span className="text-danger-fg">Over the {channel} limit</span>
              )}
              {saveFailed && <span className="text-danger-fg">Could not save. Try again.</span>}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                disabled={pending || !dirty || text.trim() === ''}
                onClick={save}
              >
                Save
              </Button>
              <Button variant="neutral" size="sm" onClick={() => void cancel()}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <p
          className={`${pane ? 'text-base' : 'text-sm'} leading-relaxed whitespace-pre-wrap ${
            rejected ? 'text-muted' : 'text-body'
          }`}
        >
          {draft.content}
        </p>
      )}

      {edited && !editing && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap text-xs text-muted">
            <span>Edited</span>
            <Button
              variant="quiet"
              size="sm"
              aria-expanded={showOriginal}
              onClick={() => setShowOriginal((v) => !v)}
            >
              {showOriginal ? 'Hide original' : 'Show original'}
            </Button>
            <Button variant="quiet" size="sm" disabled={pending} onClick={() => void restore()}>
              Restore original
            </Button>
          </div>
          {showOriginal && (
            <div className="rounded-md border border-line bg-surface px-3 py-2 space-y-1">
              <p className="text-xs font-medium text-muted">Original draft</p>
              <p className="text-sm text-body leading-relaxed whitespace-pre-wrap">
                {draft.originalContent}
              </p>
            </div>
          )}
        </div>
      )}

      {rejected ? (
        <RejectedFeedback
          draft={draft}
          label={label}
          patch={patch}
          pending={pending}
          infoButton={infoButton}
        />
      ) : (
        !editing && (
          <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
            <div className="flex items-center gap-2 flex-wrap text-xs text-muted tabular-nums">
              <select
                value={draft.channel ?? ''}
                disabled={pending}
                onChange={(e) => patch({ channel: e.target.value || null })}
                aria-label={`Channel for ${label}`}
                className={FILTER}
              >
                <option value="">No channel</option>
                {PROMO_CHANNELS.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
                {draft.channel && !isPromoChannel(draft.channel) && (
                  <option value={draft.channel}>{channel}</option>
                )}
              </select>
              <span>
                {draft.content.length.toLocaleString()} characters
                {limit !== null ? ` of ${limit.toLocaleString()}` : ''}
              </span>
              {limit !== null && draft.content.length > limit && (
                <span className="text-danger-fg">Over the {channel} limit</span>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {infoButton}
              <Button ref={editButton} variant="neutral" size="sm" onClick={startEdit}>
                Edit
              </Button>
              <CopyButton text={draft.content} label={`Copy ${label}`}>
                Copy draft
              </CopyButton>
              {canReject(draft.status) && (
                <Button
                  variant="quiet"
                  size="sm"
                  disabled={pending}
                  title="Turn this draft down. You can say why, and undo it."
                  aria-label={`Reject ${label}`}
                  onClick={() => patch({ status: 'rejected' })}
                >
                  Reject
                </Button>
              )}
            </div>
          </div>
        )
      )}
      {explanation}
    </div>
  )
}

/**
 * What to ask once a draft has been turned down.
 *
 * The reasons are a short closed list, because the agent can act on "reads
 * choppy" and cannot act on a click, and every one is optional: the rejection
 * is already saved, so this is an offer and not a form. Each choice is written
 * as it is made, and the line under it says so, since a control that saves
 * without a button is one the person cannot otherwise tell has saved.
 */
function RejectedFeedback({
  draft,
  label,
  patch,
  pending,
  infoButton,
}: Pick<PromoDraftPanelProps, 'draft' | 'label' | 'patch' | 'pending'> & {
  infoButton: ReactNode
}) {
  const stored = parseRejectReasons(draft.rejectReasons)
  const [reasons, setReasons] = useState<string[]>(stored)
  const [note, setNote] = useState(draft.rejectNote ?? '')
  const [saving, setSaving] = useState<Saving>('idle')

  // The server's copy wins once it arrives, so two tabs agree.
  useEffect(() => setReasons(parseRejectReasons(draft.rejectReasons)), [draft.rejectReasons])
  useEffect(() => setNote(draft.rejectNote ?? ''), [draft.rejectNote])

  const handlers = {
    onSuccess: () => setSaving('saved'),
    onError: () => setSaving('failed'),
  }

  const toggle = (id: string) => {
    const next = reasons.includes(id) ? reasons.filter((r) => r !== id) : [...reasons, id]
    setReasons(next)
    setSaving('idle')
    patch({ rejectReasons: next }, {
      onSuccess: handlers.onSuccess,
      onError: () => {
        setReasons(stored)
        handlers.onError()
      },
    })
  }

  const saveNote = () => {
    if (note.trim() === (draft.rejectNote ?? '').trim()) return
    setSaving('idle')
    patch({ rejectNote: note.trim() || null }, handlers)
  }

  return (
    <div className="space-y-2 pt-1">
      <p className="text-sm font-medium text-ink">
        What was off? <span className="text-xs font-normal text-muted">Optional</span>
      </p>
      <div role="group" aria-label={`What was off with ${label}`} className="flex flex-wrap gap-2">
        {REJECT_REASONS.map((r) => (
          <ToggleChip key={r.id} pressed={reasons.includes(r.id)} onClick={() => toggle(r.id)}>
            {r.label}
          </ToggleChip>
        ))}
      </div>
      <Input
        aria-label={`Anything else about ${label}`}
        placeholder="Anything else?"
        maxLength={REJECT_NOTE_MAX}
        value={note}
        onChange={(e) => {
          setNote(e.target.value)
          setSaving('idle')
        }}
        onBlur={saveNote}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
      <div className="flex items-center justify-between flex-wrap gap-2">
        <p
          role="status"
          aria-live="polite"
          className={`text-xs min-h-[1rem] ${saving === 'failed' ? 'text-danger-fg' : 'text-muted'}`}
        >
          {saving === 'saved' ? 'Saved' : saving === 'failed' ? 'Could not save. Try again.' : ''}
        </p>
        <div className="flex items-center gap-2">
          {infoButton}
          <Button
            variant="neutral"
            size="sm"
            disabled={pending}
            title="Put this draft back in your drafts."
            aria-label={`Undo reject for ${label}`}
            onClick={() => patch({ status: 'draft' })}
          >
            Undo reject
          </Button>
        </div>
      </div>
    </div>
  )
}
