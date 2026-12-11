import { preparationStep, PREPARATION_LABELS } from '@/lib/jobs/preparation';

import Link from 'next/link';
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { getJobCardsForViewer } from '@/lib/dashboard/queries';
import { PHASES } from '@/lib/workflow/stages';
import { jobStatusLabel, jobStatusVariant } from '@/lib/jobs/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { JobRow } from '@/components/job-row';
import { JobsFilters } from '@/components/jobs-filters';
import { nonBillableReasonLabel } from '@/lib/jobs/non-billable';

/**
 * The Jobs list (issue #23) — a filterable index whose rows open the Job hub.
 * Search by client + live filters for phase / PM / category / status, driven by
 * URL search params (server-rendered, shareable URLs). The per-row action links
 * are gone; the whole row navigates to the hub. Responsive: the table scrolls
 * and secondary columns hide on small screens.
 */
const PHASE_NAME = new Map<string, string>([...PHASES.map((p): [string, string] => [p.key, p.name]), ['service', 'Service']]);

export default async function JobsPage({
  searchParams: searchParamsPromise,
}: {
  searchParams: Promise<{ q?: string; phase?: string; pm?: string; category?: string; status?: string; workflow?: string }>;
}) {
  const searchParams = await searchParamsPromise;
  const session = await auth();
  if (!session?.user?.isActive) redirect('/login');

  const { role } = session.user;
  const canCreate = role === 'admin' || role === 'project_manager' || role === 'employee';
  const cards = await getJobCardsForViewer({ id: session.user.id, role });

  // Filter options derived from the viewer's Jobs (so they always have results).
  const categories = uniqueBy(
    cards.filter((c) => c.category).map((c) => ({ value: c.categoryId, label: c.category!.name })),
    (x) => x.value,
  );
  const pms = uniqueBy(
    cards.filter((c) => c.pm).map((c) => ({ value: c.pmId as string, label: c.pm!.name ?? c.pm!.email })),
    (x) => x.value,
  );
  const statuses = uniqueBy(cards.map((c) => c.serviceStatus ?? c.status), (x) => x).map((s) => ({
    value: s,
    label: jobStatusLabel(s),
  }));
  const phaseOptions = PHASES.map((p) => ({ value: p.key, label: p.name }));

  const q = searchParams.q?.trim().toLowerCase() ?? '';
  const filtered = cards.filter((c) => {
    if (q && !`${c.client?.name ?? ''} ${c.notes ?? ''} ${c.id}`.toLowerCase().includes(q)) return false;
    if (searchParams.workflow === 'cip' ? !c.isCip : searchParams.workflow && c.workflow !== searchParams.workflow) return false;
    if (searchParams.phase && c.phaseKey !== searchParams.phase) return false;
    if (searchParams.pm && c.pmId !== searchParams.pm) return false;
    if (searchParams.category && c.categoryId !== searchParams.category) return false;
    if (searchParams.status && (c.serviceStatus ?? c.status) !== searchParams.status) return false;
    return true;
  });

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Jobs</h1>
        <div className="flex flex-wrap gap-2"><Button asChild><Link href="/jobs/new/service">New non-billable service ticket</Link></Button>{canCreate && role !== 'employee' && (
          <Button asChild>
            <Link href="/jobs/new">New project</Link>
          </Button>
        )}</div>
      </div>

      <JobsFilters phases={phaseOptions} statuses={statuses} categories={categories} pms={pms} />

      <p className="mb-2 text-xs text-muted-foreground">
        {filtered.length} of {cards.length} Job{cards.length === 1 ? '' : 's'}
      </p>

      {filtered.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No Jobs match these filters.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2 font-medium">Client</th>
                <th className="px-4 py-2 font-medium">Client Category</th>
                <th className="hidden px-4 py-2 font-medium sm:table-cell">Project Category</th>
                <th className="hidden px-4 py-2 font-medium md:table-cell">PM / Responsible</th>
                <th className="px-4 py-2 font-medium">Phase</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((job) => {
                const types = [job.projectType?.name, job.productionType?.name].filter(Boolean).join(' · ');
                return (
                  <JobRow key={job.id} href={`/jobs/${job.id}`}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-brand">{job.client?.name ?? '—'}</div>
                      {job.workflow === 'service' && <div className="text-xs text-muted-foreground">{job.isCip ? 'CIP · ' : ''}{job.notes?.slice(0, 80)}</div>}
                      {job.contactName && <div className="text-xs text-muted-foreground">{job.contactName}</div>}
                    </td>
                    <td className="px-4 py-2.5">
                      {job.category ? (
                        <Badge variant={job.category.isBillable ? 'success' : 'neutral'}>
                          {job.category.name}
                        </Badge>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="hidden px-4 py-2.5 text-muted-foreground sm:table-cell">{job.workflow === 'service' ? nonBillableReasonLabel(job.nonBillableReason) : types || '—'}</td>
                    <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">
                      {job.workflow === 'service' ? job.responsibleEmployee?.name ?? job.responsibleEmployee?.email ?? '—' : job.pm?.name ?? job.pm?.email ?? '—'}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{preparationStep(job) ? PREPARATION_LABELS[preparationStep(job)!] : PHASE_NAME.get(job.phaseKey)}</td>
                    <td className="px-4 py-2.5">
                      <Badge variant={jobStatusVariant(job.serviceStatus ?? job.status)}>{jobStatusLabel(job.serviceStatus ?? job.status)}</Badge>
                    </td>
                  </JobRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

function uniqueBy<T>(items: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}
