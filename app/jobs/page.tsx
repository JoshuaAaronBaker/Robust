import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { listJobsForViewer } from '@/lib/jobs/queries';

const STATUS_LABELS: Record<string, string> = {
  intake: 'Intake',
  estimating: 'Estimating',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  awaiting_deposit: 'Awaiting deposit',
  in_progress: 'In progress',
  ready_to_invoice: 'Ready to invoice',
  invoiced: 'Invoiced',
  paid: 'Paid',
  closed: 'Closed',
  cancelled: 'Cancelled',
};

export default async function JobsPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const { role, isApprover, isFinance } = session.user;
  const canCreate = role === 'admin' || role === 'project_manager';
  const canCollect = role === 'admin' || role === 'general_manager';
  const jobs = await listJobsForViewer({ id: session.user.id, role });

  return (
    <main className="mx-auto max-w-5xl p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Jobs</h1>
        <div className="flex items-center gap-3">
          <a href="/board" className="text-sm text-blue-600 hover:underline">
            Board view →
          </a>
          {canCreate && (
            <a
              href="/jobs/new"
              className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
            >
              New Job
            </a>
          )}
        </div>
      </div>

      {jobs.length === 0 ? (
        <p className="rounded border border-dashed p-8 text-center text-sm text-gray-500">
          No Jobs to show.
        </p>
      ) : (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2 pr-4">Client</th>
              <th className="py-2 pr-4">Category</th>
              <th className="py-2 pr-4">Project Type</th>
              <th className="py-2 pr-4">Production Type</th>
              <th className="py-2 pr-4">PM</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id} className="border-b align-top">
                <td className="py-2 pr-4">
                  <div className="font-medium">
                    <a href={`/jobs/${job.id}`} className="text-brand hover:underline">
                      {job.client?.name ?? '—'}
                    </a>
                  </div>
                  {job.contactName && (
                    <div className="text-gray-500">{job.contactName}</div>
                  )}
                </td>
                <td className="py-2 pr-4">
                  {job.category?.name ?? '—'}
                  {job.category && (
                    <span
                      className={`ml-2 rounded px-1.5 py-0.5 text-xs font-medium ${
                        job.category.isBillable
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-500 text-white'
                      }`}
                    >
                      {job.category.isBillable ? 'Billable' : 'Non-billable'}
                    </span>
                  )}
                </td>
                <td className="py-2 pr-4">{job.projectType?.name ?? '—'}</td>
                <td className="py-2 pr-4">{job.productionType?.name ?? '—'}</td>
                <td className="py-2 pr-4">{job.pm?.name ?? job.pm?.email ?? '—'}</td>
                <td className="py-2 pr-4">{STATUS_LABELS[job.status] ?? job.status}</td>
                <td className="py-2">
                  <span className="flex gap-3">
                    {/* Stages is visible to every viewer who can see the Job */}
                    <a href={`/jobs/${job.id}/stages`} className="text-blue-600 hover:underline">
                      Stages
                    </a>
                    {(canCreate || canCollect || isApprover || isFinance) && (
                      <>
                      {canCreate && (
                        <>
                          <a href={`/jobs/${job.id}/estimate`} className="text-blue-600 hover:underline">
                            Estimate
                          </a>
                          <a href={`/jobs/${job.id}/proposal`} className="text-blue-600 hover:underline">
                            Proposal
                          </a>
                        </>
                      )}
                      <a href={`/jobs/${job.id}/review`} className="text-blue-600 hover:underline">
                        Review
                      </a>
                      {canCreate && (
                        <a href={`/jobs/${job.id}/client`} className="text-blue-600 hover:underline">
                          Client
                        </a>
                      )}
                      {(canCollect || canCreate) && (
                        <a href={`/jobs/${job.id}/deposit`} className="text-blue-600 hover:underline">
                          Deposit
                        </a>
                      )}
                      {isFinance && (
                        <a
                          href={`/jobs/${job.id}/purchase-orders`}
                          className="text-blue-600 hover:underline"
                        >
                          POs
                        </a>
                      )}
                      </>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
