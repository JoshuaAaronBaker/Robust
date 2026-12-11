import { proposalSections, type ProposalContent } from '@/lib/proposals/content';

export function ProposalContentView({ content }: { content?: ProposalContent | null }) {
  const sections = proposalSections(content);
  if (!content?.title && !sections.length) return null;
  return <section aria-label="Proposal scope and terms" className="my-6 rounded-lg border bg-card p-5">
    <h2 className="text-lg font-semibold">{content?.title || 'Project scope and terms'}</h2>
    {sections.map(section => <div key={section.key} className="mt-5">
      <h3 className="font-semibold">{section.label}</h3>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm">{section.text}</p>
    </div>)}
  </section>;
}
