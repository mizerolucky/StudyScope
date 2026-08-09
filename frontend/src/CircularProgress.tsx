interface CircularProgressProps {
  percent: number
  size?: number
  strokeWidth?: number
  indeterminate?: boolean
}

export default function CircularProgress({
  percent,
  size = 20,
  strokeWidth = 3,
  indeterminate = false,
}: CircularProgressProps) {
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(100, percent))
  const offset = indeterminate ? circumference * 0.7 : circumference - (clamped / 100) * circumference

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={indeterminate ? 'animate-spin' : ''}
      role="progressbar"
      aria-valuenow={indeterminate ? undefined : clamped}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth}
        className="stroke-border"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth}
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        className={`stroke-accent ${
          indeterminate ? '' : 'transition-[stroke-dashoffset] duration-150 ease-out'
        }`}
      />
    </svg>
  )
}
