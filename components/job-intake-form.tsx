'use client';
import { ChoiceField } from '@/components/choice-field';


import { useState } from 'react';
import { createJob } from '@/lib/actions/jobs';
import { JobActionForm } from '@/components/job-action-form';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import Link from 'next/link';

type Option = { id: string; name: string };
type Client = Option & { defaultCategoryId: string | null };

const selectClass = 'h-10 w-full rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function JobIntakeForm({ clients, categories }: {
  clients: Client[];
  categories: (Option & { isBillable: boolean })[];
}) {
  const [clientId, setClientId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [newClient, setNewClient] = useState(clients.length === 0);

  function selectClient(id: string) {
    setClientId(id);
    const defaultCategoryId = clients.find((client) => client.id === id)?.defaultCategoryId;
    setCategoryId(categories.some((category) => category.id === defaultCategoryId) ? defaultCategoryId! : '');
  }

  const steps = [
    { title: 'Client & contact', content: (<Card>
        <CardHeader><CardTitle className="text-base">1. Client &amp; contact</CardTitle></CardHeader>
        <CardContent className="grid gap-5">
          <fieldset className="grid gap-3">
            <legend className="mb-2 text-sm font-medium">Who is requesting the work?</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="clientMode" checked={!newClient} onChange={() => { setNewClient(false); selectClient(clientId); }} disabled={clients.length === 0} />Existing client</label>
              <label className="flex items-center gap-2"><input type="radio" name="clientMode" checked={newClient} onChange={() => { setNewClient(true); setCategoryId(''); }} />New client</label>
            </div>
            {newClient ? (
              <FormField label="Client name" htmlFor="newClientName" required><Input id="newClientName" name="newClientName" required placeholder="Organization name" /></FormField>
            ) : (
              <FormField label="Client" htmlFor="clientId" required>
                <ChoiceField label="Client" id="clientId" name="clientId" required className={selectClass} value={clientId} onChange={(event) => selectClient(event.target.value)}>
                  <option value="" disabled>Select a client…</option>
                  {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                </ChoiceField>
              </FormField>
            )}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Contact name" htmlFor="contactName"><Input id="contactName" name="contactName" autoComplete="name" /></FormField>
            <FormField label="Department" htmlFor="contactDepartment"><Input id="contactDepartment" name="contactDepartment" /></FormField>
            <FormField label="Email" htmlFor="contactEmail"><Input id="contactEmail" name="contactEmail" type="email" autoComplete="email" /></FormField>
            <FormField label="Phone" htmlFor="contactPhone"><Input id="contactPhone" name="contactPhone" type="tel" autoComplete="tel" /></FormField>
          </div>
          <p className="text-xs text-muted-foreground">Add the contact details you have now. Unknown details can be left blank.</p>
        </CardContent>
      </Card>) },
    { title: 'Work request', content: (<Card>
        <CardHeader><CardTitle className="text-base">2. Request details</CardTitle></CardHeader>
        <CardContent className="grid gap-5">
          <FormField label="What work is needed?" htmlFor="notes" hint="Include the location, requested work, and any timing or special requirements.">
            <textarea id="notes" name="notes" rows={4} className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="Describe the incoming request…" />
          </FormField>
          <FormField label="Client Category" htmlFor="categoryId" required hint="Select the client category for this billable job.">
            <ChoiceField label="Client Category" id="categoryId" name="categoryId" required value={categoryId} onChange={(event) => setCategoryId(event.target.value)} className={selectClass}>
              <option value="" disabled>Select a category…</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name} · {category.isBillable ? 'Billable' : 'Non-billable'}</option>)}
            </ChoiceField>
          </FormField>

        </CardContent>
      </Card>) }
  ];

  return (
    <JobActionForm steps={steps} action={createJob} submitLabel="Create incoming job" pendingLabel="Creating job…" disabled={categories.length === 0}>
      {categories.length === 0 && <p className="text-sm text-destructive">An Admin needs to add an active Client Category before a job can be created.</p>}
      <div className="rounded border bg-muted/30 p-4 text-sm"><strong>Billable job</strong><p>Use an existing client or add a new client below.</p><Link className="underline" href="/jobs/new/service">Create non-billable service or CIP work instead</Link></div>


      <p className="rounded-md bg-muted p-3 text-sm">Next: Admin assigns a PM and an employee. The employee assesses the request and drafts the worksheet for PM review.</p>
    </JobActionForm>
  );
}
