import { requireJobAccess } from '@/lib/access/jobs';
import { AssessmentChecklist } from '@/components/project-preparation';
import { redirect } from 'next/navigation';

export default async function AssessmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { job, user } = await requireJobAccess(id);
  if (job.workflow !== 'project' || !job.preparationStatus) redirect(`/jobs/${id}`);
  return <main className="mx-auto max-w-4xl p-4 sm:p-8"><AssessmentChecklist job={job} employee={job.responsibleEmployeeId === user.id} /></main>;
}
