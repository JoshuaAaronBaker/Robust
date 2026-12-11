import { ActionPanel } from '@/components/action-panel';
import { requireJobAccess } from '@/lib/access/jobs';

import Link from 'next/link';
import { redirectServiceTicket } from '@/lib/jobs/project-guard';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { jobAssignments } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import { getStageTrackerForJob, type StageStatus } from '@/lib/workflow/stage-tracking';
import { PHASES } from '@/lib/workflow/stages';
import { completeStage, markStageNotApplicable } from '@/lib/actions/stages';

/**
 * The per-Job stage tracker (workflow, ADR 0002). It lists the fixed 26 stages
 * in order with each one's status — completed (date + acting User + chosen
 * option values + note), skipped (N/A), or pending. The assigned PM (and Admin)
 * can record a pending stage complete or mark it N/A with options and a note;
 * everyone else who can see the Job views it read-only. Past records are
 * immutable, so completed/N-A stages render as history.
 */
export default async function StagesPage({ params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  await redirectServiceTicket(params.id);
  await requireJobAccess(params.id, 'pricing');
  const session = await auth();
  if (!session?.user?.isActive) redirect('/login');
  const { id: userId, role } = session.user;

  const tracker = await getStageTrackerForJob(params.id);
  if (!tracker) notFound();

  const { job } = tracker;

  // Visibility (ADR 0006): management sees all; a PM sees their assigned Jobs;
  // an Employee sees only Jobs they are a Team member on. Others get a 404.
  const isManager = role === 'admin' || role === 'general_manager';
  const isOwningPm = role === 'project_manager' && job.pmId === userId;
  let canView = isManager || isOwningPm || job.vpId === userId || job.createdById === userId;
  if (!canView) {
    const membership = await db
      .select({ jobId: jobAssignments.jobId })
      .from(jobAssignments)
      .where(and(eq(jobAssignments.jobId, job.id), eq(jobAssignments.userId, userId)))
      .limit(1);
    canView = membership.length > 0;
  }
  if (!canView) notFound();

  // Authority to act comes from assignment: Admin any Job, the assigned PM theirs.
  const canAct = role === 'admin' || isOwningPm;

  const completedCount = tracker.statuses.filter((s) => s.state !== 'pending').length;
  // The phase containing the next pending stage opens by default (else current).

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8">
      <p className="mb-6 text-sm text-muted-foreground">
        {completedCount} of {tracker.statuses.length} stages recorded
      </p>

      {!canAct && (
        <p className="mb-6 rounded border border-dashed p-3 text-sm text-muted-foreground">
          You can view this Job&apos;s workflow but only its assigned PM (or an Admin) can record stages.
        </p>
      )}

      <div className="space-y-4">
        {PHASES.filter((phase) => phase.stageBacked).map((phase) => {
          const items = tracker.statuses.filter((s) => s.stage.phase === phase.key);
          const recorded = items.filter((s) => s.state !== 'pending').length;
          // Open the phase that holds the next pending stage (or current work).
          return (
            <ActionPanel key={phase.key} title={<>
                <span>{phase.name}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {recorded}/{items.length} recorded
                </span>
              </>}>

              <ol className="space-y-3 px-4 pb-4">
                {items.map((status) => (
                  <StageRow
                    key={status.stage.stageKey}
                    jobId={job.id}
                    status={status}
                    options={tracker.optionsByStage.get(status.stage.stageKey) ?? []}
                    canAct={canAct}
                  />
                ))}
              </ol>
            </ActionPanel>
          );
        })}
      </div>
    </main>
  );
}

function StageRow({
  jobId,
  status,
  options,
  canAct,
}: {
  jobId: string;
  status: StageStatus;
  options: { id: string; label: string }[];
  canAct: boolean;
}) {
  const { stage } = status;
  const border =
    status.state === 'completed'
      ? 'border-emerald-600/40 bg-emerald-500/10'
      : status.state === 'na'
        ? 'border-border bg-muted'
        : 'border-border';

  return (
    <li className={`rounded border p-4 ${border}`}>
      <div className="flex items-start justify-between gap-4">
        <h2 className="font-semibold">
          <span className="text-muted-foreground">{stage.number}.</span> {stage.name}
        </h2>
        <StatusBadge status={status} />
      </div>

      {/* History for a recorded stage (immutable) */}
      {status.state !== 'pending' && (
        <div className="mt-2 text-sm text-muted-foreground">
          {status.state === 'completed' && status.completedAt && (
            <span>
              Completed {status.completedAt.toLocaleDateString()} by{' '}
              {status.completedBy?.name ?? status.completedBy?.email ?? 'Unknown'}
            </span>
          )}
          {status.state === 'na' && (
            <span>
              Marked N/A by {status.completedBy?.name ?? status.completedBy?.email ?? 'Unknown'}
            </span>
          )}
          {status.selections.length > 0 && (
            <span> · {status.selections.join(', ')}</span>
          )}
          {status.note && <p className="mt-1 italic text-muted-foreground">“{status.note}”</p>}
        </div>
      )}

      {/* Action forms for a pending stage (actors only) */}
      {status.state === 'pending' && stage.stageKey === 'select_pm' && (
        <p className="mt-3 text-sm text-muted-foreground">The responsible VP selects the PM on the <Link href={`/jobs/${jobId}#pm-selection`} className="text-primary underline">Job overview</Link>.</p>
      )}
      {status.state === 'pending' && canAct && ['management_review_approval', 'convert_estimate_to_proposal', 'combine_estimate_with_proposal'].includes(stage.stageKey) && (
        <Link href={`/jobs/${jobId}/review`} className="text-sm text-primary underline">Open the four-step review</Link>
      )}
      {status.state === 'pending' && canAct && stage.stageKey === 'authorizing_project_manager' && (
        <Link href={`/jobs/${jobId}/client-po`} className="text-sm text-primary underline">Check Client PO and authorize work</Link>
      )}
      {status.state === 'pending' && canAct && !['select_pm', 'authorizing_project_manager', 'management_review_approval', 'convert_estimate_to_proposal', 'combine_estimate_with_proposal'].includes(stage.stageKey) && (
        <div className="mt-3 grid gap-3">
          <form action={completeStage.bind(null, jobId, stage.stageKey)} className="grid gap-2">
            {options.length > 0 && (
              <fieldset className="flex flex-wrap gap-3 text-sm">
                {options.map((o) => (
                  <label key={o.id} className="flex items-center gap-1">
                    <input type="checkbox" name="optionId" value={o.id} />
                    {o.label}
                  </label>
                ))}
              </fieldset>
            )}
            <input
              name="note"
              placeholder="Note (optional)"
              className="w-full rounded border px-2 py-1 text-sm"
            />
            <button
              type="submit"
              className="justify-self-start rounded bg-primary px-4 py-1.5 text-sm text-white hover:bg-primary/90"
            >
              Mark complete
            </button>
          </form>
          <form action={markStageNotApplicable.bind(null, jobId, stage.stageKey)} className="flex items-center gap-2">
            <input
              name="note"
              placeholder="Reason (optional)"
              className="flex-1 rounded border px-2 py-1 text-sm"
            />
            <button type="submit" className="rounded border px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted">
              Mark N/A
            </button>
          </form>
        </div>
      )}

      {status.state === 'pending' && !canAct && (
        <p className="mt-2 text-sm italic text-muted-foreground">Pending</p>
      )}
    </li>
  );
}

function StatusBadge({ status }: { status: StageStatus }) {
  const map = {
    completed: 'bg-emerald-600 text-white',
    na: 'bg-slate-500 text-white',
    pending: 'bg-amber-400 text-amber-950',
  } as const;
  const label = { completed: 'Completed', na: 'N/A', pending: 'Pending' }[status.state];
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${map[status.state]}`}>{label}</span>;
}
