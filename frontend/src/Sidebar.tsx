import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { Document, UsageInfo } from './api'
import CircularProgress from './CircularProgress'
import SignInForm from './SignInForm'
import ThemeToggle from './ThemeToggle'
import { useDelayedLoading } from './useDelayedLoading'

export interface PendingUpload {
  localId: string
  filename: string
  progress: number
}

const STATUS_DOT: Record<string, string> = {
  failed: 'bg-red-500 dark:bg-red-400',
  cancelled: 'bg-text-muted',
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
      <path
        fillRule="evenodd"
        d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 1 0 .23 1.482l.149-.022.841 10.518A2.75 2.75 0 0 0 7.596 19h4.807a2.75 2.75 0 0 0 2.742-2.53l.841-10.52.149.023a.75.75 0 0 0 .23-1.482A41.03 41.03 0 0 0 14 4.193V3.75A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l-.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z"
        clipRule="evenodd"
      />
    </svg>
  )
}

function XIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
      <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
    </svg>
  )
}

// Mirrors the real row's shape (leading dot, title bar, count bar) so the
// list's size/position doesn't jump once real data replaces it.
function DocumentRowSkeleton() {
  return (
    <li className="flex min-h-11 items-center gap-2 rounded-md px-2 py-2" aria-hidden="true">
      <div className="skeleton h-3.5 w-3.5 shrink-0 rounded-full" />
      <div className="skeleton h-3.5 min-w-0 flex-1 rounded" />
      <div className="skeleton h-3 w-5 shrink-0 rounded" />
    </li>
  )
}

interface SidebarProps {
  documents: Document[]
  documentsLoading: boolean
  documentsError: boolean
  onRetryDocuments: () => void
  pendingUploads: PendingUpload[]
  onCancelUpload: (localId: string) => void
  selectedIds: Set<string>
  onToggleSelect: (id: string) => void
  viewingId: string | null
  onViewNonReady: (id: string) => void
  onDelete: (id: string) => void
  deletingId: string | null
  deleteError: { id: string; message: string } | null
  onUploadFiles: (files: File[]) => void
  isOpen: boolean
  onClose: () => void
  session: Session | null
  onSignOut: () => void
  usage: UsageInfo | undefined
}

export default function Sidebar({
  documents,
  documentsLoading,
  documentsError,
  onRetryDocuments,
  pendingUploads,
  onCancelUpload,
  selectedIds,
  onToggleSelect,
  viewingId,
  onViewNonReady,
  onDelete,
  deletingId,
  deleteError,
  onUploadFiles,
  isOpen,
  onClose,
  session,
  onSignOut,
  usage,
}: SidebarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  // Only one delete can be in flight at a time (deletingId), so one timer
  // for the whole list is enough — no need to delay per-row.
  const showDeletingIndicator = useDelayedLoading(deletingId !== null, 200)

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    if (files.length > 0) onUploadFiles(files)
    event.target.value = ''
  }

  // Both effects are no-ops whenever isOpen is false, which on desktop
  // (md:) it structurally always is in a way that matters — the drawer
  // transform there is overridden to always-visible regardless of state.
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  useEffect(() => {
    if (!isOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [isOpen])

  return (
    <>
      {isOpen && (
        <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={onClose} aria-hidden="true" />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 shrink-0 flex-col border-r border-border bg-surface transition-transform duration-200 md:static md:z-auto md:w-[280px] md:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-4">
          <h1 className="font-display text-xl font-semibold tracking-tight">StudyScope</h1>
          <button
            onClick={onClose}
            aria-label="Close menu"
            className="inline-flex min-h-11 min-w-11 items-center justify-center text-text-muted hover:text-text md:hidden"
          >
            ✕
          </button>
        </div>

        <div className="px-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx"
            multiple
            hidden
            onChange={handleFileChange}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-11 w-full items-center justify-center rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-foreground hover:opacity-90"
          >
            + New upload
          </button>
        </div>

        {!session && (documents.length > 0 || pendingUploads.length > 0) && (
          <div className="mx-4 mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
            Temporary — sign in to keep your files.
          </div>
        )}

        <ul className="mt-4 flex-1 space-y-2 overflow-y-auto px-2 pb-4">
          {pendingUploads.map((upload) => (
            <li key={upload.localId}>
              <div className="flex items-center gap-2 rounded-md px-2 py-2 text-sm">
                <CircularProgress percent={upload.progress} size={16} strokeWidth={2.5} />
                <span className="min-w-0 flex-1 truncate text-text-muted">{upload.filename}</span>
                <span className="shrink-0 font-mono text-xs text-text-muted">{upload.progress}%</span>
                <button
                  onClick={() => onCancelUpload(upload.localId)}
                  aria-label={`Cancel upload of ${upload.filename}`}
                  className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded text-text-muted hover:bg-surface-raised hover:text-red-600 dark:hover:text-red-400"
                >
                  <XIcon />
                </button>
              </div>
            </li>
          ))}

          {documentsLoading ? (
            // Never a spinner alone — the skeleton shows the shape of
            // what's coming, not just that something's happening. The
            // sr-only li carries the announcement; role="status" on a <ul>
            // child would be invalid HTML, so it lives on its own li.
            <>
              <li className="sr-only" role="status">
                Loading documents…
              </li>
              <DocumentRowSkeleton />
              <DocumentRowSkeleton />
              <DocumentRowSkeleton />
            </>
          ) : documentsError ? (
            <li className="px-2 py-3">
              <p className="text-xs text-text-muted">Couldn't load your documents.</p>
              <button
                onClick={onRetryDocuments}
                className="mt-2 flex min-h-11 items-center rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text-muted hover:bg-surface-raised"
              >
                Retry
              </button>
            </li>
          ) : pendingUploads.length === 0 && documents.length === 0 ? (
            <li className="px-2 py-3">
              <p className="text-xs text-text-muted">No documents yet.</p>
              <p className="mt-1 text-xs text-text-muted/75">
                Upload a PDF or Word file to get started.
              </p>
              {!session && (
                <p className="mt-1 text-xs text-text-muted/75">
                  Files you upload now are temporary. Sign in to keep them.
                </p>
              )}
            </li>
          ) : (
            documents.map((doc) => {
              const isReady = doc.status === 'ready'
              const isChecked = selectedIds.has(doc.id)
              const isViewing = !isReady && doc.id === viewingId
              const isConfirming = confirmingId === doc.id
              const isProcessing = doc.status === 'processing'
              const isDeletingThis = showDeletingIndicator && deletingId === doc.id
              const percent =
                doc.chunks_total && doc.chunks_total > 0
                  ? (doc.chunks_done / doc.chunks_total) * 100
                  : 0

              return (
                <li key={doc.id}>
                  <div
                    role={isReady ? 'checkbox' : 'button'}
                    aria-checked={isReady ? isChecked : undefined}
                    aria-disabled={isDeletingThis}
                    tabIndex={0}
                    onClick={() => {
                      if (isDeletingThis) return
                      isReady ? onToggleSelect(doc.id) : onViewNonReady(doc.id)
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' || isDeletingThis) return
                      if (isReady) onToggleSelect(doc.id)
                      else onViewNonReady(doc.id)
                    }}
                    className={`group flex min-h-11 items-center gap-2 rounded-md px-2 py-2 text-sm cursor-pointer ${
                      isDeletingThis ? 'pointer-events-none opacity-50' : ''
                    } ${isChecked || isViewing ? 'bg-surface-raised' : 'hover:bg-surface-raised/60'}`}
                  >
                    {isReady ? (
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {}}
                        // accent-* (the CSS accent-color property) is what
                        // actually tints a native checkbox's check-fill —
                        // text-* is a no-op here without @tailwindcss/forms,
                        // which this project doesn't use.
                        className="h-3.5 w-3.5 shrink-0 rounded border-border bg-surface accent-accent"
                      />
                    ) : isProcessing ? (
                      <span className="shrink-0" aria-label="processing">
                        <CircularProgress
                          percent={percent}
                          size={16}
                          strokeWidth={2.5}
                          indeterminate={doc.processing_stage !== 'embedding'}
                        />
                      </span>
                    ) : (
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[doc.status] ?? 'bg-text-muted'}`}
                        aria-label={doc.status}
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate" title={doc.filename}>
                      {doc.filename}
                    </span>
                    <span className="shrink-0 font-mono text-xs text-text-muted">{doc.chunk_count}</span>

                    {isDeletingThis ? (
                      <span
                        className="flex h-11 w-11 shrink-0 items-center justify-center"
                        aria-label="Deleting"
                      >
                        <CircularProgress percent={0} size={16} strokeWidth={2.5} indeterminate />
                      </span>
                    ) : isConfirming ? (
                      <span
                        className="flex shrink-0 items-center gap-1"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          onClick={() => {
                            onDelete(doc.id)
                            setConfirmingId(null)
                          }}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded px-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
                        >
                          Delete?
                        </button>
                        <button
                          onClick={() => setConfirmingId(null)}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded px-1.5 text-xs text-text-muted hover:bg-surface-raised"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={(event) => {
                          event.stopPropagation()
                          setConfirmingId(doc.id)
                        }}
                        aria-label={`Delete ${doc.filename}`}
                        // opacity-0/group-hover keeps it out of the way for
                        // mouse users until they hover the row; that
                        // affordance doesn't exist on touch, so pointer-coarse
                        // forces it visible instead of leaving delete
                        // unreachable without a hover state.
                        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded text-text-muted opacity-0 hover:bg-surface-raised hover:text-red-600 group-hover:opacity-100 pointer-coarse:opacity-100 dark:hover:text-red-400"
                      >
                        <TrashIcon />
                      </button>
                    )}
                  </div>

                  {deleteError?.id === doc.id && (
                    <p className="mt-1 px-2 text-xs text-red-600 dark:text-red-400">
                      {deleteError.message}
                    </p>
                  )}
                </li>
              )
            })
          )}
        </ul>

        <div className="flex flex-col gap-3 border-t border-border px-4 py-3">
          {usage && (
            <div className="flex items-center justify-between gap-3 font-mono text-[11px] uppercase tracking-wider">
              <span
                className={
                  usage.query_used >= usage.query_limit
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-text-muted'
                }
              >
                {usage.query_used}/{usage.query_limit} queries
              </span>
              <span
                className={
                  usage.summary_used >= usage.summary_limit
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-text-muted'
                }
              >
                {usage.summary_used}/{usage.summary_limit} summaries
              </span>
            </div>
          )}
          {session ? (
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm text-text" title={session.user.email}>
                {session.user.email}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                className="flex min-h-11 shrink-0 items-center text-sm text-text-muted hover:text-text"
              >
                Sign out
              </button>
            </div>
          ) : (
            <SignInForm />
          )}
          <ThemeToggle />
        </div>
      </aside>
    </>
  )
}
