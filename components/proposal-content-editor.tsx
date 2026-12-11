'use client';
import { useState } from 'react';
import { PROPOSAL_SECTIONS, type ProposalContent } from '@/lib/proposals/content';
import { saveProposalContent } from '@/lib/actions/proposals';
import { JobActionForm } from './job-action-form';

const groups = [
  { label: 'Overview', keys: ['projectScope', 'introduction', 'overview', 'objectives'] },
  { label: 'System design', keys: ['audio', 'video', 'control', 'conferencing', 'connectivity'] },
  { label: 'Delivery', keys: ['laborScope', 'timeline', 'deliverablesTraining', 'conclusion'] },
  { label: 'Terms', keys: ['supportWarranty', 'clientResponsibilities', 'disclaimers', 'exclusions'] },
];
export function ProposalContentEditor({ jobId, version, content }: { jobId: string; version: string; content: ProposalContent | null }) {
  const [selected, setSelected] = useState(0);
  return <section><h3 className="font-semibold">Proposal details</h3><p className="mb-5 mt-1 text-sm text-muted-foreground">Client-facing scope and terms. Leave unused sections blank.</p>
    <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Proposal sections">{groups.map((group, index) => <button key={group.label} type="button" aria-pressed={selected === index} onClick={() => setSelected(index)} className={`rounded-full border px-4 py-2 text-sm ${selected === index ? 'border-primary bg-accent font-medium text-accent-foreground' : 'hover:bg-muted'}`}>{group.label}</button>)}</div>
    <JobActionForm key={version} action={saveProposalContent.bind(null, jobId)} submitLabel="Save proposal details" pendingLabel="Saving…">
      <input type="hidden" name="expectedVersion" value={version} />
      <div hidden={selected !== 0}><label className="workspace-label">Project title<input name="title" maxLength={200} defaultValue={content?.title ?? ''} placeholder="e.g. BHI Training Room 1" className="workspace-input" /></label></div>
      {groups.map((group, index) => <div key={group.label} hidden={selected !== index}><div className="grid gap-5">{PROPOSAL_SECTIONS.filter(section => group.keys.includes(section.key)).map(section => <label key={section.key} className="workspace-label">{section.label}<textarea name={section.key} rows={3} maxLength={8000} defaultValue={content?.[section.key] ?? ''} className="workspace-input" /></label>)}</div></div>)}
      <p className="text-xs text-muted-foreground">Save applies to all four sections. Scope and terms changes restart management approvals.</p>
    </JobActionForm>
  </section>;
}
