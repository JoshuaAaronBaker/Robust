import { estimates, lineItems, proposals, jobs } from '@/lib/db/schema';
import { asc, eq } from 'drizzle-orm';
import type { ApprovalTx } from './guards';

/** Notes alone are wording; line descriptions/models/vendors are scope. */
export async function financialSnapshot(tx: ApprovalTx, jobId: string) {
  const job = await tx.query.jobs.findFirst({ where: eq(jobs.id, jobId), columns: { isBillable: true, projectTypeId: true, productionTypeId: true, categoryId: true, clientId: true } });
  const estimate = await tx.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
  const proposal = await tx.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
  const lines = estimate ? await tx.select({ id: lineItems.id, kind: lineItems.kind, description: lineItems.description, modelNumber: lineItems.modelNumber, vendorId: lineItems.vendorId, quantity: lineItems.quantity, wholesaleUnitCost: lineItems.wholesaleUnitCost, clientUnitPrice: lineItems.clientUnitPrice }).from(lineItems).where(eq(lineItems.estimateId, estimate.id)).orderBy(asc(lineItems.id)) : [];
  return { scope: job, proposalContent: proposal?.content ?? {}, lines, laborDiscountType: estimate?.laborDiscountType, laborDiscountValue: estimate?.laborDiscountValue, taxAmount: estimate?.taxAmount, shippingAmount: estimate?.shippingAmount, discountType: proposal?.discountType, discountValue: proposal?.discountValue };
}
export function requiresFullReview(before: unknown, after: unknown) {
  const canonical = (value: unknown): string => {
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => JSON.stringify(k)+':'+canonical(v)).join(',') + '}';
    return JSON.stringify(value) ?? 'null';
  };
  return canonical(before) !== canonical(after);
}
