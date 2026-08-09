// Identifies an anonymous visitor's documents to the backend. Generated once
// per page load and held only in this module-level variable — deliberately
// never written to localStorage — so it's gone the moment the tab closes,
// which is exactly what makes anonymous documents temporary.
export const anonymousSessionId = crypto.randomUUID()
