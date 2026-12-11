export function cents(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error('Enter an amount with at most two decimal places');
  const result = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(result) || result > 999999999999) throw new Error('Amount is too large');
  return result;
}
export function billingTotals(totalCents: number, invoicedCents: number, paidCents: number) {
  return { totalCents, invoicedCents, paidCents, uninvoicedCents: Math.max(0, totalCents - invoicedCents), outstandingCents: Math.max(0, invoicedCents - paidCents) };
}
