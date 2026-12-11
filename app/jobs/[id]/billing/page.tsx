import { ChoiceField } from '@/components/choice-field';
import { ActionPanel } from '@/components/action-panel';
import { jobIsBillable } from '@/lib/jobs/preparation';
import { clientPoSatisfied } from '@/lib/jobs/workflow';
import { randomUUID } from 'node:crypto';
import { requireJobAccess } from '@/lib/access/jobs';
import { getBilling } from '@/lib/billing/queries';
import { issueInvoice, recordPayment, reversePayment, voidInvoice, sendInvoice } from '@/lib/actions/billing';
import { JobActionForm } from '@/components/job-action-form';
import { formatUsd } from '@/lib/money';
import { db } from '@/lib/db';
import { outgoingMessages, proposals } from '@/lib/db/schema';
import { desc, eq } from 'drizzle-orm';

const input = 'rounded border p-2';
export default async function BillingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { job } = await requireJobAccess(id, 'billing');
  if (!jobIsBillable(job)) return <main className="p-8">This job is non-billable.</main>;
  const balance = await getBilling(id);
  const proposal = await db.query.proposals.findFirst({ where: eq(proposals.jobId, id), columns: { status: true } });
  const blocker = job.status === 'cancelled' ? 'This job is cancelled.' : proposal?.status !== 'signed' ? 'Record client approval before issuing invoices.' : !clientPoSatisfied(job) ? 'Confirm the Client PO requirement and record the required reference before issuing invoices.' : null;
  const messages = await db.select().from(outgoingMessages).where(eq(outgoingMessages.jobId,id)).orderBy(desc(outgoingMessages.createdAt));
  const today = new Date().toISOString().slice(0,10);
  const due = new Date(new Date(today+'T12:00:00Z').getTime()+30*86400000).toISOString().slice(0,10);
  return <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
    <h2 className="text-xl font-semibold">Billing &amp; collections</h2>
    <div className="grid gap-3 sm:grid-cols-4">{[['Approved total',balance.totalCents],['Invoiced / advances',balance.invoicedCents],['Payments',balance.paidCents],['Outstanding',balance.outstandingCents]].map(([label,amount])=><div className="workspace-card p-4" key={label}><p className="text-sm">{label}</p><strong>{formatUsd(Number(amount))}</strong></div>)}</div>
    {!balance.snapshot && <p className="rounded border p-3">Release the approved proposal before billing. Historical records remain below.</p>}
    {blocker && <p className="rounded border border-amber-300 p-3" role="status">{blocker}</p>}
    {balance.snapshot && !blocker && balance.uninvoicedCents > 0 && <ActionPanel title={<>Create invoice · {formatUsd(balance.uninvoicedCents)} remaining</>}>
      <JobActionForm action={issueInvoice.bind(null,id)} submitLabel="Issue invoice" pendingLabel="Issuing…"><input type="hidden" name="requestKey" value={randomUUID()} />
        <div className="grid gap-2">Invoice type<ChoiceField label="Invoice type" name="kind" className={input}><option value="progress">Progress invoice</option>{job.workCompletedAt && <option value="final">Final invoice (remaining balance)</option>}</ChoiceField></div>
        <label className="grid gap-2">Progress amount<input name="amount" type="number" min="0.01" step="0.01" max={balance.uninvoicedCents/100} className={input} /></label>
        <label className="grid gap-2">Due date<input name="dueDate" type="date" required defaultValue={due} min={today} className={input} /></label><p className="text-sm">Issuing preserves this PDF and invoice number. Sending to the client is a separate action.</p>
      </JobActionForm></ActionPanel>}
    {balance.invoices.map(invoice => {
      const entries = balance.payments.filter(p=>p.invoiceId===invoice.id);
      const paid = entries.reduce((n,p)=>n+p.amountCents,0);
      return <section key={invoice.id} className="workspace-card space-y-4 p-5"><h3 className="font-semibold">{invoice.number} · {formatUsd(invoice.amountCents)} · {invoice.voidedAt ? 'Voided' : paid === invoice.amountCents ? 'Paid' : 'Outstanding '+formatUsd(invoice.amountCents-paid)}</h3>
        <a className="underline" href={`/documents/${invoice.documentId}`}>Download issued PDF</a><p className="text-sm">Due {invoice.dueAt.toISOString().slice(0,10)}{invoice.voidReason && ` · ${invoice.voidReason}`}</p>
        {!invoice.voidedAt && <>
          <ActionPanel title={<>Send this invoice to the client</>}><JobActionForm action={sendInvoice.bind(null,id,invoice.id)} submitLabel={`Send ${invoice.number}`} pendingLabel="Sending…"><label className="grid gap-2">Recipient<input name="recipient" type="email" required defaultValue={job.contactEmail ?? ''} className={input} /></label><p>Attachment: {invoice.number}.pdf · issued {invoice.issuedAt.toISOString().slice(0,10)}</p></JobActionForm></ActionPanel>
          {paid < invoice.amountCents && <ActionPanel title={<>Record payment</>}><JobActionForm action={recordPayment.bind(null,id,invoice.id)} submitLabel="Record payment" pendingLabel="Saving…"><input type="hidden" name="requestKey" value={randomUUID()} /><label className="grid gap-2">Amount<input name="amount" type="number" min="0.01" step="0.01" max={(invoice.amountCents-paid)/100} required className={input} /></label><label className="grid gap-2">Received date<input name="receivedDate" type="date" required defaultValue={today} max={today} className={input} /></label><label className="grid gap-2">Payment reference<input name="reference" required maxLength={2000} className={input} /></label></JobActionForm></ActionPanel>}
          {paid === 0 && <ActionPanel title={<>Void unpaid invoice</>}><JobActionForm action={voidInvoice.bind(null,id,invoice.id)} submitLabel="Void invoice" pendingLabel="Voiding…"><label className="grid gap-2">Reason<input name="reason" required className={input} /></label></JobActionForm></ActionPanel>}
        </>}
        {entries.map(entry=><div key={entry.id} className="border-t pt-3 text-sm"><p>{entry.receivedAt.toISOString().slice(0,10)} · {formatUsd(entry.amountCents)} · {entry.reference}</p>{entry.amountCents > 0 && !entries.some(p=>p.reversesId===entry.id) && <ActionPanel title={<>Correct this payment</>}><JobActionForm action={reversePayment.bind(null,id,entry.id)} submitLabel="Reverse payment" pendingLabel="Reversing…"><input type="hidden" name="requestKey" value={randomUUID()} /><label className="grid gap-2">Correction reason<input name="reason" required className={input} /></label><p>The original receipt stays in history. Record the corrected payment afterward.</p></JobActionForm></ActionPanel>}</div>)}
      </section>;
    })}
    {(balance.legacyInvoices.length>0 || balance.legacyPayments.length>0) && <section className="rounded border p-5"><h3 className="font-semibold">Historical billing</h3>{balance.legacyInvoices.map(i=><p key={i.id}>{i.kind} invoice · {i.amount} · {i.status}</p>)}{balance.legacyPayments.map(p=><p key={p.id}>{p.kind} payment · {p.amount} · {p.status}</p>)}</section>}
    <section className="rounded border p-5"><h3 className="font-semibold">Delivery history</h3>{messages.map(m=><p className="mt-3 text-sm" key={m.id}>{m.createdAt.toLocaleString()} · {m.recipient} · {m.subject} · {m.status === 'pending' ? 'Pending — verify with sender if stale; do not resend' : m.status === 'accepted' ? 'Accepted by email provider' : m.status}{m.error && ` — ${m.error}`}</p>)}</section>
  </main>;
}
