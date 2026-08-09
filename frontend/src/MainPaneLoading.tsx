import CircularProgress from './CircularProgress'

/** Shown in the main pane while the documents list is still loading — never
 * the "Upload a document to get started" empty state, which would be
 * actively misleading before we actually know whether there's anything to
 * show. Only rendered once the caller's own 200ms delay has elapsed. */
export default function MainPaneLoading() {
  return (
    <div className="flex flex-1 items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <CircularProgress percent={0} size={32} strokeWidth={3} indeterminate />
        <p className="font-mono text-xs uppercase tracking-wider text-text-muted">
          Loading your documents…
        </p>
      </div>
    </div>
  )
}
