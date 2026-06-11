'use server';

import { db } from '@/lib/db';
import {
  emailMessages,
  estimates,
  lineItems,
  poTemplateLines,
  poTemplates,
  purchaseOrderLines,
  purchaseOrders,
  stageRecords,
  vendors,
} from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { getMailer } from '@/lib/email/mailer';
import { getPurchaseOrderById } from '@/lib/purchase-orders/queries';
import { parsePoLinesCsv } from '@/lib/purchase-orders/queries';
import { renderPurchaseOrderPdf } from '@/lib/purchase-orders/po-pdf';

/**
 * The Purchase Order module (ADR 0001/0004) — the native replacement for RAVE.
 * After the Estimate is approved, a User with the **Finance capability** (ADR
 * 0006) generates POs by splitting the Estimate's material lines **by Vendor**:
 * one PO per Vendor. Each PO line keeps a `sourceLineItemId` back-reference to
 * the Estimate line it came from, so ordered-vs-quoted can be reconciled later.
 *
 * Lifecycle (ADR 0004): **pending → approved**, or **cancelled**. Pending POs can
 * be edited or deleted; approved POs are locked from editing but can be printed,
 * forwarded by email, or cancelled. A PO shows wholesale cost only — never labor
 * or client prices.
 *
 * Finance is the gate for the whole module ("gates who may view and manage POs",
 * ADR 0004), enforced server-side here regardless of Role — even an Admin
 * without the flag is forbidden (surfaced as 403 at the route).
 */

/** The workflow stage stamped when POs are generated (ADR 0002, stage 19). */
const GENERATE_POS_STAGE = 'generate_purchase_orders';

/**
 * Finance guard. The Finance capability is a cross-cutting flag (ADR 0006),
 * independent of Role. A User without it cannot manage POs.
 */
async function requireFinance() {
  const session = await auth();
  const user = session?.user;
  if (!user || !user.isFinance) throw new Error('Forbidden');
  return user;
}

function field(formData: FormData, key: string): string | null {
  const value = (formData.get(key) as string | null)?.trim();
  return value ? value : null;
}

function money(formData: FormData, key: string): string | null {
  const raw = field(formData, key);
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${key} must be a non-negative number`);
  return n.toFixed(2);
}

function quantity(formData: FormData): string {
  const raw = field(formData, 'quantity');
  if (!raw) return '1';
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error('Quantity must be a positive number');
  return String(n);
}

function path(jobId: string) {
  return `/jobs/${jobId}/purchase-orders`;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Load a PO and assert it belongs to the Job and is still editable (pending). */
async function requirePendingPo(poId: string, jobId: string) {
  const po = await db.query.purchaseOrders.findFirst({
    where: and(eq(purchaseOrders.id, poId), eq(purchaseOrders.jobId, jobId)),
    columns: { id: true, status: true },
  });
  if (!po) throw new Error('Purchase Order not found');
  if (po.status !== 'pending') {
    throw new Error('This Purchase Order is locked — only pending POs can be edited');
  }
  return po;
}

/* ------------------------------------------------------------------ */
/* Generate — split the approved Estimate's material lines by Vendor    */
/* ------------------------------------------------------------------ */

/**
 * Generate POs from the Job's approved Estimate (ADR 0001/0004). Material lines
 * are grouped by Vendor into one PO per Vendor; each PO line carries its source
 * Estimate line reference. Idempotent per Vendor: a Vendor that already has a PO
 * on this Job is skipped, so re-running picks up newly-added Vendors without
 * duplicating. Material lines with no Vendor can't form a vendor PO and are
 * skipped. Date-stamps stage 19.
 */
export async function generatePurchaseOrders(jobId: string) {
  const user = await requireFinance();

  await db.transaction(async (tx) => {
    const estimate = await tx.query.estimates.findFirst({
      where: eq(estimates.jobId, jobId),
      with: {
        lineItems: { where: eq(lineItems.kind, 'material') },
      },
    });
    if (!estimate) throw new Error('This Job has no Estimate');
    if (!estimate.approvedAt) {
      throw new Error('The Estimate must be approved before Purchase Orders can be generated');
    }

    // Group material lines by Vendor; lines without a Vendor are skipped.
    const byVendor = new Map<string, typeof estimate.lineItems>();
    for (const line of estimate.lineItems) {
      if (!line.vendorId) continue;
      const group = byVendor.get(line.vendorId) ?? [];
      group.push(line);
      byVendor.set(line.vendorId, group);
    }
    if (byVendor.size === 0) {
      throw new Error('The Estimate has no material lines with a Vendor to order from');
    }

    // Skip Vendors that already have a PO on this Job (idempotent re-run).
    const existing = await tx.query.purchaseOrders.findMany({
      where: eq(purchaseOrders.jobId, jobId),
      columns: { vendorId: true },
    });
    const haveVendor = new Set(existing.map((p) => p.vendorId));

    let created = 0;
    for (const [vendorId, lines] of Array.from(byVendor.entries())) {
      if (haveVendor.has(vendorId)) continue;

      const [po] = await tx
        .insert(purchaseOrders)
        .values({ jobId, vendorId })
        .returning();

      await tx.insert(purchaseOrderLines).values(
        lines.map((line) => ({
          purchaseOrderId: po.id,
          sourceLineItemId: line.id,
          description: line.description,
          modelNumber: line.modelNumber,
          quantity: line.quantity,
          wholesaleUnitCost: line.wholesaleUnitCost,
        })),
      );
      created++;
    }

    if (created === 0) {
      throw new Error('Purchase Orders have already been generated for every Vendor');
    }

    await stampStage(tx, GENERATE_POS_STAGE, jobId, user.id);
  });

  revalidatePath(path(jobId));
  revalidatePath('/jobs');
}

/** Date-stamp a stage as completed by the acting User (ADR 0002). */
async function stampStage(tx: Tx, stageKey: string, jobId: string, userId: string) {
  await tx
    .insert(stageRecords)
    .values({ stageKey, jobId, completedAt: new Date(), completedById: userId });
}

/* ------------------------------------------------------------------ */
/* Line editing — pending POs only                                      */
/* ------------------------------------------------------------------ */

export async function addPoLine(poId: string, jobId: string, formData: FormData) {
  await requireFinance();
  await requirePendingPo(poId, jobId);

  const description = field(formData, 'description');
  if (!description) throw new Error('Line description is required');

  await db.insert(purchaseOrderLines).values({
    purchaseOrderId: poId,
    description,
    modelNumber: field(formData, 'modelNumber'),
    quantity: quantity(formData),
    wholesaleUnitCost: money(formData, 'wholesaleUnitCost'),
  });

  await touch(poId);
  revalidatePath(path(jobId));
}

export async function updatePoLine(lineId: string, poId: string, jobId: string, formData: FormData) {
  await requireFinance();
  await requirePendingPo(poId, jobId);

  const description = field(formData, 'description');
  if (!description) throw new Error('Line description is required');

  await db
    .update(purchaseOrderLines)
    .set({
      description,
      modelNumber: field(formData, 'modelNumber'),
      quantity: quantity(formData),
      wholesaleUnitCost: money(formData, 'wholesaleUnitCost'),
    })
    .where(and(eq(purchaseOrderLines.id, lineId), eq(purchaseOrderLines.purchaseOrderId, poId)));

  await touch(poId);
  revalidatePath(path(jobId));
}

export async function deletePoLine(lineId: string, poId: string, jobId: string) {
  await requireFinance();
  await requirePendingPo(poId, jobId);

  await db
    .delete(purchaseOrderLines)
    .where(and(eq(purchaseOrderLines.id, lineId), eq(purchaseOrderLines.purchaseOrderId, poId)));

  await touch(poId);
  revalidatePath(path(jobId));
}

/** Bump the PO's updatedAt after a line change. */
async function touch(poId: string) {
  await db
    .update(purchaseOrders)
    .set({ updatedAt: new Date() })
    .where(eq(purchaseOrders.id, poId));
}

/* ------------------------------------------------------------------ */
/* Lifecycle — delete (pending), approve (Finance), cancel              */
/* ------------------------------------------------------------------ */

/** Delete a pending PO entirely. Approved/cancelled POs must be cancelled instead. */
export async function deletePurchaseOrder(poId: string, jobId: string) {
  await requireFinance();
  await requirePendingPo(poId, jobId);

  await db.delete(purchaseOrders).where(eq(purchaseOrders.id, poId)); // cascades lines
  revalidatePath(path(jobId));
}

/**
 * Approve a pending PO (Finance, ADR 0004). Records the approver + timestamp and
 * locks the PO from further line editing. Only a pending PO can be approved.
 */
export async function approvePurchaseOrder(poId: string, jobId: string) {
  const user = await requireFinance();

  await db.transaction(async (tx) => {
    const po = await tx.query.purchaseOrders.findFirst({
      where: and(eq(purchaseOrders.id, poId), eq(purchaseOrders.jobId, jobId)),
      columns: { id: true, status: true },
    });
    if (!po) throw new Error('Purchase Order not found');
    if (po.status === 'approved') throw new Error('This Purchase Order is already approved');
    if (po.status === 'cancelled') throw new Error('A cancelled Purchase Order cannot be approved');

    const now = new Date();
    await tx
      .update(purchaseOrders)
      .set({ status: 'approved', approvedById: user.id, approvedAt: now, updatedAt: now })
      .where(eq(purchaseOrders.id, poId));
  });

  revalidatePath(path(jobId));
}

/** Cancel a PO (Finance, ADR 0004). A pending or approved PO can be cancelled. */
export async function cancelPurchaseOrder(poId: string, jobId: string) {
  await requireFinance();

  const po = await db.query.purchaseOrders.findFirst({
    where: and(eq(purchaseOrders.id, poId), eq(purchaseOrders.jobId, jobId)),
    columns: { id: true, status: true },
  });
  if (!po) throw new Error('Purchase Order not found');
  if (po.status === 'cancelled') throw new Error('This Purchase Order is already cancelled');

  await db
    .update(purchaseOrders)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(eq(purchaseOrders.id, poId));

  revalidatePath(path(jobId));
}

/* ------------------------------------------------------------------ */
/* Templates — create a PO from a saved set; save a PO's lines as one    */
/* ------------------------------------------------------------------ */

/**
 * Create a new pending PO for a chosen Vendor, seeded from a PO Template's lines
 * (ADR 0004). The template is a reusable line set; the Vendor is chosen here
 * since a PO is vendor-bound. Template lines have no source Estimate line.
 */
export async function createPoFromTemplate(jobId: string, formData: FormData) {
  await requireFinance();

  const templateId = field(formData, 'templateId');
  const vendorId = field(formData, 'vendorId');
  if (!templateId) throw new Error('Choose a PO Template');
  if (!vendorId) throw new Error('Choose a Vendor for the Purchase Order');

  await db.transaction(async (tx) => {
    const vendor = await tx.query.vendors.findFirst({
      where: eq(vendors.id, vendorId),
      columns: { id: true },
    });
    if (!vendor) throw new Error('That Vendor does not exist');

    const template = await tx.query.poTemplates.findFirst({
      where: eq(poTemplates.id, templateId),
      with: { lines: true },
    });
    if (!template) throw new Error('That PO Template does not exist');

    const [po] = await tx
      .insert(purchaseOrders)
      .values({ jobId, vendorId })
      .returning();

    if (template.lines.length > 0) {
      await tx.insert(purchaseOrderLines).values(
        template.lines.map((line) => ({
          purchaseOrderId: po.id,
          description: line.description,
          modelNumber: line.modelNumber,
          quantity: line.quantity,
          wholesaleUnitCost: line.wholesaleUnitCost,
        })),
      );
    }
  });

  revalidatePath(path(jobId));
}

/**
 * Save a PO's current lines as a new reusable PO Template (ADR 0004). The PO's
 * Vendor is stamped onto each template line so the saved set keeps its sourcing.
 */
export async function savePoAsTemplate(poId: string, jobId: string, formData: FormData) {
  await requireFinance();

  const name = field(formData, 'name');
  if (!name) throw new Error('Give the template a name');

  await db.transaction(async (tx) => {
    const po = await tx.query.purchaseOrders.findFirst({
      where: and(eq(purchaseOrders.id, poId), eq(purchaseOrders.jobId, jobId)),
      with: { lines: true },
    });
    if (!po) throw new Error('Purchase Order not found');
    if (po.lines.length === 0) throw new Error('This Purchase Order has no lines to save');

    const [template] = await tx.insert(poTemplates).values({ name }).returning();

    await tx.insert(poTemplateLines).values(
      po.lines.map((line) => ({
        templateId: template.id,
        vendorId: po.vendorId,
        description: line.description,
        modelNumber: line.modelNumber,
        quantity: line.quantity,
        wholesaleUnitCost: line.wholesaleUnitCost,
      })),
    );
  });

  revalidatePath(path(jobId));
}

/* ------------------------------------------------------------------ */
/* CSV import — append parsed lines to a pending PO (ADR 0004)          */
/* ------------------------------------------------------------------ */

export async function importPoLinesCsv(poId: string, jobId: string, formData: FormData) {
  await requireFinance();
  await requirePendingPo(poId, jobId);

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    throw new Error('Choose a CSV file to import');
  }

  const text = await file.text();
  const parsed = parsePoLinesCsv(text);

  await db.insert(purchaseOrderLines).values(
    parsed.map((line) => ({
      purchaseOrderId: poId,
      description: line.description,
      modelNumber: line.modelNumber,
      quantity: line.quantity,
      wholesaleUnitCost: line.wholesaleUnitCost,
    })),
  );

  await touch(poId);
  revalidatePath(path(jobId));
}

/* ------------------------------------------------------------------ */
/* Forward — email the branded PO PDF to a Vendor or colleague          */
/* ------------------------------------------------------------------ */

/**
 * Email the branded PO PDF (wholesale costs only) to a recipient — the Vendor or
 * a colleague (ADR 0004/0011). The recipient defaults to the Vendor's email when
 * present and may be overridden. Audited in `email_messages`. Only an approved
 * PO is forwarded — a pending PO isn't finalized yet.
 */
export async function forwardPurchaseOrder(poId: string, jobId: string, formData: FormData) {
  await requireFinance();

  const po = await getPurchaseOrderById(poId);
  if (!po || po.job.id !== jobId) throw new Error('Purchase Order not found');
  if (po.status !== 'approved') {
    throw new Error('Approve the Purchase Order before forwarding it');
  }

  const to = field(formData, 'to') ?? po.vendor.email?.trim() ?? null;
  if (!to) throw new Error('Enter a recipient email address');

  const pdf = await renderPurchaseOrderPdf(po);
  const subject = `Purchase Order — ${po.vendor.name}`;

  await getMailer().send({
    to,
    subject,
    text:
      `Please find attached Purchase Order for ${po.vendor.name}.\n\n` +
      `Job: ${po.job.client?.name ?? po.job.id}\n\nThank you,\nRobust`,
    attachments: [{ filename: 'purchase-order.pdf', content: pdf, contentType: 'application/pdf' }],
  });

  await db.insert(emailMessages).values({ toAddress: to, subject, jobId });

  revalidatePath(path(jobId));
}
