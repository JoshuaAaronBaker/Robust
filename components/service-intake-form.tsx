'use client';
import { ChoiceField } from '@/components/choice-field';


import { useState } from 'react';
import { JobActionForm } from '@/components/job-action-form';
import { NonBillableServiceFields } from '@/components/non-billable-service-fields';
import type { JobFormState } from '@/lib/jobs/form-state';
import { COVERAGE_REASONS, serviceInputClass as input } from '@/lib/services/constants';

export type ServiceFormOptions = {
  clients: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  projects: { id: string; clientId: string; label: string }[];
};
type Defaults = { clientId: string; categoryId: string; originalProjectId: string | null; coverageReason: string | null; serviceReference: string | null; serviceStatus: string | null; updatedAt: Date; isCip: boolean };

export function ServiceIntakeForm({ clients, categories, projects, action, defaults }: ServiceFormOptions & {
  action: (state: JobFormState, form: FormData) => Promise<JobFormState>;
  defaults?: Defaults;
}) {
  const [client, setClient] = useState(defaults?.clientId ?? '');
  const [coverage, setCoverage] = useState(defaults?.coverageReason ?? 'maintenance');
  const [original, setOriginal] = useState(defaults?.originalProjectId ?? '');
  const [isCip, setIsCip] = useState(defaults?.isCip ?? false);
  const clientFields = (<div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-2 text-sm">Client
        <ChoiceField label="Client" required name="clientId" className={input} value={client} onChange={e => { setClient(e.target.value); setOriginal(''); }}>
          <option value="">Select a client…</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </ChoiceField>
      </div>
      <div className="grid gap-2 text-sm">Non-billable client category
        <ChoiceField label="Non-billable client category" required name="categoryId" className={input} defaultValue={defaults?.categoryId ?? ''}>
          <option value="">Select a category…</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </ChoiceField>
      </div>
    </div>);
  const coverageFields = (<div className="rounded-lg border bg-muted/30 p-4 grid gap-4">
      <h2 className="font-semibold">What covers this work?</h2>
      <div className="grid gap-2 text-sm">Coverage reason
        <ChoiceField label="Coverage reason" name="coverageReason" className={input} value={coverage} onChange={e => setCoverage(e.target.value)}>
          {Object.entries(COVERAGE_REASONS).filter(([value]) => !isCip || ['prior_agreement', 'included_ongoing'].includes(value)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </ChoiceField>
      </div>
      <div className="grid gap-2 text-sm">Original project (optional)
        <ChoiceField label="Original project (optional)" name="originalProjectId" className={input} disabled={!client} value={original} onChange={e => setOriginal(e.target.value)}>
          <option value="">No linked project — use a reference below if needed</option>
          {projects.filter(p => p.clientId === client).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
        </ChoiceField>
      </div>
      <label className="grid gap-2 text-sm">Job or agreement reference
        <textarea name="serviceReference" className={input} rows={2} maxLength={4000} defaultValue={defaults?.serviceReference ?? ''} required={isCip || (coverage !== 'maintenance' && !original)} placeholder="Previous job number, warranty details, or agreement covering this work" />
      </label>
      <p className="text-sm text-muted-foreground">The original project’s active PM will confirm coverage. If there is no linked PM, an admin will review it. Work can begin after approval.</p>
    </div>);
  const steps = [
    { title: 'Client', content: <section className="workspace-card grid gap-5 p-5"><h2 className="text-lg font-semibold">Who is this work for?</h2>    {clientFields}
      <label className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4 text-sm"><input type="checkbox" name="isCip" value="true" checked={isCip} onChange={event => { setIsCip(event.target.checked); if (event.target.checked) setCoverage('prior_agreement'); }} /><span><strong>CIP — contractual job with allotted hours</strong><br />Employees share an annual hours allowance. Admin/PM sets the allowance before approving coverage.</span></label>
</section> },
    { title: 'Work request', content: <section className="workspace-card grid gap-5 p-5"><h2 className="text-lg font-semibold">What needs attention?</h2>      <NonBillableServiceFields />
      <label className="grid gap-2 text-sm">What needs to be done?<textarea required name="notes" rows={3} maxLength={4000} className={input} /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-2 text-sm">Location / room<input name="serviceLocation" className={input} maxLength={500} /></label>
        <label className="grid gap-2 text-sm">Contact name<input name="contactName" className={input} maxLength={200} /></label>
        <label className="grid gap-2 text-sm">Contact email<input name="contactEmail" type="email" className={input} maxLength={320} /></label>
        <label className="grid gap-2 text-sm">Contact phone<input name="contactPhone" className={input} maxLength={80} /></label>
      </div>
</section> },
    { title: 'Coverage', content: <>    {coverageFields}</> },
  ];
  return <JobActionForm steps={defaults ? undefined : steps} action={action} submitLabel={defaults ? 'Save and request coverage approval' : 'Submit service ticket'} pendingLabel="Saving…" disabled={!categories.length}>
    {defaults && <><input type="hidden" name="expectedStatus" value={defaults.serviceStatus ?? ''} /><input type="hidden" name="expectedVersion" value={defaults.updatedAt.toISOString()} />    {clientFields}
    {coverageFields}</>}
    {!categories.length && <p role="alert">An admin needs to configure a non-billable client category first.</p>}
  </JobActionForm>;
}
