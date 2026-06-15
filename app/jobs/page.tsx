import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { getJobCardsForViewer } from '@/lib/dashboard/queries';
import { PHASES } from '@/lib/workflow/stages';
import { jobStatusLabel, jobStatusVariant } from '@/lib/jobs/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { JobRow } from '@/components/job-row';

/**
 * The Jobs list (issue #23) — a filterable index whose rows open the Job hub.
 * Search by client + filter by phase / PM / category / status, all via GET
 * search params (server-rendered, shareable URLs, no client JS for filtering).
 * The per-row action links are gone; the whole row navigates to the hub.
 * Responsive: the table scrolls and secondary columns hide on small screens.
 */
const PHASE_NAME = new Map(PHASES.map((p) => [p.key, p.name]));

const selectClass =
  'h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export default async function JobsPage({
  searchParams,
}: {
  searchParams: { q?: string; phase?: string; pm?: string; category?: string; status?: string };
}) {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const { role } = session.user;
  const canCreate = role === 'admin' || role === 'project_manager';
  const cards = await getJobCardsForViewer({ id: session.user.id, role });

  // Filter options derived from the viewer's Jobs (so they always have results).
  const categories = uniqueBy(
    cards.filter((c) => c.category).map((c) => ({ id: c.categoryId, name: c.category!.name })),
    (x) => x.id,
  );
  const pms = uniqueBy(
    cards.filter((c) => c.pm).map((c) => ({ id: c.pmId as string, name: c.pm!.name ?? c.pm!.email })),
    (x) => x.id,
  );
  const statuses = uniqueBy(cards.map((c) => c.status), (x) => x);

  const q = searchParams.q?.trim().toLowerCase() ?? '';
  const filtered = cards.filter((c) => {
    if (q && !(c.client?.name ?? '').toLowerCase().includes(q)) return false;
    if (searchParams.phase && c.phaseKey !== searchParams.phase) return false;
    if (searchParams.pm && c.pmId !== searchParams.pm) return false;
    if (searchParams.category && c.categoryId !== searchParams.category) return false;
    if (searchParams.status && c.status !== searchParams.status) return false;
    return true;
  });

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Jobs</h1>
        {canCreate && (
          <Button asChild>
            <a href="/jobs/new">New Job</a>
          </Button>
        )}
      </div>

      {/* Filter bar (GET → search params) */}
      <form className="mb-4 flex flex-wrap items-center gap-2">
        <Input name="q" placeholder="Search client…" defaultValue={searchParams.q ?? ''} className="w-44" />
        <select name="phase" defaultValue={searchParams.phase ?? ''} className={selectClass}>
          <option value="">All phases</option>
          {PHASES.map((p) => (
            <option key={p.key} value={p.key}>{p.name}</option>
          ))}
        </select>
        <select name="status" defaultValue={searchParams.status ?? ''} className={selectClass}>
          <option value="">All statuses</option>
          {statuses.map((s) => (
            <option key={s} value={s}>{jobStatusLabel(s)}</option>
          ))}
        </select>
        <select name="category" defaultValue={searchParams.category ?? ''} className={selectClass}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select name="pm" defaultValue={searchParams.pm ?? ''} className={selectClass}>
          <option value="">All PMs</option>
          {pms.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <Button type="submit" variant="outline" size="sm">Filter</Button>
        <Button asChild variant="ghost" size="sm">
          <a href="/jobs">Clear</a>
        </Button>
      </form>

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
                <th className="px-4 py-2 font-medium">Category</th>
                <th className="hidden px-4 py-2 font-medium sm:table-cell">Type</th>
                <th className="hidden px-4 py-2 font-medium md:table-cell">PM</th>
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
                    <td className="hidden px-4 py-2.5 text-muted-foreground sm:table-cell">{types || '—'}</td>
                    <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">
                      {job.pm?.name ?? job.pm?.email ?? '—'}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{PHASE_NAME.get(job.phaseKey)}</td>
                    <td className="px-4 py-2.5">
                      <Badge variant={jobStatusVariant(job.status)}>{jobStatusLabel(job.status)}</Badge>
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
