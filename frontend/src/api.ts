const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export interface Document {
  id: string
  filename: string
  status: string
  created_at: string
  chunk_count: number
  error: string | null
}

export async function fetchDocuments(): Promise<Document[]> {
  const res = await fetch(`${API_URL}/api/documents`)
  if (!res.ok) {
    throw new Error('Failed to load documents')
  }
  return res.json()
}

export interface RetrievedChunk {
  chunk_index: number
  page_number: number | null
  content: string
  score: number
}

interface StreamQueryHandlers {
  onSources: (chunks: RetrievedChunk[]) => void
  onToken: (text: string) => void
  onError: (message: string) => void
}

export async function streamQuery(
  documentId: string,
  question: string,
  signal: AbortSignal,
  handlers: StreamQueryHandlers,
): Promise<void> {
  const res = await fetch(`${API_URL}/api/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ document_id: documentId, question }),
    signal,
  })

  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.detail ?? 'Query failed')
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
      processSseEvent(rawEvent, handlers)
    }
  }
}

function processSseEvent(rawEvent: string, handlers: StreamQueryHandlers): void {
  let eventName = 'message'
  let data = ''

  for (const line of rawEvent.split('\n')) {
    if (line.startsWith('event:')) {
      eventName = line.slice('event:'.length).trim()
    } else if (line.startsWith('data:')) {
      data += line.slice('data:'.length).trim()
    }
  }

  if (!data) return
  const payload = JSON.parse(data)

  if (eventName === 'sources') handlers.onSources(payload.chunks)
  else if (eventName === 'token') handlers.onToken(payload.text)
  else if (eventName === 'error') handlers.onError(payload.message)
}

export async function uploadDocument(file: File): Promise<void> {
  const form = new FormData()
  form.append('file', file)

  const res = await fetch(`${API_URL}/api/documents/upload`, {
    method: 'POST',
    body: form,
  })

  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.detail ?? 'Upload failed')
  }
}
