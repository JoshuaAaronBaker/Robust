import { db } from '@/lib/db';
import { purchaseOrders } from '@/lib/db/schema';
import { asc, eq } from 'drizzle-orm';

/**
 * Read helpers + money math for the Purchase Order module (ADR 0001/0004). A PO
 * is the vendor-facing projection of the Job's material lines: after the
 * Estimate is approved, its material lines are split **by Vendor** into one PO
 * per Vendor. A PO shows **wholesale cost only** — never labor, client prices,
 * or discounts (ADR 0001).
 *
 * Totals are never stored: each line is quantity × wholesale unit cost, summed
 * at read time. Money lives in numeric(12,2) columns surfaced as strings, so we
 * compute in whole cents to avoid float drift (mirrors estimates/proposals).
 */

export type PurchaseOrderWithLines = NonNullable<
  Awaited<ReturnType<typeof getPurchaseOrderById>>
>;
export type PurchaseOrderLine = PurchaseOrderWithLines['lines'][number];

/** All POs for a Job, each with its Vendor and lines, oldest first. */
export async function getPurchaseOrdersForJob(jobId: string) {
  return db.query.purchaseOrders.findMany({
    where: eq(purchaseOrders.jobId, jobId),
    with: {
      vendor: true,
      lines: { orderBy: (l, { asc }) => [asc(l.description)] },
    },
    orderBy: [asc(purchaseOrders.createdAt)],
  });
}

/** A single PO with Vendor, lines, and the Job/Client context the PDF needs. */
export async function getPurchaseOrderById(poId: string) {
  return db.query.purchaseOrders.findFirst({
    where: eq(purchaseOrders.id, poId),
    with: {
      vendor: true,
      lines: { orderBy: (l, { asc }) => [asc(l.description)] },
      job: { with: { client: true } },
    },
  });
}

/** quantity × wholesale unit cost, in whole cents. Missing cost counts as 0. */
export function poLineTotalCents(line: {
  quantity: string;
  wholesaleUnitCost: string | null;
}): number {
  const qty = Number(line.quantity) || 0;
  const cost = Number(line.wholesaleUnitCost) || 0;
  return Math.round(qty * cost * 100);
}

export function poTotalCents(
  lines: ReadonlyArray<{ quantity: string; wholesaleUnitCost: string | null }>,
): number {
  return lines.reduce((sum, line) => sum + poLineTotalCents(line), 0);
}

/** Format a cents integer as a plain decimal string, e.g. 12345 → "123.45". */
export function formatCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

/* ------------------------------------------------------------------ */
/* CSV import parsing (ADR 0004)                                        */
/* ------------------------------------------------------------------ */

/** A PO line parsed from a CSV row, ready to insert (no vendor — the PO owns it). */
export interface ParsedPoLine {
  description: string;
  modelNumber: string | null;
  quantity: string;
  wholesaleUnitCost: string | null;
}

/** Header aliases → canonical field, so column order/naming is forgiving. */
const HEADER_ALIASES: Record<string, keyof ParsedPoLine> = {
  description: 'description',
  desc: 'description',
  item: 'description',
  model: 'modelNumber',
  'model#': 'modelNumber',
  'model number': 'modelNumber',
  model_number: 'modelNumber',
  modelnumber: 'modelNumber',
  qty: 'quantity',
  quantity: 'quantity',
  cost: 'wholesaleUnitCost',
  'unit cost': 'wholesaleUnitCost',
  unit_cost: 'wholesaleUnitCost',
  wholesale: 'wholesaleUnitCost',
  'wholesale unit cost': 'wholesaleUnitCost',
  wholesale_unit_cost: 'wholesaleUnitCost',
};

/** Split one CSV line into fields, honouring double-quoted values with commas. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((f) => f.trim());
}

function toMoney(raw: string): string | null {
  const cleaned = raw.replace(/[$,]/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid cost "${raw}" in CSV`);
  return n.toFixed(2);
}

function toQuantity(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '1';
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Invalid quantity "${raw}" in CSV`);
  return String(n);
}

/**
 * Parse a CSV file into PO lines (ADR 0004). The first non-empty row is the
 * header; columns are matched by alias so order and exact naming are forgiving.
 * A `description` column is required. Rows with no description are skipped.
 */
export function parsePoLinesCsv(text: string): ParsedPoLine[] {
  const rows = text
    .split(/\r?\n/)
    .map((r) => r.trim())
    .filter((r) => r.length > 0);
  if (rows.length === 0) throw new Error('The CSV file is empty');

  const header = splitCsvLine(rows[0]).map((h) => h.toLowerCase());
  const cols = header.map((h) => HEADER_ALIASES[h]);
  if (!cols.includes('description')) {
    throw new Error('The CSV must have a "description" column');
  }

  const lines: ParsedPoLine[] = [];
  for (const row of rows.slice(1)) {
    const fields = splitCsvLine(row);
    const get = (field: keyof ParsedPoLine) => {
      const idx = cols.indexOf(field);
      return idx >= 0 ? (fields[idx] ?? '') : '';
    };

    const description = get('description');
    if (!description) continue; // blank row — skip

    lines.push({
      description,
      modelNumber: get('modelNumber') || null,
      quantity: toQuantity(get('quantity')),
      wholesaleUnitCost: toMoney(get('wholesaleUnitCost')),
    });
  }

  if (lines.length === 0) throw new Error('The CSV had no usable rows');
  return lines;
}
