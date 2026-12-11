/** Client-facing commitments. These fields are reviewed together with pricing. */
export const PROPOSAL_SECTIONS = [
  { key: 'projectScope', label: 'Project scope' },
  { key: 'introduction', label: 'Proposal introduction' },
  { key: 'overview', label: 'Project overview' },
  { key: 'objectives', label: 'Objectives' },
  { key: 'audio', label: 'System overview — Audio' },
  { key: 'video', label: 'System overview — Video' },
  { key: 'control', label: 'System overview — Control' },
  { key: 'conferencing', label: 'System overview — Conferencing' },
  { key: 'connectivity', label: 'System overview — Connectivity' },
  { key: 'laborScope', label: 'Labor scope' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'supportWarranty', label: 'Support & warranty' },
  { key: 'conclusion', label: 'Conclusion' },
  { key: 'clientResponsibilities', label: 'Client responsibilities' },
  { key: 'disclaimers', label: 'Disclaimers' },
  { key: 'exclusions', label: 'Exclusions' },
  { key: 'deliverablesTraining', label: 'Deliverables & training' },
] as const;

export type ProposalContent = Partial<Record<'title' | typeof PROPOSAL_SECTIONS[number]['key'], string>>;

export function proposalSections(content?: ProposalContent | null) {
  return PROPOSAL_SECTIONS.flatMap(section => {
    const text = content?.[section.key]?.trim();
    return text ? [{ ...section, text }] : [];
  });
}

export function parseProposalContent(form: FormData): ProposalContent {
  const content: ProposalContent = {};
  let length = 0;
  for (const field of [{ key: 'title', label: 'Project title' } as const, ...PROPOSAL_SECTIONS]) {
    const value = form.get(field.key);
    if (typeof value !== 'string') throw new Error('The proposal form is incomplete. Refresh before saving');
    const text = value.trim();
    const limit = field.key === 'title' ? 200 : 8000;
    if (text.length > limit) throw new Error(`${field.label} must be ${limit.toLocaleString()} characters or fewer`);
    length += text.length;
    if (text) content[field.key] = text;
  }
  if (length > 50000) throw new Error('Proposal details must be 50,000 characters or fewer in total');
  return content;
}
