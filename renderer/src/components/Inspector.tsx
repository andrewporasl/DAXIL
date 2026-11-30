import React, { useState } from 'react'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true)
  return <section className={`inspector-section${open ? ' is-open' : ''}`}>
    <button className="inspector-heading" onClick={() => setOpen(value => !value)} aria-expanded={open}>
      <span className="section-title">{title}</span>
      <span className={`section-chevron ${open ? 'open' : ''}`} />
    </button>
    {open && <div className="inspector-body">{children}</div>}
  </section>
}

// The selected clip's controls, the layers on screen, then export. Sections with nothing to show are left out.
export default function Inspector({ clip, layers, deliver }: { clip: React.ReactNode; layers: React.ReactNode; deliver: React.ReactNode }) {
  return <div className="inspector">
    {clip && <Section title="Clip">{clip}</Section>}
    {layers && <Section title="Layers">{layers}</Section>}
    <Section title="Export">{deliver}</Section>
  </div>
}
