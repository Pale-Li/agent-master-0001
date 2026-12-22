import { CHART_PALETTE, formatCompact, niceMax, type ChartPoint } from './chartUtils'

function gridLines(max: number, top: number, plotHeight: number, count: number, formatValue: (value: number) => string) {
  return Array.from({ length: count + 1 }, (_, index) => {
    const y = top + (plotHeight * index) / count
    const value = max - (max * index) / count
    return { y, label: formatValue(value) }
  })
}

interface LineChartProps {
  data: ChartPoint[]
  height?: number
  ariaLabel?: string
  formatValue?: (value: number) => string
}

export function LineChart({
  data,
  height = 210,
  ariaLabel = '趋势图',
  formatValue = formatCompact,
}: LineChartProps) {
  if (data.length === 0) return null

  const width = 660
  const left = 44
  const right = 18
  const top = 14
  const bottom = height - 30
  const plotWidth = width - left - right
  const plotHeight = bottom - top
  const max = niceMax(Math.max(...data.map((item) => item.value)))
  const points = data.map((point, index) => {
    const x = data.length === 1 ? left + plotWidth / 2 : left + (index * plotWidth) / (data.length - 1)
    const y = top + plotHeight - (Math.max(0, point.value) / max) * plotHeight
    return { ...point, x, y }
  })
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ')
  const area = `${line} L${points[points.length - 1].x.toFixed(1)} ${bottom} L${points[0].x.toFixed(1)} ${bottom} Z`
  const grid = gridLines(max, top, plotHeight, 4, formatValue)
  const labelStep = Math.max(1, Math.ceil(data.length / 8))

  return (
    <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
      {grid.map((item) => (
        <g key={item.y}>
          <line
            x1={left}
            y1={item.y}
            x2={width - right}
            y2={item.y}
            stroke="#dbe9f6"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
          <text className="chart-axis-label" x={left - 8} y={item.y + 3.5} textAnchor="end">
            {item.label}
          </text>
        </g>
      ))}
      <path d={area} fill="#1565d8" fillOpacity="0.10" />
      <path
        d={line}
        fill="none"
        stroke="#1565d8"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {points.map((point, index) => (
        <g key={`${point.label}-${point.x}`}>
          <circle cx={point.x} cy={point.y} r="2.6" fill="#ffffff" stroke="#1565d8" strokeWidth="1.8" />
          {index % labelStep === 0 || index === points.length - 1 ? (
            <text className="chart-axis-label" x={point.x} y={height - 10} textAnchor="middle">
              {point.label}
            </text>
          ) : null}
        </g>
      ))}
    </svg>
  )
}

interface BarChartProps {
  data: ChartPoint[]
  height?: number
  ariaLabel?: string
  formatValue?: (value: number) => string
}

export function BarChart({
  data,
  height = 210,
  ariaLabel = '柱状图',
  formatValue = formatCompact,
}: BarChartProps) {
  if (data.length === 0) return null

  const width = 660
  const left = 44
  const right = 18
  const top = 14
  const bottom = height - 30
  const plotWidth = width - left - right
  const plotHeight = bottom - top
  const max = niceMax(Math.max(...data.map((item) => item.value)))
  const slot = plotWidth / data.length
  const barWidth = Math.max(10, Math.min(26, slot * 0.44))
  const grid = gridLines(max, top, plotHeight, 4, formatValue)
  const labelStep = Math.max(1, Math.ceil(data.length / 8))

  return (
    <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
      {grid.map((item) => (
        <g key={item.y}>
          <line
            x1={left}
            y1={item.y}
            x2={width - right}
            y2={item.y}
            stroke="#dbe9f6"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
          <text className="chart-axis-label" x={left - 8} y={item.y + 3.5} textAnchor="end">
            {item.label}
          </text>
        </g>
      ))}
      {data.map((point, index) => {
        const barHeight = (Math.max(0, point.value) / max) * plotHeight
        const x = left + slot * index + (slot - barWidth) / 2
        const y = bottom - barHeight
        const centerX = x + barWidth / 2
        return (
          <g key={`${point.label}-${index}`}>
            <rect
              x={x}
              y={y}
              width={barWidth}
              height={Math.max(barHeight, 1)}
              rx="4"
              fill={index % 2 === 0 ? '#1565d8' : '#27a9dd'}
              fillOpacity="0.9"
            >
              <title>{`${point.label}：${formatValue(point.value)}`}</title>
            </rect>
            <text className="chart-value-label" x={centerX} y={y - 6} textAnchor="middle">
              {data.length <= 10 || index % labelStep === 0 ? formatValue(point.value) : ''}
            </text>
            {index % labelStep === 0 || index === data.length - 1 ? (
              <text className="chart-axis-label" x={centerX} y={height - 10} textAnchor="middle">
                {point.label}
              </text>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}

export interface DonutSlice {
  label: string
  value: number
  color?: string
}

interface DonutChartProps {
  slices: DonutSlice[]
  centerValue: string
  centerLabel: string
  ariaLabel?: string
}

interface Point {
  x: number
  y: number
}

function polar(radius: number, angle: number): Point {
  const rad = (angle * Math.PI) / 180
  return { x: 66 + radius * Math.cos(rad), y: 66 + radius * Math.sin(rad) }
}

function arcPath(startAngle: number, endAngle: number): string {
  const outer = 60
  const inner = 40
  const largeArc = endAngle - startAngle > 180 ? 1 : 0
  const outerStart = polar(outer, startAngle)
  const outerEnd = polar(outer, endAngle)
  const innerEnd = polar(inner, endAngle)
  const innerStart = polar(inner, startAngle)
  return [
    `M${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A${outer} ${outer} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A${inner} ${inner} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ')
}

export function DonutChart({
  slices,
  centerValue,
  centerLabel,
  ariaLabel = '占比图',
}: DonutChartProps) {
  const visible = slices.filter((slice) => slice.value > 0)
  const total = visible.reduce((sum, slice) => sum + slice.value, 0)
  if (total <= 0) return null

  const center = (
    <>
      <text x="66" y="64" textAnchor="middle" className="donut-center">
        {centerValue}
      </text>
      <text x="66" y="79" textAnchor="middle" className="donut-center-sub">
        {centerLabel}
      </text>
    </>
  )

  if (visible.length === 1) {
    const color = visible[0].color ?? CHART_PALETTE[0]
    return (
      <svg viewBox="0 0 132 132" role="img" aria-label={ariaLabel}>
        <circle cx="66" cy="66" r="50" fill="none" stroke={color} strokeWidth="20" />
        {center}
      </svg>
    )
  }

  const arcs = visible.reduce<Array<{ slice: DonutSlice; start: number; end: number }>>(
    (accumulator, slice, index) => {
      const start = index === 0 ? -90 : accumulator[index - 1].end
      const end = start + (slice.value / total) * 360
      return [...accumulator, { slice, start, end }]
    },
    [],
  )
  const paths = arcs.map(({ slice, start, end }, index) => {
    const color = slice.color ?? CHART_PALETTE[index % CHART_PALETTE.length]
    return <path key={slice.label} d={arcPath(start, end)} fill={color} />
  })

  return (
    <svg viewBox="0 0 132 132" role="img" aria-label={ariaLabel}>
      {paths}
      {center}
    </svg>
  )
}
