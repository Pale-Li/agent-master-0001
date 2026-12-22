import type { ReactNode } from 'react'

interface PanelProps {
  title?: ReactNode
  sub?: ReactNode
  tools?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  flush?: boolean
}

export function Panel({ title, sub, tools, children, className, bodyClassName, flush }: PanelProps) {
  return (
    <section className={`panel${className ? ` ${className}` : ''}`}>
      {title || sub || tools ? (
        <div className="panel-head">
          <div>
            {title ? <h3 className="panel-title">{title}</h3> : null}
            {sub ? <p className="panel-sub">{sub}</p> : null}
          </div>
          {tools ? <div className="panel-tools">{tools}</div> : null}
        </div>
      ) : null}
      <div className={`${flush ? 'panel-body panel-body--flush' : 'panel-body'}${bodyClassName ? ` ${bodyClassName}` : ''}`}>
        {children}
      </div>
    </section>
  )
}
