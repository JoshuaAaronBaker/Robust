'use client';
import { ChoiceField } from '@/components/choice-field';


import { useState } from 'react';
import { FormField } from '@/components/ui/form-field';
import { NON_BILLABLE_SERVICE_CATEGORIES, nonBillableServices } from '@/lib/jobs/non-billable';

const selectClass = 'h-10 w-full rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function NonBillableServiceFields() {
  const [category, setCategory] = useState('');
  return <div className="grid gap-4">
    <FormField label="Non-billable service category" htmlFor="nonBillableServiceCategory" required>
      <ChoiceField label="Non-billable service category" id="nonBillableServiceCategory" required value={category} onChange={event => setCategory(event.target.value)} className={selectClass}>
        <option value="" disabled>Select a service category…</option>
        {NON_BILLABLE_SERVICE_CATEGORIES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
      </ChoiceField>
    </FormField>
    <FormField label="Service" htmlFor="nonBillableReason" required hint="Customer support, User error, and Incidents not RAVE related are available in every service category.">
      <ChoiceField label="Service" key={category} id="nonBillableReason" name="nonBillableReason" required defaultValue="" disabled={!category} className={selectClass}>
        <option value="" disabled>{category ? 'Select a service…' : 'Choose a service category first'}</option>
        {nonBillableServices(category).map(service => <option key={service.value} value={service.value}>{service.label}</option>)}
      </ChoiceField>
    </FormField>
  </div>;
}
