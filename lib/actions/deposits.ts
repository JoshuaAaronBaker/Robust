'use server';

import { db } from '@/lib/db';
import {
  clientCategories,
  invoices,
  jobs,
  payments,
  stageOptions,
  stageRecords,
  stageRecordSelections,
} from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';

/**
 * The Deposit gate (workflow Phase 2 → 3, ADR 0001/0005/0012). It sits between
 * the Client signing the Proposal and work beginning on a **billable** Job:
 *
 *   1. The GM sets a per-Job deposit amount (no fixed policy — typically sized to
 *      cover materials) once the Proposal is signed.
 *   2. The GM generates a branded Deposit Invoice (the PDF download route) derived
 *      from the Proposal's grand total — never re-keyed (ADR 0012).
 *   3. The GM records the Deposit as received: an `invoices` (kind=deposit) +
 *      `payments` (kind=deposit, received) pair is written, and the Job advances
 *      `awaiting_deposit` → `in_progress`, lifting the PM-authorization gate.
 *
 * Non-billable Jobs never reach this gate — they skip straight to `in_progress`
 * on Proposal sign (ADR 0005, handled in the Client Action slice). The PM cannot
 * be authorized on a billable Job until the Deposit is recorded — that check
 * lives in `authorizePm` here.
 */

const AUTHORIZE_PM_STAGE = 'authorizing_project_manager'; // workflow stage 17

/** GM/Admin guard — setting the deposit and recording its payment is GM work. */
async function requireGm() {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || (role !== 'admin' && role !== 'general_manager')) {
    throw new Error('Forbidden');
  }
  return session.user;
}

/** PM/Admin guard — authorizing the PM (stage 17) is the PM's act. */
async function requirePm() {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || (role !== 'admin' && role !== 'project_manager')) {
    throw new Error('Forbidden');
  }
  return session.user;
}

function depositPath(jobId: string) {
  return `/jobs/${jobId}/deposit`;
}

/** Parse a required, positive money field into a numeric(12,2) string. */
function requiredMoney(formData: FormData, key: string): string {
  const raw = (formData.get(key) as string | null)?.trim();
  if (!raw) throw new Error('Enter the deposit amount');
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error('The deposit amount must be a positive number');
  return n.toFixed(2);
}

/** A billable Job's Client Category drives the gate (ADR 0005). */
async function isBillable(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  categoryId: string,
): Promise<boolean> {
  const category = await tx.query.clientCategories.findFirst({
    where: eq(clientCategories.id, categoryId),
    columns: { isBillable: true },
  });
  return category?.isBillable ?? false;
}

/* ------------------------------------------------------------------ */
/* Set the deposit amount — GM, after the Proposal is signed           */
/* ------------------------------------------------------------------ */

/**
 * Set the per-Job deposit amount. Only valid for a billable Job that has reached
 * the deposit gate (`awaiting_deposit`) — i.e. the Proposal is signed. The amount
 * is the GM's call; there is no policy derived from the Proposal here (ADR 0005).
 */
export async function setDepositAmount(jobId: string, formData: FormData) {
  await requireGm();

  const amount = requiredMoney(formData, 'depositAmount');

  await db.transaction(async (tx) => {
    const job = await tx.query.jobs.findFirst({
      where: eq(jobs.id, jobId),
      columns: { id: true, status: true, categoryId: true },
    });
    if (!job) throw new Error('Job not found');
    if (!(await isBillable(tx, job.categoryId))) {
      throw new Error('Non-billable Jobs have no deposit');
    }
    if (job.status !== 'awaiting_deposit') {
      throw new Error('The deposit can only be set once the Proposal is signed');
    }

    await tx
      .update(jobs)
      .set({ depositAmount: amount, updatedAt: new Date() })
      .where(eq(jobs.id, jobId));
  });

  revalidatePath(depositPath(jobId));
}

/* ------------------------------------------------------------------ */
/* Record the deposit payment — GM; lifts the gate to in_progress      */
/* ------------------------------------------------------------------ */

/**
 * Record the Deposit as received. Writes the Deposit Invoice (`invoices`,
 * kind=deposit) and its linked Payment (`payments`, kind=deposit, status=received)
 * for the per-Job deposit amount, then advances the Job `awaiting_deposit` →
 * `in_progress` — lifting the PM-authorization gate (ADR 0005/0012). Idempotent
 * by guard: a Job that already cleared the gate is rejected.
 */
export async function recordDepositPayment(jobId: string) {
  const user = await requireGm();

  await db.transaction(async (tx) => {
    const job = await tx.query.jobs.findFirst({
      where: eq(jobs.id, jobId),
      columns: { id: true, status: true, categoryId: true, depositAmount: true },
    });
    if (!job) throw new Error('Job not found');
    if (!(await isBillable(tx, job.categoryId))) {
      throw new Error('Non-billable Jobs have no deposit');
    }
    if (job.status !== 'awaiting_deposit') {
      throw new Error('This Job is not awaiting a deposit');
    }
    if (!job.depositAmount) {
      throw new Error('Set the deposit amount before recording payment');
    }

    const now = new Date();

    // The Deposit Invoice record (ADR 0012) — derived amount, marked paid since
    // we are recording its receipt in the same step. The downloadable PDF is
    // generated on demand from the Proposal; this is the billing record it backs.
    const [invoice] = await tx
      .insert(invoices)
      .values({
        jobId,
        kind: 'deposit',
        amount: job.depositAmount,
        status: 'paid',
        issuedAt: now,
      })
      .returning();

    await tx.insert(payments).values({
      jobId,
      invoiceId: invoice.id,
      kind: 'deposit',
      amount: job.depositAmount,
      status: 'received',
      receivedAt: now,
      recordedById: user.id,
    });

    // Lift the gate: work can begin and the PM can be authorized.
    await tx.update(jobs).set({ status: 'in_progress', updatedAt: now }).where(eq(jobs.id, jobId));
  });

  revalidatePath(depositPath(jobId));
  revalidatePath('/jobs');
}

/* ------------------------------------------------------------------ */
/* Authorize the PM (stage 17) — gated on the deposit for billable Jobs */
/* ------------------------------------------------------------------ */

/**
 * Authorize the Project Manager and start the Job (workflow stage 17). This is
 * the server-side enforcement of the deposit gate: on a **billable** Job the
 * Deposit must be recorded as received first (ADR 0005), or the authorization is
 * rejected. Non-billable Jobs are not gated. Stamps stage 17, with the optional
 * acknowledgement option / note from the stage-17 dropdown.
 */
export async function authorizePm(jobId: string, formData?: FormData) {
  const user = await requirePm();

  await db.transaction(async (tx) => {
    const job = await tx.query.jobs.findFirst({
      where: eq(jobs.id, jobId),
      columns: { id: true, status: true, categoryId: true },
    });
    if (!job) throw new Error('Job not found');

    if (await isBillable(tx, job.categoryId)) {
      const deposit = await tx.query.payments.findFirst({
        where: and(eq(payments.jobId, jobId), eq(payments.kind, 'deposit')),
        columns: { status: true },
      });
      if (deposit?.status !== 'received') {
        throw new Error('The deposit must be recorded before the PM can be authorized');
      }
    }

    const note = (formData?.get('note') as string | null)?.trim() || null;
    const [record] = await tx
      .insert(stageRecords)
      .values({
        stageKey: AUTHORIZE_PM_STAGE,
        jobId,
        completedAt: new Date(),
        completedById: user.id,
        note,
      })
      .returning();

    // Optional stage-17 dropdown selection (e.g. "Acknowledge approval").
    const optionId = (formData?.get('optionId') as string | null)?.trim();
    if (optionId) {
      const option = await tx.query.stageOptions.findFirst({
        where: and(eq(stageOptions.id, optionId), eq(stageOptions.stageKey, AUTHORIZE_PM_STAGE)),
        columns: { id: true },
      });
      if (!option) throw new Error('That is not a valid authorization option');
      await tx.insert(stageRecordSelections).values({ stageRecordId: record.id, optionId });
    }
  });

  revalidatePath(depositPath(jobId));
  revalidatePath('/jobs');
}
