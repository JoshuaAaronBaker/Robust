import { db } from '@/lib/db';
import { billingInvoices, billingPayments, invoices, payments, proposalSnapshots } from '@/lib/db/schema';
import { eq, inArray } from 'drizzle-orm';
import { billingTotals } from './totals';
import type { ApprovalTx } from '@/lib/approvals/guards';

export async function getBilling(jobId: string, tx: ApprovalTx | typeof db = db) {
  const snapshot = await tx.query.proposalSnapshots.findFirst({ where: eq(proposalSnapshots.jobId, jobId) });
  const issued = await tx.select().from(billingInvoices).where(eq(billingInvoices.jobId, jobId));
  const receipts = issued.length ? await tx.select().from(billingPayments).where(inArray(billingPayments.invoiceId, issued.map(i => i.id))) : [];
  const legacyInvoices = await tx.select().from(invoices).where(eq(invoices.jobId, jobId));
  const legacyPayments = await tx.select().from(payments).where(eq(payments.jobId, jobId));
  const legacyBilled = legacyInvoices.filter(i => i.status !== 'draft').reduce((n, i) => n + Math.round(Number(i.amount) * 100), 0);
  // Receipts not attached to an issued legacy invoice count as historic advances,
  // preventing those already-paid amounts being invoiced a second time.
  const legacyReceived = legacyPayments.filter(p => p.status === 'received');
  const issuedLegacyIds = new Set(legacyInvoices.filter(i => i.status !== 'draft').map(i => i.id));
  const advances = legacyReceived.filter(p => !p.invoiceId || !issuedLegacyIds.has(p.invoiceId)).reduce((n,p) => n + Math.round(Number(p.amount)*100),0);
  const billed = legacyBilled + advances + issued.filter(i => !i.voidedAt).reduce((n,i) => n + i.amountCents,0);
  const paid = receipts.reduce((n,p) => n + p.amountCents,0) + legacyReceived.reduce((n,p) => n + Math.round(Number(p.amount)*100),0);
  return { snapshot, invoices: issued, payments: receipts, legacyInvoices, legacyPayments, ...billingTotals(snapshot?.totalCents ?? 0, billed, paid) };
}
