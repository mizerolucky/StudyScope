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
