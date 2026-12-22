import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

interface PageHeaderProps {
  title: ReactNode
  sub?: ReactNode
  actions?: ReactNode
  back?: { label: string; href: string }
}

export function PageHeader({ title, sub, actions, back }: PageHeaderProps) {
  return (
    <>
      {back ? (
        <Link className="back-link" to={back.href}>
          <span aria-hidden="true">←</span>
          <span>{back.label}</span>
        </Link>
      ) : null}
      <div className="page-head">
        <div>
          <h1 className="page-title">{title}</h1>
          {sub ? <p className="page-sub">{sub}</p> : null}
        </div>
        {actions ? <div className="page-actions">{actions}</div> : null}
      </div>
    </>
  )
}
