import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'

interface EmptyStateProps {
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <Inbox className="icon icon-lg" aria-hidden="true" />
      <strong>{title}</strong>
      {description ? <p className="muted">{description}</p> : null}
      {action ? <div className="mt-14">{action}</div> : null}
    </div>
  )
}
