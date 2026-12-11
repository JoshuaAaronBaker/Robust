'use server';
import { jobIsBillable } from '@/lib/jobs/preparation';
import { randomUUID } from 'node:crypto';
import { db } from '@/lib/db';
import { jobs, proposals, billingInvoices, billingPayments, jobActivity, outgoingMessages } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { requireJobAccess } from '@/lib/access/jobs';
import { clientPoSatisfied } from '@/lib/jobs/workflow';
import { getBilling } from '@/lib/billing/queries';
import { cents } from '@/lib/billing/totals';
import { renderInvoicePdf } from '@/lib/billing/invoice-pdf';
import { storeDocument } from '@/lib/storage/documents';
import type { ProposalWithLines } from '@/lib/proposals/queries';
import { revalidatePath } from 'next/cache';
import type { JobFormState } from '@/lib/jobs/form-state';
import type { ApprovalTx } from '@/lib/approvals/guards';

function requestKey(form: FormData) {
  const key = String(form.get('requestKey') ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(key)) throw new Error('Refresh the form and try again');
  return key;
}
function reason(form: FormData, key: string) {
  const text = String(form.get(key) ?? '').trim();
  if (!text || text.length > 2000) throw new Error('Enter a reference or explanation (up to 2,000 characters)');
  return text;
}
function date(form: FormData, key: string) {
  const raw = String(form.get(key) ?? '');
  const parsed = new Date(raw+'T12:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== raw) throw new Error('Enter a valid date');
  return parsed;
}
async function reconcile(tx: ApprovalTx, jobId: string) {
  const job = await tx.query.jobs.findFirst({ where: eq(jobs.id, jobId) });
  if (!job?.workCompletedAt) return;
  const balance = await getBilling(jobId, tx);
  await tx.update(jobs).set({ status: balance.uninvoicedCents === 0 && balance.outstandingCents === 0 ? 'closed' : 'ready_to_invoice', updatedAt: new Date() }).where(eq(jobs.id, jobId));
}
async function run(jobId: string, operation: (tx: ApprovalTx, actorId: string) => Promise<void>): Promise<JobFormState> {
  try {
    const { user, job } = await requireJobAccess(jobId, 'billing');
    if (!jobIsBillable(job) || job.workflow !== 'project') throw new Error('Non-billable jobs do not use billing');
    await db.transaction(async tx => {
      await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
      await operation(tx, user.id);
      await reconcile(tx, jobId);
    });
    revalidatePath(`/jobs/${jobId}`, 'layout'); revalidatePath('/'); revalidatePath('/jobs'); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to update billing' }; }
}
export async function issueInvoice(jobId: string, _state: JobFormState, form: FormData) {
  return run(jobId, async (tx, actorId) => {
    const key = requestKey(form);
    if (await tx.query.billingInvoices.findFirst({ where: eq(billingInvoices.requestKey, key) })) return;
    const job = await tx.query.jobs.findFirst({ where: eq(jobs.id, jobId) });
    const proposal = await tx.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
    if (!job || job.status === 'cancelled' || proposal?.status !== 'signed' || !clientPoSatisfied(job)) throw new Error('Client approval and Client PO confirmation are required before invoicing');
    const balance = await getBilling(jobId, tx);
    if (!balance.snapshot) throw new Error('The released proposal snapshot is required before billing');
    const kind = String(form.get('kind'));
    if (kind !== 'progress' && kind !== 'final') throw new Error('Choose a progress or final invoice');
    if (kind === 'final' && !job.workCompletedAt) throw new Error('Complete the job before final invoicing');
    const amount = kind === 'final' ? balance.uninvoicedCents : cents(String(form.get('amount') ?? ''));
    if (amount <= 0 || amount > balance.uninvoicedCents) throw new Error('Invoice amount must be positive and no greater than the remaining uninvoiced balance');
    const dueAt = date(form, 'dueDate');
    const issuedAt = new Date();
    if (dueAt.toISOString().slice(0,10) < issuedAt.toISOString().slice(0,10)) throw new Error('Due date cannot precede the issue date');
    const id = randomUUID();
    const number = `RAVE-${issuedAt.getUTCFullYear()}-${id.replaceAll('-','').slice(0,12).toUpperCase()}`;
    const bytes = await renderInvoicePdf({ number, kind, issued: issuedAt.toISOString().slice(0,10), due: dueAt.toISOString().slice(0,10), amountCents: amount, previouslyInvoicedCents: balance.invoicedCents, paidCents: balance.paidCents, proposal: balance.snapshot.payload as unknown as ProposalWithLines });
    const doc = await storeDocument(jobId, 'invoice', number+'.pdf', 'application/pdf', bytes, tx);
    await tx.insert(billingInvoices).values({ id, jobId, number, kind, amountCents: amount, documentId: doc.id, actorId, requestKey: key, issuedAt, dueAt });
    await tx.insert(jobActivity).values({ jobId, actorId, event: 'invoice_issued', detail: `${number}: ${(amount/100).toFixed(2)}` });
  });
}
export async function recordPayment(jobId: string, invoiceId: string, _state: JobFormState, form: FormData) {
  return run(jobId, async (tx, actorId) => {
    const key = requestKey(form);
    if (await tx.query.billingPayments.findFirst({ where: eq(billingPayments.requestKey, key) })) return;
    const invoice = await tx.query.billingInvoices.findFirst({ where: and(eq(billingInvoices.id, invoiceId), eq(billingInvoices.jobId, jobId)) });
    if (!invoice || invoice.voidedAt) throw new Error('Invoice is missing or voided');
    const entries = await tx.select().from(billingPayments).where(eq(billingPayments.invoiceId, invoiceId));
    const amount = cents(String(form.get('amount') ?? ''));
    if (amount <= 0 || amount > invoice.amountCents - entries.reduce((sum,p) => sum+p.amountCents,0)) throw new Error('Payment exceeds the invoice balance or is not positive');
    const receivedAt = date(form, 'receivedDate');
    if (receivedAt.toISOString().slice(0,10) > new Date().toISOString().slice(0,10)) throw new Error('Payment date cannot be in the future');
    const reference = reason(form, 'reference');
    await tx.insert(billingPayments).values({ invoiceId, amountCents: amount, reference, receivedAt, actorId, requestKey: key });
    await tx.insert(jobActivity).values({ jobId, actorId, event: 'payment_recorded', detail: `${invoice.number}: ${(amount/100).toFixed(2)}; ${reference}` });
  });
}
export async function reversePayment(jobId: string, paymentId: string, _state: JobFormState, form: FormData) {
  return run(jobId, async (tx, actorId) => {
    const original = await tx.query.billingPayments.findFirst({ where: eq(billingPayments.id, paymentId) });
    if (!original || original.amountCents <= 0) throw new Error('Payment not found');
    const invoice = await tx.query.billingInvoices.findFirst({ where: and(eq(billingInvoices.id, original.invoiceId), eq(billingInvoices.jobId, jobId)) });
    if (!invoice) throw new Error('Payment does not belong to this job');
    if (await tx.query.billingPayments.findFirst({ where: eq(billingPayments.reversesId, paymentId) })) throw new Error('Payment already reversed');
    const reference = reason(form, 'reason');
    await tx.insert(billingPayments).values({ invoiceId: original.invoiceId, amountCents: -original.amountCents, reference, receivedAt: new Date(), actorId, requestKey: requestKey(form), reversesId: paymentId });
    await tx.insert(jobActivity).values({ jobId, actorId, event: 'payment_reversed', detail: `${paymentId}: ${reference}` });
  });
}
export async function voidInvoice(jobId: string, invoiceId: string, _state: JobFormState, form: FormData) {
  return run(jobId, async (tx, actorId) => {
    const invoice = await tx.query.billingInvoices.findFirst({ where: and(eq(billingInvoices.id, invoiceId), eq(billingInvoices.jobId, jobId)) });
    if (!invoice || invoice.voidedAt) throw new Error('Invoice is missing or already voided');
    const sends = await tx.select().from(outgoingMessages).where(eq(outgoingMessages.documentId, invoice.documentId));
    if (sends.some(send => send.status === 'pending' || send.status === 'uncertain')) throw new Error('Verify pending or uncertain email delivery before voiding this invoice');
    const entries = await tx.select().from(billingPayments).where(eq(billingPayments.invoiceId, invoiceId));
    if (entries.reduce((sum,p) => sum+p.amountCents,0) !== 0) throw new Error('Reverse recorded payments before voiding');
    const note = reason(form, 'reason');
    await tx.update(billingInvoices).set({ voidedAt: new Date(), voidReason: note }).where(eq(billingInvoices.id, invoiceId));
    await tx.insert(jobActivity).values({ jobId, actorId, event: 'invoice_voided', detail: `${invoice.number}: ${note}` });
  });
}

export async function sendInvoice(jobId: string, invoiceId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    const { user } = await requireJobAccess(jobId, 'billing');
    const invoice = await db.query.billingInvoices.findFirst({ where: and(eq(billingInvoices.id, invoiceId), eq(billingInvoices.jobId, jobId)) });
    if (!invoice || invoice.voidedAt) throw new Error('Invoice is missing or voided');
    const { deliverDocument } = await import('@/lib/email/delivery');
    await deliverDocument(jobId, invoice.documentId, user.id, String(form.get('recipient') ?? ''), `Invoice ${invoice.number}`);
    revalidatePath(`/jobs/${jobId}/billing`); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to send invoice' }; }
}
