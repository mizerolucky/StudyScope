import { useCallback } from 'react'
import { useDropzone } from 'react-dropzone'
import { usePointerCoarse } from './usePointerCoarse'

const ACCEPT = {
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
}

const STEPS = [
  {
    n: '01',
    label: 'Upload',
    detail: 'A PDF or Word file: your notes, a textbook, a handout',
  },
  {
    n: '02',
    label: 'Ask',
    detail: 'Name a topic. "Explain overfitting." "What is a while loop?"',
  },
  {
    n: '03',
    label: 'Check',
    detail: 'Every answer shows the pages it came from',
  },
]

interface EmptyStateProps {
  onFiles: (files: File[]) => void
  isUploading: boolean
  error: string | null
  notice: string | null
  // Set when the user just landed here because a selected document turned
  // out to be gone (deleted from another tab) — distinct lifecycle from the
  // upload error/notice above, so kept as its own prop rather than reusing
  // them.
  staleDocumentNotice: string | null
}

export default function EmptyState({
  onFiles,
  isUploading,
  error,
  notice,
  staleDocumentNotice,
}: EmptyStateProps) {
  const onDrop = useCallback((files: File[]) => onFiles(files), [onFiles])
  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop, accept: ACCEPT })
  // Drag-and-drop doesn't exist on touch devices — pointer:coarse detects
  // that properly (a touch laptop with a mouse plugged in still gets drag
  // copy), unlike sniffing the user agent.
  const isTouch = usePointerCoarse()

  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-md">
        <div className="text-center">
          <h2 className="font-display text-4xl font-semibold tracking-tight text-text">
            Your notes, explained.
          </h2>
          <p className="mx-auto mt-3 max-w-[38ch] font-body text-base leading-relaxed text-text-muted">
            Upload a PDF or Word file. Ask about any topic inside it. Every answer points back to
            the page it came from.
          </p>
          {staleDocumentNotice && (
            <p className="mt-4 text-sm text-red-600 dark:text-red-400">{staleDocumentNotice}</p>
          )}
        </div>

        <div
          {...getRootProps()}
          className={`mt-8 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors ${
            isDragActive ? 'border-accent bg-surface-raised' : 'border-border'
          }`}
        >
          <input {...getInputProps()} />
          <p className="text-sm text-text">
            {isDragActive
              ? 'Drop the file here'
              : isTouch
                ? 'Tap to choose a file'
                : 'Drop a file here, or browse'}
          </p>
          {isUploading && <p className="mt-2 text-sm text-text-muted">Uploading…</p>}
        </div>

        {error && <p className="mt-4 text-center text-sm text-red-600 dark:text-red-400">{error}</p>}
        {notice && (
          <p className="mt-4 text-center text-sm text-amber-700 dark:text-amber-400">{notice}</p>
        )}

        <ol className="mt-10 space-y-4 border-t border-border pt-6">
          {STEPS.map((step) => (
            <li key={step.n}>
              <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
                {step.n} — {step.label}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tracking-wider text-text-muted/75">
                {step.detail}
              </div>
            </li>
          ))}
        </ol>

        <p className="mt-6 text-center font-body text-sm italic text-text-muted">
          StudyScope only answers from what you upload. If your notes don't cover something, it
          says so.
        </p>
      </div>
    </div>
  )
}
