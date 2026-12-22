export function BrandMark({ className = 'brand-mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" rx="12" fill="#1565d8" />
      <path d="M8 25a12 12 0 0 1 24 0" fill="none" stroke="#bfe8ff" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M12.5 25a7.5 7.5 0 0 1 15 0" fill="none" stroke="#7fd8ff" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="20" cy="25" r="2.4" fill="#ffffff" />
    </svg>
  )
}
