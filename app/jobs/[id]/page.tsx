import { db } from '@/lib/db';
import { jobs } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { getJobPhaseProgress, type PhaseProgress } from '@/lib/workflow/stage-tracking';
import { cn } from '@/lib/utils';

/**
 * The Job hub Overview tab (issue #20/#21) — a workflow phase progress bar with
 * the current stage + next-action CTA, then the Job's key facts (intake contact,
 * assignment, classification).
 */
export default async function JobOverviewPage({ params }: { params: { id: string } }) {
  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, params.id),
    with: { client: true, category: true, projectType: true, productionType: true, vp: true, pm: true, approver: true },
  });
  if (!job) notFound();

  const progress = await getJobPhaseProgress(job.id, job.status);
  const person = (u: { name: string | null; email: string } | null) => u?.name ?? u?.email ?? '—';

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-8">
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-base">Workflow</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-1 sm:flex-row sm:gap-2">
            {progress.phases.map((p) => (
              <PhaseSegment key={p.phase.key} p={p} />
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2 text-sm">
            {progress.collectionsDone ? (
              <span className="font-medium text-emerald-700">All workflow stages complete.</span>
            ) : (
              <>
                <span className="text-muted-foreground">Current stage:</span>
                <span className="font-medium">{progress.currentStage?.name ?? 'Not started'}</span>
                {progress.nextPendingStage && (
                  <span className="text-muted-foreground">· Next: {progress.nextPendingStage.name}</span>
                )}
                <Button asChild size="sm" variant="outline" className="ml-auto">
                  <a href={`/jobs/${job.id}/stages`}>Go to Stages</a>
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Client &amp; contact</CardTitle>
          </CardHeader>
          <CardContent>
            <Facts
              rows={[
                ['Client', job.client?.name ?? '—'],
                ['Contact', job.contactName ?? '—'],
                ['Department', job.contactDepartment ?? '—'],
                ['Email', job.contactEmail ?? '—'],
                ['Phone', job.contactPhone ?? '—'],
              ]}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Assignment &amp; classification</CardTitle>
          </CardHeader>
          <CardContent>
            <Facts
              rows={[
                ['Category', job.category?.name ?? '—'],
                ['Project Type', job.projectType?.name ?? '—'],
                ['Production Type', job.productionType?.name ?? '—'],
                ['VP', person(job.vp)],
                ['Project Manager', person(job.pm)],
                ['Approver', person(job.approver)],
                ['Created', job.createdAt.toLocaleDateString()],
              ]}
            />
          </CardContent>
        </Card>

        {job.notes && (
          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Notes</CardTitle>
            </CardHeader>
            <CardContent className="whitespace-pre-wrap text-sm text-muted-foreground">
              {job.notes}
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}

function PhaseSegment({ p }: { p: PhaseProgress }) {
  const style =
    p.state === 'done'
      ? 'bg-emerald-600 text-white'
      : p.state === 'current'
        ? 'bg-brand text-brand-foreground'
        : 'bg-muted text-muted-foreground';
  return (
    <div className={cn('flex-1 rounded-md px-3 py-2', style)}>
      <div className="text-xs font-semibold">{p.phase.name}</div>
      <div className="text-[11px] opacity-90">
        {p.phase.stageBacked
          ? `${p.completed}/${p.total} stages`
          : p.state === 'done'
            ? 'Complete'
            : p.state === 'current'
              ? 'In progress'
              : '—'}
      </div>
    </div>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right font-medium sm:text-left">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
