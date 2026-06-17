/**
 * Format a whole-cents integer as US currency for the generated documents,
 * e.g. 1150000 → "$11,500.00" (thousands separators + the $ sign). Used by the
 * branded Proposal and Purchase Order PDFs so every figure reads consistently.
 */
const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function formatUsd(cents: number): string {
  return USD.format(cents / 100);
}
