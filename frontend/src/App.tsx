import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deleteDocument,
  endSessionBeacon,
  fetchDocuments,
  fetchLimits,
  fetchUsage,
  uploadDocumentXhr,
  type UploadHandle,
  type UploadResult,
} from './api'
import { anonymousSessionId } from './session'
import { useAuth } from './useAuth'
import { useDelayedLoading } from './useDelayedLoading'
import { useVisualViewportHeight } from './useVisualViewportHeight'
import Sidebar, { type PendingUpload } from './Sidebar'
import EmptyState from './EmptyState'
import DocumentStatusView from './DocumentStatusView'
import MainPaneLoading from './MainPaneLoading'
import QueryView from './QueryView'

function App() {
  const queryClient = useQueryClient()
  const { session, loading: authLoading, signOut } = useAuth()
  useVisualViewportHeight()
  // Checked 'ready' documents — the active source set for querying. Building or
  // changing this set is the only way to drive the query conversation view.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  // A single non-ready document being peeked at for its status/progress/error.
  // Purely a transient "view", independent of selectedIds.
  const [viewingId, setViewingId] = useState<string | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [uploadNotice, setUploadNotice] = useState<string | null>(null)
  const [pendingUploads, setPendingUploads] = useState<PendingUpload[]>([])
  const uploadHandles = useRef<Map<string, UploadHandle>>(new Map())
  // Set when a selected/viewed document turns out to be gone (deleted in
  // another tab, discovered via a 404 on query/summarise) — shown once the
  // user lands back on the empty state, then cleared on their next action.
  const [staleDocumentNotice, setStaleDocumentNotice] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null)

  const userId = session?.user.id ?? null

  // Selecting/viewing a document only makes sense for the identity that
  // fetched the list it came from — signing in or out changes whose
  // documents are in view entirely, so any dangling selection must clear.
  // The `undefined` sentinel skips this on the very first resolved auth
  // state, so a normal page load with no prior state doesn't reset anything.
  const previousUserIdRef = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (authLoading) return
    if (previousUserIdRef.current !== undefined && previousUserIdRef.current !== userId) {
      setSelectedIds(new Set())
      setViewingId(null)
    }
    previousUserIdRef.current = userId
  }, [authLoading, userId])

  // beforeunload reads this ref rather than closing over `session` directly,
  // since the listener below is attached once at mount.
  const isAnonymousRef = useRef(!session)
  useEffect(() => {
    isAnonymousRef.current = !session
  }, [session])

  useEffect(() => {
    const handleUnload = () => {
      // Only anonymous documents are meant to be temporary; a signed-in
      // user's documents persist, so there's nothing to clean up for them.
      if (isAnonymousRef.current) {
        endSessionBeacon(anonymousSessionId)
      }
    }
    window.addEventListener('beforeunload', handleUnload)
    return () => window.removeEventListener('beforeunload', handleUnload)
  }, [])

  const documentsQuery = useQuery({
    queryKey: ['documents', userId],
    queryFn: fetchDocuments,
    enabled: !authLoading,
    // TanStack Query's default (retry: 3, exponential backoff) means a
    // genuine failure wouldn't surface as the error state for 7+ seconds —
    // the user would just watch the loading skeleton hang. One quick retry
    // is enough of a hedge against a transient blip without turning "never
    // fail silently" into "fail silently for a while first."
    retry: 1,
    retryDelay: 500,
    refetchInterval: (query) =>
      query.state.data?.some((doc) => doc.status === 'processing') ? 2000 : false,
  })
  const documents = documentsQuery.data ?? []
  // isLoading (not isFetching) is specifically "no data yet for this exact
  // query key" — since the key includes userId, switching identity always
  // starts a fresh isLoading window rather than showing the other
  // identity's cached list, which is exactly what the sign-in/out
  // transition needs.
  const showDocumentsLoading = useDelayedLoading(documentsQuery.isLoading, 200)

  const { data: limits } = useQuery({ queryKey: ['limits'], queryFn: fetchLimits })

  // Keyed by userId like 'documents' above, so signing in/out gets a fresh
  // fetch under the new identity rather than briefly showing the previous
  // identity's stale quota.
  const { data: usage } = useQuery({
    queryKey: ['usage', userId],
    queryFn: fetchUsage,
    enabled: !authLoading,
  })

  const remove = useMutation({
    mutationFn: deleteDocument,
    onSuccess: (_result, deletedId) => {
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      setViewingId((current) => (current === deletedId ? null : current))
      setSelectedIds((prev) => {
        if (!prev.has(deletedId)) return prev
        const next = new Set(prev)
        next.delete(deletedId)
        return next
      })
      setDeleteError((current) => (current?.id === deletedId ? null : current))
    },
    onError: (error, deletedId) => {
      // Never fail silently: surfaced inline next to the row in Sidebar.
      setDeleteError({ id: deletedId, message: error.message })
    },
  })

  // Query/summarise discovering a selected document is already gone (a 404
  // — deleted from another tab) lands here: drop the stale selection, tell
  // the sidebar's own list to stop trusting its cache, and leave a message
  // for wherever the user ends up (the empty state, once the selection
  // clears out from under them).
  const handleDocumentUnavailable = () => {
    setSelectedIds(new Set())
    setViewingId(null)
    setStaleDocumentNotice('This document is no longer available.')
    queryClient.invalidateQueries({ queryKey: ['documents'] })
  }

  const toggleSelect = (id: string) => {
    setViewingId(null)
    setStaleDocumentNotice(null)
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    // No-op on desktop (the drawer transform only applies below md), but on
    // mobile the drawer would otherwise keep covering the conversation view
    // that just became visible behind it.
    setSidebarOpen(false)
  }

  const viewNonReady = (id: string) => {
    setSelectedIds(new Set())
    setStaleDocumentNotice(null)
    setViewingId(id)
    setSidebarOpen(false)
  }

  const viewingDoc = documents.find((doc) => doc.id === viewingId) ?? null
  const selectedDocs = documents.filter((doc) => selectedIds.has(doc.id) && doc.status === 'ready')

  const startUpload = (file: File) => {
    const localId = crypto.randomUUID()
    setStaleDocumentNotice(null)
    setPendingUploads((prev) => [...prev, { localId, filename: file.name, progress: 0 }])

    const handle = uploadDocumentXhr(file, {
      onProgress: (percent) => {
        setPendingUploads((prev) =>
          prev.map((item) => (item.localId === localId ? { ...item, progress: percent } : item)),
        )
      },
      onSuccess: (result: UploadResult) => {
        uploadHandles.current.delete(localId)
        setPendingUploads((prev) => prev.filter((item) => item.localId !== localId))
        setUploadError(null)
        setUploadNotice(
          result.page_count != null && result.estimated_minutes != null
            ? `${result.filename} has ${result.page_count} pages — processing may take approximately ${result.estimated_minutes} minute${result.estimated_minutes === 1 ? '' : 's'}.`
            : null,
        )
        queryClient.invalidateQueries({ queryKey: ['documents'] })
        setSelectedIds(new Set())
        setViewingId(result.id)
      },
      onError: (message) => {
        uploadHandles.current.delete(localId)
        setPendingUploads((prev) => prev.filter((item) => item.localId !== localId))
        setUploadNotice(null)
        setUploadError(message)
      },
      onAbort: () => {
        uploadHandles.current.delete(localId)
        setPendingUploads((prev) => prev.filter((item) => item.localId !== localId))
      },
    })

    uploadHandles.current.set(localId, handle)
  }

  const cancelUpload = (localId: string) => {
    uploadHandles.current.get(localId)?.abort()
  }

  const handleFiles = (files: File[]) => {
    files.forEach(startUpload)
  }

  return (
    <div className="flex h-[var(--app-height)] overflow-hidden overflow-x-hidden bg-surface text-text">
      <Sidebar
        documents={documents}
        documentsLoading={showDocumentsLoading}
        documentsError={documentsQuery.isError}
        onRetryDocuments={() => documentsQuery.refetch()}
        pendingUploads={pendingUploads}
        onCancelUpload={cancelUpload}
        selectedIds={selectedIds}
        onToggleSelect={toggleSelect}
        viewingId={viewingId}
        onViewNonReady={viewNonReady}
        onDelete={(id) => remove.mutate(id)}
        deletingId={remove.isPending ? (remove.variables ?? null) : null}
        deleteError={deleteError}
        onUploadFiles={handleFiles}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        session={session}
        onSignOut={() => void signOut()}
        usage={usage}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-border px-4 py-3 md:hidden">
          <button
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
            className="flex min-h-11 min-w-11 items-center justify-center text-lg text-text-muted"
          >
            ☰
          </button>
          <span className="font-display text-base font-semibold tracking-tight">StudyScope</span>
        </div>

        {selectedDocs.length > 0 ? (
          <QueryView
            docs={selectedDocs}
            maxSummaryChunks={limits?.max_summary_chunks ?? null}
            usage={usage}
            onDocumentUnavailable={handleDocumentUnavailable}
          />
        ) : viewingDoc ? (
          <DocumentStatusView doc={viewingDoc} />
        ) : showDocumentsLoading ? (
          <MainPaneLoading />
        ) : (
          <EmptyState
            onFiles={handleFiles}
            isUploading={pendingUploads.length > 0}
            error={uploadError}
            notice={uploadNotice}
            staleDocumentNotice={staleDocumentNotice}
          />
        )}
      </div>
    </div>
  )
}

export default App
