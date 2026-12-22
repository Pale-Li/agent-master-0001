import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { statusMeta, typeLabel } from './shared'

export function StatusBadge({ status }: { status: string }) {
  const meta = statusMeta(status)
  return <span className={meta.badge}>{meta.label}</span>
}

export function TypeChip({ type }: { type: string }) {
  return <span className="chip chip--slate">{typeLabel(type)}</span>
}

export function AgentBackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link className="back-link" to={to}>
      <ArrowLeft className="icon icon-sm" aria-hidden="true" />
      <span>{label}</span>
    </Link>
  )
}
