'use client';
import { useId, useState, type ReactNode } from 'react';

export function LineTabs({ materials, labor, proposal, summary }: { materials: ReactNode; labor: ReactNode; proposal?: ReactNode; summary?: ReactNode }) {
  const [selected, setSelected] = useState(0);
  const id = useId();
  const sections = [{ label: 'Materials', content: materials }, { label: 'Labor', content: labor }, ...(proposal ? [{ label: 'Proposal', content: proposal }] : []), ...(summary ? [{ label: 'Summary', content: summary }] : [])];
  return <div className="workspace-card overflow-hidden">
    <div role="tablist" aria-label="Worksheet sections" className="flex overflow-x-auto border-b bg-muted/30 px-2 sm:px-5">
      {sections.map(({ label }, i) => <button key={label} type="button" role="tab" id={`${id}-tab-${i}`} aria-controls={`${id}-panel-${i}`} aria-selected={selected === i} tabIndex={selected === i ? 0 : -1}
        onClick={() => setSelected(i)} onKeyDown={(e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { e.preventDefault(); const next = e.key === 'Home' ? 0 : e.key === 'End' ? sections.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + sections.length) % sections.length; setSelected(next); document.getElementById(`${id}-tab-${next}`)?.focus(); } }}
        className={`shrink-0 border-b-2 px-4 py-4 text-sm font-semibold transition-colors ${selected === i ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{label}</button>)}
    </div>
    {sections.map(({ content }, i) => <div key={i} role="tabpanel" id={`${id}-panel-${i}`} aria-labelledby={`${id}-tab-${i}`} hidden={selected !== i} tabIndex={0} className="min-w-0 p-4 sm:p-6">{content}</div>)}
  </div>;
}
