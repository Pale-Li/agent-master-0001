export const CHART_PALETTE = [
  '#1565d8',
  '#27a9dd',
  '#12897f',
  '#8ec9ee',
  '#f0a93b',
  '#7c9cff',
  '#2fbf9f',
]

export const LEGEND_DOT_CLASSES = ['', 'cyan', 'teal', 'amber']

export interface ChartPoint {
  label: string
  value: number
}

export function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1
  const exponent = Math.floor(Math.log10(value))
  const base = 10 ** exponent
  const scaled = value / base
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10
  return nice * base
}

export function formatCompact(value: number): string {
  if (value >= 1_000_000) {
    const scaled = value / 1_000_000
    return `${scaled.toFixed(scaled >= 10 ? 0 : 1)}M`
  }
  if (value >= 1_000) {
    const scaled = value / 1_000
    return `${scaled.toFixed(scaled >= 10 ? 0 : 1)}K`
  }
  return Math.round(value).toString()
}
