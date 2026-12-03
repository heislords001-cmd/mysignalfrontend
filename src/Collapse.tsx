import { useState, type ReactNode } from 'react'

// A section that opens and closes, so a page stays readable.
export default function Collapse({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="collapse">
      <button className="collapse-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{title}</span><span className="collapse-chev">{open ? '−' : '+'}</span>
      </button>
      {open && <div className="collapse-body">{children}</div>}
    </div>
  )
}
