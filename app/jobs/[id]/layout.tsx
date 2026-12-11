import { JobTabs } from '@/components/job-tabs';
import { jobIsBillable } from '@/lib/jobs/preparation';

import Link from 'next/link';
import { requireJobAccess } from '@/lib/access/jobs';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { jobs, proposals } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { JobProgress } from '@/components/job-progress';
import { jobStatusLabel, jobStatusVariant } from '@/lib/jobs/status';
import { serviceAccess } from '@/lib/services/access';
import { ServiceProgress } from '@/components/service-progress';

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
  params: paramsPromise,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const params = await paramsPromise;
  const session = await auth();
  if (!session?.user?.isActive) redirect('/login');
  const { role, isApprover, isFinance } = session.user;

  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, params.id),
    with: { client: true, projectType: true, productionType: true, pm: true, approver: true, category: true },
  });
  if (!job) notFound();
  if (job.workflow === 'service') {
    if (!(await serviceAccess(job, session.user)).view) notFound();
    return <div><header className="border-b bg-card px-4 pt-5 sm:px-8"><div className="mx-auto max-w-6xl">
      <Link href="/jobs?workflow=service" className="text-sm underline">← Service tickets</Link>
      <div className="mt-3 flex flex-wrap items-center gap-3"><h1 className="text-xl font-bold">{job.client?.name} · {job.isCip ? 'CIP' : 'Service'} {job.id.slice(0, 8)}</h1><Badge variant="neutral">Non-billable</Badge><Badge variant={jobStatusVariant(job.serviceStatus!)}>{jobStatusLabel(job.serviceStatus!)}</Badge></div>
      <ServiceProgress status={job.serviceStatus!} reason={job.blockerNote} />
    </div></header>{children}</div>;
  }
  await requireJobAccess(params.id);

  const canCreate = role === 'admin' || (role === 'project_manager' && job.pmId === session.user.id);
  const canCollect = role === 'admin' || role === 'general_manager' || isFinance;
  const billable = jobIsBillable(job);
  const base = `/jobs/${job.id}`;

  const proposal = await db.query.proposals.findFirst({ where: eq(proposals.jobId, job.id), columns: { status: true } });
  const links = [base, canCreate ? base + '/estimate' : null, canCreate || isApprover ? base + '/review' : null,
    ['awaiting_client_po','awaiting_deposit'].includes(job.status) && (canCollect || canCreate) ? base + '/client-po' : canCreate ? base + (proposal?.status === 'draft' ? '/review' : '/client') : null,
    base + '#work',
    base + '#work', billable && ['admin','general_manager'].includes(role) ? base + '/billing' : null];
  if (job.preparationStatus) { links[1] = base + '/estimate'; links.splice(1, 0, base + '/assessment'); }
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
            {types || 'Project Category not yet set'}
            {job.pm && <span> · PM {job.pm.name ?? job.pm.email}</span>}
          </p>
          <div className="mt-4 border-b border-transparent">
            <JobProgress job={{ status: job.status, pmId: job.pmId, preparationStatus: job.preparationStatus, blockerNote: job.blockerNote, clientPoRequired: job.clientPoRequired, clientPoNumber: job.clientPoNumber ? 'Recorded' : null, clientPoDocumentUrl: job.clientPoDocumentUrl ? 'Recorded' : null, approvalReviewer: job.approver?.name ?? job.approver?.email }} proposalStatus={proposal?.status} billable={billable} links={links} />
            <JobTabs tabs={[
              { label: 'Overview', href: base, exact: true },
              ...(job.preparationStatus ? [{ label: 'Assessment', href: base + '/assessment' }] : []),
              ...(['admin', 'general_manager'].includes(role) && billable ? [{ label: 'Billing', href: base + '/billing' }] : []),
              ...(isFinance ? [{ label: 'Purchase orders', href: base + '/purchase-orders' }] : []),
              ...(canCreate || isApprover || isFinance || role === 'general_manager' ? [{ label: 'History & stages', href: base + '/stages' }] : []),
            ]} />
          </div>
        </div>
      </div>

      {children}
    </div>
  );
}
