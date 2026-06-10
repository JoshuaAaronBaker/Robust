import { db } from '@/lib/db';
import { estimateTemplates, estimates, lineItems } from '@/lib/db/schema';
import { and, asc, eq, isNull, or } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

/**
 * Read helpers for the Estimate builder (ADR 0001). The Estimate is the single
 * source of material line items; totals are always DERIVED here from the lines,
 * never stored. Money lives in numeric(12,2) columns surfaced as strings, so we
 * compute in cents to avoid float drift.
 */

export type EstimateWithLines = NonNullable<Awaited<ReturnType<typeof getEstimateForJob>>>;
export type EstimateLine = EstimateWithLines['lineItems'][number];

export async function getEstimateForJob(jobId: string) {
  return db.query.estimates.findFirst({
    where: eq(estimates.jobId, jobId),
    with: {
      lineItems: {
        // The Estimate worksheet is materials-only (CONTEXT.md). Labor lines
        // live on the same line set but belong to the Proposal alone (ADR 0001).
        where: eq(lineItems.kind, 'material'),
        with: { vendor: true, catalogItem: true },
        orderBy: [asc(lineItems.position)],
      },
    },
  });
}

/** quantity × wholesale unit cost, in whole cents. Missing cost counts as 0. */
export function lineTotalCents(line: { quantity: string; wholesaleUnitCost: string | null }): number {
  const qty = Number(line.quantity) || 0;
  const cost = Number(line.wholesaleUnitCost) || 0;
  return Math.round(qty * cost * 100);
}

export function estimateTotalCents(lines: ReadonlyArray<{ quantity: string; wholesaleUnitCost: string | null }>): number {
  return lines.reduce((sum, line) => sum + lineTotalCents(line), 0);
}

/** Format a cents integer as a plain decimal string, e.g. 12345 → "123.45". */
export function formatCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

/**
 * Estimate Templates eligible to seed this Job's Estimate: a template matches
 * when each of its type axes either matches the Job's value or is left open
 * (null = "any"). Most-specific matches sort first.
 */
export async function matchingTemplatesForJob(job: {
  projectTypeId: string | null;
  productionTypeId: string | null;
}) {
  const matchesAxis = (column: PgColumn, jobValue: string | null) =>
    jobValue ? or(isNull(column), eq(column, jobValue)) : isNull(column);

  const all = await db.query.estimateTemplates.findMany({
    where: and(
      matchesAxis(estimateTemplates.projectTypeId, job.projectTypeId),
      matchesAxis(estimateTemplates.productionTypeId, job.productionTypeId),
    ),
    with: { lines: { columns: { id: true } } },
    orderBy: [asc(estimateTemplates.name)],
  });

  // Surface the more specific templates (those that pin a type) first.
  const specificity = (t: { projectTypeId: string | null; productionTypeId: string | null }) =>
    (t.projectTypeId ? 1 : 0) + (t.productionTypeId ? 1 : 0);
  return all.sort((a, b) => specificity(b) - specificity(a));
}
