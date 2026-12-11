
import Link from 'next/link';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { clientCategories, clients } from '@/lib/db/schema';
import { and, asc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { JobIntakeForm } from '@/components/job-intake-form';

export default async function NewJobPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user?.isActive || !['admin', 'project_manager', 'employee'].includes(role ?? '')) redirect('/jobs');
  const employee = role === 'employee';
  if (employee) redirect('/jobs/new/service');
  if ((await searchParams).type !== 'project') return <main className="mx-auto max-w-4xl p-4 sm:p-8"><Link href="/jobs" className="text-sm text-muted-foreground">← Jobs</Link><h1 className="mt-6 text-3xl font-semibold tracking-tight">What kind of work?</h1><p className="mb-8 mt-2 text-muted-foreground">Choose a starting point. We’ll guide you through the details.</p><div className="grid gap-4 sm:grid-cols-2"><Link href="/jobs/new?type=project" className="workspace-card p-6 transition-colors hover:border-primary"><span className="text-xs font-semibold uppercase tracking-wide text-primary">Billable</span><h2 className="mt-3 text-xl font-semibold">New project →</h2><p className="mt-2 text-sm leading-relaxed text-muted-foreground">Work that needs a worksheet, client proposal, approvals, and invoicing.</p></Link><Link href="/jobs/new/service" className="workspace-card p-6 transition-colors hover:border-primary"><span className="text-xs font-semibold uppercase tracking-wide text-primary">Non-billable</span><h2 className="mt-3 text-xl font-semibold">Service or CIP →</h2><p className="mt-2 text-sm leading-relaxed text-muted-foreground">Maintenance, warranty, or contractual work. Track actual hours and materials.</p></Link></div></main>;


  const [clientList, categories] = await Promise.all([
    db.select({ id: clients.id, name: clients.name, defaultCategoryId: clients.defaultCategoryId }).from(clients).orderBy(asc(clients.name)),
    db.select().from(clientCategories).where(and(eq(clientCategories.isActive, true), eq(clientCategories.isBillable, true))).orderBy(asc(clientCategories.name)),
  ]);

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8">
      <Link href="/jobs" className="text-sm text-muted-foreground hover:text-foreground">← Jobs</Link>
      <h1 className="mb-2 mt-4 text-2xl font-bold">New billable job</h1>
      <p className="mb-6 text-sm text-muted-foreground">Capture a billable request for Admin intake and assignment.</p>
      <JobIntakeForm clients={clientList} categories={categories} />
    </main>
  );
}
