import { db } from '@/lib/db';
import { estimates, lineItems, proposals } from '@/lib/db/schema';
import { asc, eq } from 'drizzle-orm';

/**
 * Read helpers + money math for the Proposal builder (ADR 0001). The Proposal is
 * the client-facing projection of the Job's single line set:
 *
 * - **Material** lines are the Estimate's lines (one shared set). The Proposal
 *   carries a manually-set `clientUnitPrice` on each; the markup % is DERIVED
 *   from wholesale vs. client price for display only, never an input.
 * - **Labor** lines are edited in the worksheet or Proposal — `clientUnitPrice` only, no
 *   wholesale cost and no markup.
 *
 * Totals are never stored: materials subtotal + labor subtotal − discount + tax + shipping =
 * grand total, all summed at read time. Money lives in numeric(12,2) columns
 * surfaced as strings, so we compute in whole cents to avoid float drift.
 */

export type ProposalWithLines = NonNullable<Awaited<ReturnType<typeof getProposalForJob>>>;
export type ProposalLine = ProposalWithLines['lineItems'][number];

/**
 * The Proposal for a Job together with its full line set (material + labor) and
 * the Job/Client context the PDF needs. Returns undefined until a Proposal row
 * exists. The line items belong to the Job's Estimate (one shared set, ADR
 * 0001), so they're loaded via the Estimate and stitched onto the Proposal.
 */
export async function getProposalForJob(jobId: string, source: typeof db | import('@/lib/approvals/guards').ApprovalTx = db) {
  const proposal = await source.query.proposals.findFirst({
    where: eq(proposals.jobId, jobId),
    with: {
      job: {
        with: { client: true, projectType: true, productionType: true },
      },
    },
  });
  if (!proposal) return undefined;

  const estimate = await source.query.estimates.findFirst({
    where: eq(estimates.jobId, jobId),
    with: {
      lineItems: {
        with: { vendor: true },
        orderBy: [asc(lineItems.kind), asc(lineItems.position)],
      },
    },
  });

  return { ...proposal, laborDiscountType: estimate?.laborDiscountType ?? null, laborDiscountValue: estimate?.laborDiscountValue ?? null, taxAmount: estimate?.taxAmount ?? '0', shippingAmount: estimate?.shippingAmount ?? '0', lineItems: estimate?.lineItems ?? [] };
}

export function materialLines<T extends { kind: 'material' | 'labor' }>(lines: ReadonlyArray<T>): T[] {
  return lines.filter((l) => l.kind === 'material');
}

export function laborLines<T extends { kind: 'material' | 'labor' }>(lines: ReadonlyArray<T>): T[] {
  return lines.filter((l) => l.kind === 'labor');
}

/** quantity × client unit price, in whole cents. A line with no client price counts as 0. */
export function lineClientTotalCents(line: { quantity: string; clientUnitPrice: string | null }): number {
  const qty = Number(line.quantity) || 0;
  const price = Number(line.clientUnitPrice) || 0;
  return Math.round(qty * price * 100);
}

function subtotalCents(lines: ReadonlyArray<{ quantity: string; clientUnitPrice: string | null }>): number {
  return lines.reduce((sum, line) => sum + lineClientTotalCents(line), 0);
}

/**
 * Derived markup % for a material line: (client − wholesale) / wholesale × 100.
 * Display-only and never stored (ADR 0001). Returns null when there's no
 * wholesale basis or no client price yet to compare against.
 */
export function markupPercent(line: {
  wholesaleUnitCost: string | null;
  clientUnitPrice: string | null;
}): number | null {
  const wholesale = Number(line.wholesaleUnitCost);
  const client = Number(line.clientUnitPrice);
  if (!Number.isFinite(wholesale) || wholesale <= 0) return null;
  if (!Number.isFinite(client) || line.clientUnitPrice === null) return null;
  return ((client - wholesale) / wholesale) * 100;
}

export type ProposalTotals = {
  materialsCents: number;
  laborCents: number;
  laborDiscountCents: number;
  netLaborCents: number;
  discountCents: number;
  grandTotalCents: number;
};

/**
 * The full set of Proposal totals, all derived from stored line data and the
 * Proposal's discount (ADR 0001) — nothing here is ever typed by the user.
 * Labor discount applies only to labor. Project discount then applies to
 * materials + remaining labor, before tax and shipping. Each discount is
 * capped at its own base so neither labor nor the project goes negative.
 */
export function proposalTotals(
  lines: ReadonlyArray<{ kind: 'material' | 'labor'; quantity: string; clientUnitPrice: string | null }>,
  discount: { discountType: 'percent' | 'amount' | null; discountValue: string | null; laborDiscountType?: 'percent' | 'amount' | null; laborDiscountValue?: string | null; taxAmount?: string; shippingAmount?: string },
): ProposalTotals {
  const materialsCents = subtotalCents(materialLines(lines));
  const laborCents = subtotalCents(laborLines(lines));
  const laborDiscountCents = discountForBase(laborCents, discount.laborDiscountType, discount.laborDiscountValue);
  const netLaborCents = laborCents - laborDiscountCents;
  const subtotal = materialsCents + netLaborCents;

  const discountCents = discountForBase(subtotal, discount.discountType, discount.discountValue);

  return {
    materialsCents,
    laborCents,
    laborDiscountCents,
    netLaborCents,
    discountCents,
    grandTotalCents: subtotal - discountCents + Math.round(Number(discount.taxAmount ?? 0) * 100) + Math.round(Number(discount.shippingAmount ?? 0) * 100),
  };
}

function discountForBase(base: number, type?: 'percent' | 'amount' | null, raw?: string | null) {
  const value = Number(raw);
  if (!type || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(base, type === 'percent' ? Math.round(base * value / 100) : Math.round(value * 100));
}

/** Format a cents integer as a plain decimal string, e.g. 12345 → "123.45". */
export function formatCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** Format a derived markup % for display, e.g. 33.333… → "33.3%". Null → "—". */
export function formatMarkup(pct: number | null): string {
  return pct === null ? '—' : `${pct.toFixed(1)}%`;
}
