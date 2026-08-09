import { API_URL } from './lib/apiUrl'
import { anonymousSessionId } from './session'
import { supabase } from './supabaseClient'

/** Every API call goes through this: a signed-in caller is identified by
 * their access token (refreshed automatically by the Supabase client),
 * an anonymous caller by the in-memory session id. The backend trusts the
 * token's verified subject and never the session id for identity — the
 * session id only ever scopes temporary, unauthenticated documents. */
async function authHeaders(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (session) {
    return { Authorization: `Bearer ${session.access_token}` }
  }
  return { 'X-Session-Id': anonymousSessionId }
}

export interface Document {
  id: string
  filename: string
  status: string
  created_at: string
  chunk_count: number
  error: string | null
  chunks_done: number
  chunks_total: number | null
  processing_stage: string | null
}

export interface UploadResult {
  id: string
  filename: string
  status: string
  page_count: number | null
  estimated_minutes: number | null
}

export interface Limits {
  max_summary_chunks: number
}

export async function fetchLimits(): Promise<Limits> {
  const res = await fetch(`${API_URL}/api/limits`)
  if (!res.ok) {
    throw new Error('Failed to load limits')
  }
  return res.json()
}

export interface UsageInfo {
  query_limit: number
  query_used: number
  summary_limit: number
  summary_used: number
  resets_at: string
}

export async function fetchUsage(): Promise<UsageInfo> {
  const res = await fetch(`${API_URL}/api/usage`, { headers: await authHeaders() })
  if (!res.ok) {
    throw new Error('Failed to load usage')
  }
  return res.json()
}

/** Carries the HTTP status alongside the message, so callers that need to
 * distinguish e.g. "document gone (404)" from any other failure can do so
 * without pattern-matching on message text. */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** Most error responses carry a plain string `detail` (FastAPI's default),
 * but rate-limit 429s carry a structured `{ message, resets_at }` instead —
 * this reads either shape and always falls back to something displayable. */
function extractErrorMessage(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object' && typeof (detail as any).message === 'string') {
    return (detail as { message: string }).message
  }
  return fallback
}

export async function fetchDocuments(): Promise<Document[]> {
  const res = await fetch(`${API_URL}/api/documents`, { headers: await authHeaders() })
  if (!res.ok) {
    throw new ApiError(res.status, 'Failed to load documents')
  }
  return res.json()
}

export async function deleteDocument(id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/documents/${id}`, {
    method: 'DELETE',
    headers: await authHeaders(),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new ApiError(res.status, extractErrorMessage(body, `Delete failed (${res.status})`))
  }
}

export async function cancelProcessing(id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/documents/${id}/processing`, {
    method: 'DELETE',
    headers: await authHeaders(),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new ApiError(res.status, extractErrorMessage(body, `Cancel failed (${res.status})`))
  }
}

export interface RetrievedChunk {
  chunk_index: number
  page_number: number | null
  content: string
  score: number
  document_id: string
  filename: string
}

export interface SummarySourceInfo {
  chunk_count: number
  min_page: number | null
  max_page: number | null
}

async function consumeSse(
  url: string,
  body: unknown,
  signal: AbortSignal,
  onEvent: (eventName: string, data: any) => void,
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
    body: JSON.stringify(body),
    signal,
  })

  if (!res.ok || !res.body) {
    const errBody = await res.json().catch(() => null)
    throw new ApiError(res.status, extractErrorMessage(errBody, 'Request failed'))
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let separatorIndex: number
    while ((separatorIndex = buffer.indexOf('\n\n')) !== -1) {
      const rawEvent = buffer.slice(0, separatorIndex)
      buffer = buffer.slice(separatorIndex + 2)

      let eventName = 'message'
      let data = ''
      for (const line of rawEvent.split('\n')) {
        if (line.startsWith('event:')) {
          eventName = line.slice('event:'.length).trim()
        } else if (line.startsWith('data:')) {
          data += line.slice('data:'.length).trim()
        }
      }
      if (!data) continue
      onEvent(eventName, JSON.parse(data))
    }
  }
}

interface StreamQueryHandlers {
  onSources: (chunks: RetrievedChunk[]) => void
  onToken: (text: string) => void
  onError: (message: string) => void
}

export async function streamQuery(
  documentIds: string[],
  question: string,
  signal: AbortSignal,
  handlers: StreamQueryHandlers,
): Promise<void> {
  await consumeSse(
    `${API_URL}/api/query`,
    { document_ids: documentIds, question },
    signal,
    (eventName, payload) => {
      if (eventName === 'sources') handlers.onSources(payload.chunks)
      else if (eventName === 'token') handlers.onToken(payload.text)
      else if (eventName === 'error') handlers.onError(payload.message)
    },
  )
}

interface StreamSummarizeHandlers {
  onSources: (info: SummarySourceInfo) => void
  onToken: (text: string) => void
  onError: (message: string) => void
}

export async function streamSummarize(
  documentId: string,
  signal: AbortSignal,
  handlers: StreamSummarizeHandlers,
): Promise<void> {
  await consumeSse(
    `${API_URL}/api/summarize`,
    { document_id: documentId },
    signal,
    (eventName, payload) => {
      if (eventName === 'sources') handlers.onSources(payload)
      else if (eventName === 'token') handlers.onToken(payload.text)
      else if (eventName === 'error') handlers.onError(payload.message)
    },
  )
}

/** Fire-and-forget cleanup for an ending anonymous session, called from a
 * beforeunload handler. sendBeacon queues the request to survive the page
 * unloading and guarantees delivery, but — unlike every other call in this
 * file — it can only ever issue a POST and can't set custom headers, so the
 * session id has to travel in the body instead of an X-Session-Id header. */
export function endSessionBeacon(sessionId: string): void {
  const body = new Blob([JSON.stringify({ session_id: sessionId })], { type: 'application/json' })
  navigator.sendBeacon(`${API_URL}/api/session`, body)
}

export interface UploadHandle {
  abort: () => void
}

interface UploadHandlers {
  onProgress: (percent: number) => void
  onSuccess: (result: UploadResult) => void
  onError: (message: string) => void
  onAbort: () => void
}

/** fetch() cannot report upload progress, so this uses XMLHttpRequest instead,
 * which exposes upload.onprogress and a synchronous abort(). Auth headers
 * still have to be awaited first, so the actual send happens inside an async
 * IIFE — the xhr object and its abort() are returned to the caller
 * immediately, and a flag guards against sending after an early abort(). */
export function uploadDocumentXhr(file: File, handlers: UploadHandlers): UploadHandle {
  const xhr = new XMLHttpRequest()
  let aborted = false

  void (async () => {
    const headers = await authHeaders()
    if (aborted) return

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        handlers.onProgress(Math.round((event.loaded / event.total) * 100))
      }
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          handlers.onSuccess(JSON.parse(xhr.responseText))
        } catch {
          handlers.onError('Unexpected response from server.')
        }
        return
      }
      let body: unknown = null
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        // response body wasn't JSON; fall through to the generic message below
      }
      handlers.onError(extractErrorMessage(body, `Upload failed (${xhr.status})`))
    }

    xhr.onerror = () => {
      handlers.onError('Could not reach the server. Check your connection and try again.')
    }

    xhr.onabort = () => {
      handlers.onAbort()
    }

    const form = new FormData()
    form.append('file', file)
    xhr.open('POST', `${API_URL}/api/documents/upload`)
    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value)
    }
    xhr.send(form)
  })()

  return {
    abort: () => {
      aborted = true
      xhr.abort()
    },
  }
}
