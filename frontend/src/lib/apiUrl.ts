// The backend's base URL — resolved once, here, and nowhere else in the app
// reads import.meta.env.VITE_API_URL directly.
const rawApiUrl = import.meta.env.VITE_API_URL

if (!rawApiUrl) {
  // Not thrown: a missing env var shouldn't crash the whole app before
  // anything renders, but every request built from an empty API_URL will
  // fail, so this needs to be impossible to miss in the console.
  console.error(
    'VITE_API_URL is not set. Copy frontend/.env.example to frontend/.env.local and set it — API requests will fail until it is.',
  )
}

// Strips any trailing slash so `${API_URL}/api/...` can never produce a
// double slash, regardless of whether the env var itself ends with one.
export const API_URL = (rawApiUrl ?? '').replace(/\/+$/, '')
