import type { RetrievedChunk } from './api'
import { scoreToWashOpacity } from './highlight'

interface SourcePassageProps {
  chunk: RetrievedChunk
  // Position in the (already score-sorted) list — drives the sweep's
  // stagger, 60ms per rank.
  rank: number
  showFilename: boolean
}

export default function SourcePassage({ chunk, rank, showFilename }: SourcePassageProps) {
  const opacity = scoreToWashOpacity(chunk.score)

  return (
    <li className="flex gap-3">
      {/* The page number sits in the left margin like a marginal note —
          separate from the passage text, not inline with it. */}
      <div className="w-9 shrink-0 pt-1 text-right font-mono text-[11px] text-text-muted">
        {chunk.page_number != null ? chunk.page_number : '—'}
      </div>

      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-text-muted">
          <span className="min-w-0 truncate">{showFilename ? chunk.filename : ' '}</span>
          <span className="shrink-0">{chunk.score.toFixed(2)}</span>
        </div>

        <div className="relative overflow-hidden rounded-sm">
          <div
            aria-hidden="true"
            className="highlight-wash absolute inset-0"
            style={{
              backgroundColor: `rgb(var(--marker-rgb) / ${opacity})`,
              animationDelay: `${rank * 60}ms`,
            }}
          />
          <p className="relative min-w-0 break-words px-1.5 py-1 font-body text-[15px] leading-relaxed text-text">
            {chunk.content}
          </p>
        </div>
      </div>
    </li>
  )
}
