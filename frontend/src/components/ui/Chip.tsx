import type { ButtonHTMLAttributes, ReactNode } from 'react'

/**
 * A chip you press to switch on or off: one reason among several, one filter
 * among several.
 *
 * A native button with `aria-pressed`, so a screen reader says "pressed" and a
 * keyboard reaches it with Tab and sets it with Space. The state is also drawn
 * as a check mark and not only a fill, because a selected chip that differs
 * from an unselected one by tint alone cannot be told apart by somebody who
 * does not see that tint. A phone gets a fingertip's height, as every other
 * control here does.
 */
export function ToggleChip({
  pressed,
  children,
  className = '',
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed' | 'type'> & {
  pressed: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium
                  transition-colors max-md:min-h-11 disabled:opacity-40 disabled:pointer-events-none
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    pressed
                      ? 'border-accent bg-accent-soft text-ink hover:border-accent-hover'
                      : 'border-line-strong bg-surface text-body hover:bg-sunken hover:text-ink'
                  } ${className}`}
      {...rest}
    >
      {pressed && <span aria-hidden="true">✓</span>}
      {children}
    </button>
  )
}
