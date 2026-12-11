import { proposalTotals } from '@/lib/proposals/queries';

type Line = { kind: 'material' | 'labor'; quantity: string; clientUnitPrice: string | null; wholesaleUnitCost: string | null };
export function materialProfit(lines: readonly Line[], discounts: Parameters<typeof proposalTotals>[1]) {
  const materials = lines.filter(line => line.kind === 'material');
  const incomplete = materials.filter(line => line.wholesaleUnitCost === null || line.clientUnitPrice === null).length;
  const cost = materials.reduce((sum, line) => sum + Math.round(Number(line.quantity) * Math.round(Number(line.wholesaleUnitCost ?? 0) * 100)), 0);
  const totals = proposalTotals(lines, discounts);
  const base = totals.materialsCents + totals.netLaborCents;
  const allocatedDiscount = base > 0 ? Math.min(totals.materialsCents, Math.round(totals.discountCents * totals.materialsCents / base)) : 0;
  return { cost, price: totals.materialsCents, incomplete, allocatedDiscount, before: incomplete ? null : totals.materialsCents - cost, after: incomplete ? null : totals.materialsCents - cost - allocatedDiscount };
}
