import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import type { ReactNode } from 'react'

interface InfoBannerProps {
  tone?: 'info' | 'success' | 'warn'
  children: ReactNode
}

export function InfoBanner({ tone = 'info', children }: InfoBannerProps) {
  const className = tone === 'warn' ? 'info-banner amber' : tone === 'success' ? 'info-banner teal' : 'info-banner'
  return (
    <div className={className}>
      {tone === 'warn' ? (
        <AlertTriangle className="icon" aria-hidden="true" />
      ) : tone === 'success' ? (
        <CheckCircle2 className="icon" aria-hidden="true" />
      ) : (
        <Info className="icon" aria-hidden="true" />
      )}
      <div>{children}</div>
    </div>
  )
}
