import { ChevronLeft, ChevronRight } from 'lucide-react'

interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onChange: (page: number) => void
}

export function Pagination({ page, pageSize, total, onChange }: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, total)

  const pages = Array.from({ length: totalPages }, (_, index) => index + 1).filter((item) => {
    if (totalPages <= 7) return true
    return item === 1 || item === totalPages || Math.abs(item - page) <= 1
  })

  return (
    <div className="pagination">
      <span>
        显示 {start}–{end} 条，共 {total} 条
      </span>
      <div className="pages">
        <button
          className="page-btn"
          type="button"
          aria-label="上一页"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft className="icon icon-sm" aria-hidden="true" />
        </button>
        {pages.map((item, index) => {
          const previous = pages[index - 1]
          return (
            <span key={item} className="inline">
              {previous && item - previous > 1 ? <span className="muted">…</span> : null}
              <button
                className={`page-btn${item === page ? ' is-current' : ''}`}
                type="button"
                onClick={() => onChange(item)}
              >
                {item}
              </button>
            </span>
          )
        })}
        <button
          className="page-btn"
          type="button"
          aria-label="下一页"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
        >
          <ChevronRight className="icon icon-sm" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
