import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { jobs } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { JobTabs, type JobTab } from '@/components/job-tabs';
import { jobStatusLabel, jobStatusVariant } from '@/lib/jobs/status';

/**
 * The Job hub (issue #20). A nested layout that gives every Job a single home:
 * a header (Client, status, PM, types) plus a role/capability/Job-aware tab
 * strip across its sections. The existing section pages render as the tab
 * targets below. Tabs are filtered to what the viewer can use — Purchase Orders
 * needs the Finance capability (ADR 0006), Deposit only shows for billable Jobs
 * (ADR 0005). Section pages keep their own server-side guards.
 */
export default async function JobLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { id: string };
}) {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const { role, isApprover, isFinance } = session.user;

  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, params.id),
    with: { client: true, projectType: true, productionType: true, pm: true, category: true },
  });
  if (!job) notFound();

  const canCreate = role === 'admin' || role === 'project_manager';
  const canCollect = role === 'admin' || role === 'general_manager';
  const billable = job.category?.isBillable ?? false;
  const base = `/jobs/${job.id}`;

  // Tab visibility mirrors each section page's own access guard.
  const tabs: JobTab[] = [{ label: 'Overview', href: base, exact: true }];
  if (canCreate) tabs.push({ label: 'Estimate', href: `${base}/estimate` });
  if (canCreate) tabs.push({ label: 'Proposal', href: `${base}/proposal` });
  if (canCreate || isApprover) tabs.push({ label: 'Review', href: `${base}/review` });
  if (canCreate) tabs.push({ label: 'Client', href: `${base}/client` });
  if (billable && (canCollect || canCreate)) tabs.push({ label: 'Deposit', href: `${base}/deposit` });
  if (isFinance) tabs.push({ label: 'Purchase Orders', href: `${base}/purchase-orders` });
  tabs.push({ label: 'Stages', href: `${base}/stages` });

  const types = [job.projectType?.name, job.productionType?.name].filter(Boolean).join(' · ');

  return (
    <div>
      <div className="border-b border-border bg-card px-4 pt-5 sm:px-8">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-xl font-bold">{job.client?.name ?? 'Job'}</h1>
            <Badge variant={jobStatusVariant(job.status)}>{jobStatusLabel(job.status)}</Badge>
            {job.category && (
              <Badge variant={billable ? 'success' : 'neutral'}>
                {billable ? 'Billable' : 'Non-billable'}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {types || 'No type set'}
            {job.pm && <span> · PM {job.pm.name ?? job.pm.email}</span>}
          </p>
          <div className="mt-4 border-b border-transparent">
            <JobTabs tabs={tabs} />
          </div>
        </div>
      </div>

      {children}
    </div>
  );
}
