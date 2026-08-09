import { useEffect, useRef, type KeyboardEvent } from 'react'

const MAX_LINES = 8

function ArrowUpIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
      <path
        fillRule="evenodd"
        d="M10 17a.75.75 0 0 1-.75-.75V5.612L5.29 9.77a.75.75 0 0 1-1.08-1.04l5.25-5.5a.75.75 0 0 1 1.08 0l5.25 5.5a.75.75 0 1 1-1.08 1.04l-3.96-4.158V16.25A.75.75 0 0 1 10 17Z"
        clipRule="evenodd"
      />
    </svg>
  )
}

function StopIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-3 w-3">
      <rect x="3" y="3" width="14" height="14" rx="3" />
    </svg>
  )
}

interface ComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  onSummarize: () => void
  isStreaming: boolean
  placeholder: string
  // Distinct from isStreaming: true when the daily query quota is already
  // spent, so there's no point letting the user try (and no way to word
  // that inside the send icon itself) — the placeholder carries the reason.
  sendDisabled?: boolean
  documentCount: number
  summaryDisabled: boolean
  summaryTooltip?: string
}

export default function Composer({
  value,
  onChange,
  onSend,
  onStop,
  onSummarize,
  isStreaming,
  placeholder,
  sendDisabled,
  documentCount,
  summaryDisabled,
  summaryTooltip,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Autofocus once per mount — QueryView remounts this component (via a
  // `key` tied to the selected document set) whenever that set changes, so
  // this also covers "autofocus when a document is selected".
  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  // Recomputed on every value change (typing, or the parent resetting to ''
  // after sending) rather than only on input events, so a programmatic
  // clear collapses the textarea back to one line too.
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 20
    const maxHeight = lineHeight * MAX_LINES
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden'
  }, [value])

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      onSend()
    }
  }

  const canSend = value.trim().length > 0

  return (
    <div className="rounded-3xl border border-border bg-surface-raised px-4 py-3 focus-within:ring-2 focus-within:ring-accent">
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={isStreaming || sendDisabled}
        rows={1}
        // text-base (16px), not text-sm — anything smaller makes iOS Safari
        // zoom the page in on focus.
        className="no-own-focus-ring block w-full resize-none border-0 bg-transparent text-base leading-relaxed text-text outline-none placeholder:text-text-muted disabled:opacity-60"
      />

      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {/* Same invisible-hit-target pattern as the send/stop button: the
              button's own box is 44px tall for touch, the visible pill
              inside stays its original compact size. */}
          <button
            type="button"
            onClick={onSummarize}
            disabled={isStreaming || summaryDisabled}
            title={summaryTooltip}
            className="group flex min-h-11 items-center disabled:cursor-not-allowed"
          >
            <span className="rounded-full border border-border px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-text-muted transition-colors group-hover:bg-surface group-hover:text-text group-disabled:opacity-50">
              Summarise
            </span>
          </button>
          {documentCount > 1 && (
            <span className="rounded-full bg-surface px-2 py-1 font-mono text-[11px] uppercase tracking-wider text-text-muted">
              {documentCount} documents
            </span>
          )}
        </div>

        {/* The button itself is a 44px hit target (WCAG/iOS minimum); the
            visible circle inside it stays the original 32px — negative
            margin keeps that circle from shifting the row's layout, so only
            the (invisible) tappable area grows. */}
        {isStreaming ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop"
            title="Stop"
            className="-m-1.5 flex h-11 w-11 shrink-0 items-center justify-center"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <StopIcon />
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onSend}
            disabled={!canSend || sendDisabled}
            aria-label="Send"
            title="Send"
            className="-m-1.5 flex h-11 w-11 shrink-0 items-center justify-center"
          >
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-opacity ${
                !canSend || sendDisabled
                  ? 'bg-surface text-text-muted'
                  : 'bg-accent text-accent-foreground hover:opacity-90'
              }`}
            >
              <ArrowUpIcon />
            </span>
          </button>
        )}
      </div>
    </div>
  )
}
