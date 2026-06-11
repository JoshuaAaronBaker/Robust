import { db } from '@/lib/db';
import { jobs, proposals, stageOptions, stageRecords } from '@/lib/db/schema';
import { asc, desc, eq } from 'drizzle-orm';
import { RECORD_CLIENT_RESPONSE_STAGE } from '@/lib/workflow/client-response';

/**
 * Reads for the Client Action phase (workflow stages 14–16, ADR 0002/0011): the
 * Job + Client context, the Proposal (whose `signedAt`/`signedDocumentUrl`/status
 * carry the outcome), the latest date-stamp per stage, and the active stage-16
 * response options. The Proposal being `signed` is the gate that releases the Job
 * into its work phase, so `isProposalSigned` is the check later stages key off.
 */

const NOTIFY_CLIENT_STAGE = 'notify_client';
const RECEIVE_FROM_CLIENT_STAGE = 'receive_from_client';

export type ClientAction = NonNullable<Awaited<ReturnType<typeof getClientActionForJob>>>;

export async function getClientActionForJob(jobId: string) {
  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, jobId),
    with: { client: true, category: true, projectType: true, productionType: true, proposal: true },
  });
  if (!job) return undefined;

  // Stage records for the Job, newest first, with their selected option ids.
  const records = await db.query.stageRecords.findMany({
    where: eq(stageRecords.jobId, jobId),
    with: { selections: true },
    orderBy: [desc(stageRecords.completedAt), desc(stageRecords.createdAt)],
  });
  const latest = (stageKey: string) => records.find((r) => r.stageKey === stageKey);

  // Stage-16 options (all of them, so a deactivated option's label still
  // resolves on a historical record) — active ones drive the picker.
  const responseOptions = await db
    .select()
    .from(stageOptions)
    .where(eq(stageOptions.stageKey, RECORD_CLIENT_RESPONSE_STAGE))
    .orderBy(asc(stageOptions.position));
  const labelById = new Map(responseOptions.map((o) => [o.id, o.label]));

  const responseRecord = latest(RECORD_CLIENT_RESPONSE_STAGE);
  const recordedResponse =
    responseRecord?.selections.map((s) => labelById.get(s.optionId) ?? '—').join(', ') ?? null;

  return {
    job,
    proposal: job.proposal ?? null,
    notifiedAt: latest(NOTIFY_CLIENT_STAGE)?.completedAt ?? null,
    receivedAt: latest(RECEIVE_FROM_CLIENT_STAGE)?.completedAt ?? null,
    responseRecordedAt: responseRecord?.completedAt ?? null,
    recordedResponse,
    responseOptions: responseOptions.filter((o) => o.isActive),
  };
}

/** Whether the Job's Proposal has been signed — the work-phase release gate. */
export async function isProposalSigned(jobId: string): Promise<boolean> {
  const proposal = await db.query.proposals.findFirst({
    where: eq(proposals.jobId, jobId),
    columns: { signedAt: true },
  });
  return !!proposal?.signedAt;
}
