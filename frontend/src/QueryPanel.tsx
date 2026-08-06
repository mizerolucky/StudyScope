import { useEffect, useRef, useState, type FormEvent } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { streamQuery, type RetrievedChunk } from './api'

type Status = 'idle' | 'streaming' | 'done' | 'error'

const MARKDOWN_CLASSES =
  'text-sm leading-relaxed ' +
  '[&_p]:mb-3 [&_p:last-child]:mb-0 ' +
  '[&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 ' +
  '[&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-5 ' +
  '[&_li]:mb-1 ' +
  '[&_h1]:mb-2 [&_h1]:mt-3 [&_h1]:text-base [&_h1]:font-semibold ' +
  '[&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold ' +
  '[&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:font-semibold ' +
  '[&_strong]:font-semibold ' +
  '[&_code]:rounded [&_code]:bg-neutral-200 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs dark:[&_code]:bg-neutral-800'

export default function QueryPanel({ documentId }: { documentId: string }) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [sources, setSources] = useState<RetrievedChunk[]>([])
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => () => abortRef.current?.abort(), [])

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!question.trim() || status === 'streaming') return

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setAnswer('')
    setSources([])
    setError(null)
    setStatus('streaming')

    try {
      await streamQuery(documentId, question, controller.signal, {
        onSources: (chunks) => setSources(chunks),
        onToken: (text) => setAnswer((prev) => prev + text),
        onError: (message) => setError(message),
      })
      setStatus('done')
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError((err as Error).message)
      }
      setStatus('error')
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <form onSubmit={onSubmit} className="flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask a question about this document…"
          className="flex-1 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:focus:border-neutral-100"
        />
        <button
          type="submit"
          disabled={status === 'streaming' || !question.trim()}
          className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
        >
          {status === 'streaming' ? 'Thinking…' : 'Ask'}
        </button>
      </form>

      {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}

      {answer && (
        <div className={`mt-4 border-t border-neutral-200 pt-4 dark:border-neutral-800 ${MARKDOWN_CLASSES}`}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{answer}</ReactMarkdown>
          {status === 'streaming' && (
            <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-neutral-400 align-middle dark:bg-neutral-500" />
          )}
        </div>
      )}

      {sources.length > 0 && (
        <details className="mt-4 border-t border-neutral-200 pt-3 text-sm dark:border-neutral-800">
          <summary className="cursor-pointer text-neutral-500 dark:text-neutral-400">
            Sources ({sources.length})
          </summary>
          <ul className="mt-2 space-y-3">
            {sources.map((chunk) => (
              <li
                key={chunk.chunk_index}
                className="rounded-md border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-950"
              >
                <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                  <span>{chunk.page_number != null ? `Page ${chunk.page_number}` : 'No page info'}</span>
                  <span className="font-mono">score {chunk.score.toFixed(3)}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm">{chunk.content}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
