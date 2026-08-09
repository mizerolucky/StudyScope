import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  ApiError,
  streamQuery,
  streamSummarize,
  type Document,
  type RetrievedChunk,
  type SummarySourceInfo,
  type UsageInfo,
} from './api'
import Composer from './Composer'
import SourcePassage from './SourcePassage'
import { useDelayedLoading } from './useDelayedLoading'

type TurnStatus = 'streaming' | 'done' | 'error'
type TurnKind = 'question' | 'summary'

interface Turn {
  id: string
  kind: TurnKind
  question?: string
  answer: string
  sources: RetrievedChunk[]
  summaryInfo: SummarySourceInfo | null
  status: TurnStatus
  error: string | null
}

// The generated answer is the app's one long-form reading surface: serif
// body font, 17px/1.7 line-height, capped at 68 characters per line for
// readability — everything else (buttons, labels, chrome) stays the
// default interface sans so the answer visually reads as "the document
// speaking," not as another UI control.
const MARKDOWN_CLASSES =
  'max-w-full min-w-0 sm:max-w-[68ch] break-words font-body text-[17px] leading-[1.7] ' +
  '[&_p]:mb-4 [&_p:last-child]:mb-0 ' +
  '[&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-5 ' +
  '[&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-5 ' +
  '[&_li]:mb-1 ' +
  '[&_h1]:mb-2 [&_h1]:mt-4 [&_h1]:font-display [&_h1]:text-xl [&_h1]:font-semibold ' +
  '[&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-semibold ' +
  '[&_h3]:mb-1 [&_h3]:mt-3 [&_h3]:font-display [&_h3]:text-base [&_h3]:font-semibold ' +
  '[&_strong]:font-semibold ' +
  '[&_code]:rounded [&_code]:bg-surface-raised [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em] ' +
  // Code BLOCKS (<pre><code>) get their own horizontal scroll container
  // instead of ever pushing the page wider — pre already sets
  // white-space: pre, which is exactly what would otherwise overflow.
  '[&_pre]:mb-4 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-surface-raised [&_pre]:p-3 ' +
  '[&_pre_code]:bg-transparent [&_pre_code]:p-0'

function ThinkingIndicator() {
  return (
    <div className="flex items-center gap-1 py-1">
      <span className="h-2 w-2 animate-bounce rounded-full bg-text-muted [animation-delay:-0.3s]" />
      <span className="h-2 w-2 animate-bounce rounded-full bg-text-muted [animation-delay:-0.15s]" />
      <span className="h-2 w-2 animate-bounce rounded-full bg-text-muted" />
    </div>
  )
}

// A plain disclosure rather than native <details> — <details> content stays
// mounted (just display:none) while collapsed, and re-triggering a CSS
// animation reliably on every single re-open (not just the first) is much
// simpler to guarantee with an explicit remount than to rely on native
// display-toggle animation-restart behaviour. The `key` forces exactly
// that: a fresh SourcePassage subtree — and therefore a fresh sweep — each
// time it opens.
function SourcesDisclosure({ chunks, showFilenames }: { chunks: RetrievedChunk[]; showFilenames: boolean }) {
  const [open, setOpen] = useState(false)
  const [openCount, setOpenCount] = useState(0)

  const toggle = () => {
    setOpen((prev) => {
      if (!prev) setOpenCount((count) => count + 1)
      return !prev
    })
  }

  return (
    <div className="mt-4 border-t border-border pt-3">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="font-mono text-[11px] uppercase tracking-wider text-text-muted hover:text-text"
      >
        Sources ({chunks.length})
      </button>

      {open && (
        <ul key={openCount} className="mt-3 space-y-4">
          {chunks.map((chunk, rank) => (
            <SourcePassage
              key={`${chunk.document_id}-${chunk.chunk_index}`}
              chunk={chunk}
              rank={rank}
              showFilename={showFilenames}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function TurnView({ turn, showFilenames }: { turn: Turn; showFilenames: boolean }) {
  const isThinking = turn.status === 'streaming' && !turn.answer
  // In practice a response almost always takes longer than this anyway
  // (retrieval + time-to-first-token), but an unusually fast one shouldn't
  // flash the indicator on and off.
  const showThinking = useDelayedLoading(isThinking, 200)

  return (
    <div>
      {turn.kind === 'question' && turn.question && (
        <p className="mb-2 text-sm font-medium text-text">{turn.question}</p>
      )}
      {turn.kind === 'summary' && <p className="mb-2 text-sm font-medium text-text">Summary</p>}

      <div className="rounded-lg border border-border bg-surface-raised p-5">
        {turn.error && <p className="text-sm text-red-600 dark:text-red-400">{turn.error}</p>}

        {showThinking && <ThinkingIndicator />}

        {turn.answer && (
          <div className={MARKDOWN_CLASSES}>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{turn.answer}</ReactMarkdown>
            {turn.status === 'streaming' && (
              <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-text-muted align-middle" />
            )}
          </div>
        )}

        {turn.kind === 'question' && turn.sources.length > 0 && (
          <SourcesDisclosure chunks={turn.sources} showFilenames={showFilenames} />
        )}

        {turn.kind === 'summary' && turn.summaryInfo && (
          <p className="mt-4 border-t border-border pt-3 font-mono text-xs text-text-muted">
            Summarised from {turn.summaryInfo.chunk_count} chunks
            {turn.summaryInfo.min_page != null && turn.summaryInfo.max_page != null
              ? ` across pages ${turn.summaryInfo.min_page}–${turn.summaryInfo.max_page}`
              : ''}
            .
          </p>
        )}
      </div>
    </div>
  )
}

interface QueryViewProps {
  docs: Document[] // all guaranteed status === 'ready', length >= 1
  maxSummaryChunks: number | null
  usage: UsageInfo | undefined
  // Fired when the backend 404s a document that's currently selected here —
  // it existed a moment ago but was deleted (e.g. from another tab). App.tsx
  // owns clearing the stale selection and surfacing a message once this view
  // unmounts as a result.
  onDocumentUnavailable: () => void
}

const SCROLL_BOTTOM_THRESHOLD = 100

export default function QueryView({ docs, maxSummaryChunks, usage, onDocumentUnavailable }: QueryViewProps) {
  const queryClient = useQueryClient()
  const isMulti = docs.length > 1
  // Stable across re-renders as long as the underlying set of ids hasn't changed,
  // even though `docs` itself is a freshly-filtered array on every render.
  const docsKey = docs
    .map((doc) => doc.id)
    .sort()
    .join(',')

  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [autoScroll, setAutoScroll] = useState(true)
  const abortRef = useRef<AbortController | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const composerWrapperRef = useRef<HTMLDivElement>(null)
  // The composer's real height, not a guessed constant — it varies with
  // safe-area-inset-bottom, multi-line growth, and the doc-count chip
  // appearing, and everything anchored above it (jump-to-latest, the
  // gradient fade, the scroll container's own bottom padding) needs to
  // track that or risk sitting behind the input bar instead of above it.
  const [composerHeight, setComposerHeight] = useState(0)

  useEffect(() => {
    const el = composerWrapperRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) setComposerHeight(entry.contentRect.height)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Switching the selected document set starts a fresh conversation and cancels
  // any in-flight stream.
  useEffect(() => {
    abortRef.current?.abort()
    setTurns([])
    setQuestion('')
    setAutoScroll(true)
  }, [docsKey])

  // An instant jump (rather than an animated scrollIntoView) fires exactly one
  // 'scroll' event reflecting the already-final position — so handleScroll can
  // never misread our own auto-scroll, mid-animation, as the user scrolling away.
  const scrollToBottom = () => {
    const el = scrollContainerRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }

  // Only follow new content while the user is already at (or near) the bottom —
  // otherwise appending tokens would yank them back down mid-read.
  // composerHeight is also a dependency: it changes when the on-screen
  // keyboard opens/closes or the textarea grows, both of which shift where
  // "the bottom" actually is, so a pinned conversation needs to re-snap.
  useEffect(() => {
    if (autoScroll) {
      scrollToBottom()
    }
  }, [turns, autoScroll, composerHeight])

  const handleScroll = () => {
    const el = scrollContainerRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    setAutoScroll(distanceFromBottom < SCROLL_BOTTOM_THRESHOLD)
  }

  const jumpToLatest = () => {
    setAutoScroll(true)
    scrollToBottom()
  }

  const isStreaming = turns.some((turn) => turn.status === 'streaming')
  const totalChunks = docs.reduce((sum, doc) => sum + doc.chunk_count, 0)
  const queriesExhausted = usage != null && usage.query_used >= usage.query_limit
  const summariesExhausted = usage != null && usage.summary_used >= usage.summary_limit
  const summaryDisabled =
    isMulti || (maxSummaryChunks != null && totalChunks > maxSummaryChunks) || summariesExhausted
  const summaryTooltip = isMulti
    ? 'Summarise is only available for a single document. Select just one document to summarise it.'
    : maxSummaryChunks != null && totalChunks > maxSummaryChunks
      ? `This document has ${totalChunks} chunks, which exceeds the ${maxSummaryChunks}-chunk limit for a full summary. Try asking about a specific topic instead.`
      : summariesExhausted
        ? `You've used all ${usage!.summary_limit} of today's summaries. This resets at midnight UTC.`
        : undefined
  const sendPlaceholder = queriesExhausted
    ? `You've used all ${usage!.query_limit} of today's queries — resets at midnight UTC.`
    : 'Ask about your documents...'

  const updateTurn = (id: string, patch: Partial<Turn>) => {
    setTurns((prev) => prev.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)))
  }

  const appendToken = (id: string, text: string) => {
    setTurns((prev) =>
      prev.map((turn) => (turn.id === id ? { ...turn, answer: turn.answer + text } : turn)),
    )
  }

  const runTurn = (turn: Turn, run: (signal: AbortSignal) => Promise<void>) => {
    setTurns((prev) => [...prev, turn])
    setAutoScroll(true)
    const controller = new AbortController()
    abortRef.current = controller

    run(controller.signal)
      .then(() => updateTurn(turn.id, { status: 'done' }))
      .catch((err: Error) => {
        // A user-initiated Stop keeps whatever text has already arrived.
        if (err.name === 'AbortError') {
          updateTurn(turn.id, { status: 'done' })
          return
        }
        // A document that was selected a moment ago 404s once it's been
        // deleted from another tab — the parent clears the now-stale
        // selection, which unmounts this view, so the friendly message
        // shows up wherever the user lands rather than here.
        if (err instanceof ApiError && err.status === 404) {
          onDocumentUnavailable()
          return
        }
        updateTurn(turn.id, { status: 'error', error: err.message })
      })
      // Every attempt — successful or not (a 429 is exactly the case where
      // the sidebar's displayed count is now stale) — may have changed
      // today's usage, so refresh it regardless of outcome.
      .finally(() => queryClient.invalidateQueries({ queryKey: ['usage'] }))
  }

  const onSend = () => {
    if (!question.trim() || isStreaming || queriesExhausted) return

    const id = crypto.randomUUID()
    const askedQuestion = question
    const documentIds = docs.map((doc) => doc.id)
    setQuestion('')

    runTurn(
      {
        id,
        kind: 'question',
        question: askedQuestion,
        answer: '',
        sources: [],
        summaryInfo: null,
        status: 'streaming',
        error: null,
      },
      (signal) =>
        streamQuery(documentIds, askedQuestion, signal, {
          onSources: (chunks) => updateTurn(id, { sources: chunks }),
          onToken: (text) => appendToken(id, text),
          onError: (message) => updateTurn(id, { error: message }),
        }),
    )
  }

  const onSummarize = () => {
    if (isStreaming || summaryDisabled) return

    const id = crypto.randomUUID()
    runTurn(
      { id, kind: 'summary', answer: '', sources: [], summaryInfo: null, status: 'streaming', error: null },
      (signal) =>
        streamSummarize(docs[0].id, signal, {
          onSources: (info) => updateTurn(id, { summaryInfo: info }),
          onToken: (text) => appendToken(id, text),
          onError: (message) => updateTurn(id, { error: message }),
        }),
    )
  }

  const onStop = () => {
    abortRef.current?.abort()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-border px-6 py-4">
        {isMulti ? (
          <>
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Asking across {docs.length} documents
            </h2>
            <p className="truncate font-mono text-xs text-text-muted">
              {docs.map((doc) => doc.filename).join(', ')}
            </p>
          </>
        ) : (
          <>
            <h2 className="truncate font-display text-lg font-semibold tracking-tight">
              {docs[0].filename}
            </h2>
            <p className="font-mono text-xs text-text-muted">
              Ready · {docs[0].chunk_count} {docs[0].chunk_count === 1 ? 'chunk' : 'chunks'}
            </p>
          </>
        )}
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          style={{ paddingBottom: `${composerHeight + 32}px` }}
          className="h-full overflow-y-auto px-6 pt-4"
        >
          {turns.length === 0 ? (
            <p className="text-sm text-text-muted">
              Ask a question{isMulti ? ' across these documents' : ''} or summarise{' '}
              {isMulti ? 'a single document' : 'this document'} to get started.
            </p>
          ) : (
            <div className="space-y-6">
              {turns.map((turn) => (
                <TurnView key={turn.id} turn={turn} showFilenames={isMulti} />
              ))}
            </div>
          )}
        </div>

        {!autoScroll && (
          <button
            onClick={jumpToLatest}
            style={{ bottom: `${composerHeight + 16}px` }}
            className="absolute left-1/2 -translate-x-1/2 rounded-full border border-border bg-accent px-4 py-1.5 text-xs font-medium text-accent-foreground transition-opacity hover:opacity-90"
          >
            ↓ Jump to latest
          </button>
        )}

        {/* Fades scrolled-under content into the pane background before it
            reaches the composer, rather than clipping it abruptly. */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-surface via-surface/80 to-transparent"
          style={{ height: `${composerHeight + 48}px` }}
        />

        <div
          ref={composerWrapperRef}
          className="absolute inset-x-0 bottom-0 px-6 pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <div className="mx-auto max-w-3xl">
            <Composer
              key={docsKey}
              value={question}
              onChange={setQuestion}
              onSend={onSend}
              onStop={onStop}
              onSummarize={onSummarize}
              isStreaming={isStreaming}
              placeholder={sendPlaceholder}
              sendDisabled={queriesExhausted}
              documentCount={docs.length}
              summaryDisabled={summaryDisabled}
              summaryTooltip={summaryTooltip}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
