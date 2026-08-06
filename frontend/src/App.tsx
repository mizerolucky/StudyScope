import { useCallback, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchDocuments, uploadDocument } from './api'
import QueryPanel from './QueryPanel'

const ACCEPT = {
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
}

const STATUS_STYLES: Record<string, string> = {
  processing: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  ready: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
  failed: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
}

function App() {
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [activeDocId, setActiveDocId] = useState<string | null>(null)

  const { data: documents = [], isLoading } = useQuery({
    queryKey: ['documents'],
    queryFn: fetchDocuments,
    refetchInterval: (query) =>
      query.state.data?.some((doc) => doc.status === 'processing') ? 3000 : false,
  })

  const upload = useMutation({
    mutationFn: uploadDocument,
    onSuccess: () => {
      setError(null)
      queryClient.invalidateQueries({ queryKey: ['documents'] })
    },
    onError: (err: Error) => setError(err.message),
  })

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      acceptedFiles.forEach((file) => upload.mutate(file))
    },
    [upload],
  )

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: ACCEPT,
  })

  return (
    <div className="min-h-svh bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <main className="mx-auto max-w-2xl px-6 py-16">
        <h1 className="text-2xl font-semibold">StudyScope</h1>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Upload a PDF or DOCX to get started.
        </p>

        <div
          {...getRootProps()}
          className={`mt-8 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-12 text-center transition-colors ${
            isDragActive
              ? 'border-neutral-900 bg-neutral-50 dark:border-neutral-100 dark:bg-neutral-900'
              : 'border-neutral-300 dark:border-neutral-700'
          }`}
        >
          <input {...getInputProps()} />
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            {isDragActive
              ? 'Drop the file here'
              : 'Drag and drop a .pdf or .docx file here, or click to browse'}
          </p>
          {upload.isPending && (
            <p className="mt-2 text-sm text-neutral-400">Uploading…</p>
          )}
        </div>

        {error && (
          <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>
        )}

        <h2 className="mt-12 text-sm font-medium text-neutral-500 dark:text-neutral-400">
          Documents
        </h2>

        {isLoading ? (
          <p className="mt-3 text-sm text-neutral-400">Loading…</p>
        ) : documents.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-400">No documents uploaded yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-neutral-200 dark:divide-neutral-800">
            {documents.map((doc) => {
              const isReady = doc.status === 'ready'
              const isActive = activeDocId === doc.id
              return (
                <li key={doc.id} className="py-3">
                  <div
                    role={isReady ? 'button' : undefined}
                    tabIndex={isReady ? 0 : undefined}
                    onClick={() => isReady && setActiveDocId(isActive ? null : doc.id)}
                    className={`flex items-center justify-between ${isReady ? 'cursor-pointer' : ''}`}
                  >
                    <span className="truncate text-sm">{doc.filename}</span>
                    <div className="ml-4 flex shrink-0 items-center gap-2">
                      {isReady && (
                        <span className="text-xs text-neutral-400">
                          {doc.chunk_count} {doc.chunk_count === 1 ? 'chunk' : 'chunks'}
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          STATUS_STYLES[doc.status] ??
                          'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
                        }`}
                      >
                        {doc.status}
                      </span>
                    </div>
                  </div>
                  {doc.status === 'failed' && doc.error && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">{doc.error}</p>
                  )}
                  {isActive && <QueryPanel key={doc.id} documentId={doc.id} />}
                </li>
              )
            })}
          </ul>
        )}
      </main>
    </div>
  )
}

export default App
