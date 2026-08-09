import { useMutation, useQueryClient } from '@tanstack/react-query'
import { cancelProcessing, type Document } from './api'
import CircularProgress from './CircularProgress'

const STATUS_LABEL: Record<string, string> = {
  failed: 'Failed',
  cancelled: 'Cancelled',
}

const STAGE_LABEL: Record<string, string> = {
  extracting: 'Extracting text',
  chunking: 'Chunking',
}

function ProcessingState({ doc }: { doc: Document }) {
  const queryClient = useQueryClient()
  const cancel = useMutation({
    mutationFn: () => cancelProcessing(doc.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['documents'] }),
  })

  const isEmbedding = doc.processing_stage === 'embedding' && !!doc.chunks_total
  const percent = isEmbedding ? (doc.chunks_done / (doc.chunks_total ?? 1)) * 100 : 0
  const label = isEmbedding
    ? `Embedding ${doc.chunks_done} of ${doc.chunks_total} chunks`
    : `${STAGE_LABEL[doc.processing_stage ?? ''] ?? 'Processing'}…`

  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <CircularProgress percent={percent} size={48} strokeWidth={4} indeterminate={!isEmbedding} />
      <p className="font-mono text-xs uppercase tracking-wider text-text-muted">{label}</p>
      <button
        onClick={() => cancel.mutate()}
        disabled={cancel.isPending}
        className="flex min-h-11 items-center rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text-muted hover:bg-surface-raised disabled:opacity-50"
      >
        Cancel
      </button>
      {cancel.isError && (
        <p className="text-xs text-red-600 dark:text-red-400">{(cancel.error as Error).message}</p>
      )}
    </div>
  )
}

export default function DocumentStatusView({ doc }: { doc: Document }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-border px-6 py-4">
        <h2 className="truncate font-display text-lg font-semibold tracking-tight">{doc.filename}</h2>
        <p className="font-mono text-xs uppercase tracking-wider text-text-muted">
          {doc.status === 'processing' ? 'Processing…' : (STATUS_LABEL[doc.status] ?? doc.status)}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4">
        {doc.status === 'processing' ? (
          <ProcessingState doc={doc} />
        ) : (
          <p className="text-sm text-text-muted">{doc.error ?? `This document was ${doc.status}.`}</p>
        )}
      </div>
    </div>
  )
}
