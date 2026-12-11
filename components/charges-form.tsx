import { saveCharges } from '@/lib/actions/job-workflow';
import { JobActionForm } from '@/components/job-action-form';
export function ChargesForm({ version, jobId, taxAmount, shippingAmount, locked = false }: {version:string; jobId:string; taxAmount:string; shippingAmount:string;locked?:boolean}) {
  return <section className="my-6 max-w-xl rounded-lg border p-4">
    <h2 className="mb-2 font-semibold">Tax &amp; shipping</h2>
    <p className="mb-4 text-sm text-muted-foreground">Enter dollar amounts, not percentages. Added after any discount to the client total. Locked once submitted for review.</p>
    {locked ? <dl className="grid grid-cols-2 gap-3 text-sm"><dt>Tax</dt><dd>${taxAmount}</dd><dt>Shipping</dt><dd>${shippingAmount}</dd></dl> : <JobActionForm action={saveCharges.bind(null, jobId)} submitLabel="Save tax & shipping" pendingLabel="Saving…">
      <input type="hidden" name="expectedVersion" value={version} />
      <div className="grid grid-cols-2 gap-4">{[['taxAmount', 'Tax ($)', taxAmount], ['shippingAmount', 'Shipping ($)', shippingAmount]].map(([name,label,amount]) => <label key={name} className="grid gap-1 text-sm">{label}<input name={name} type="number" min="0" step="0.01" required defaultValue={amount} className="workspace-input" /></label>)}</div>
    </JobActionForm>}
  </section>;
}
