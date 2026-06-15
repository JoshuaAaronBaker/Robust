import { db } from '@/lib/db';
import { jobs } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/**
 * The Job hub Overview tab (issue #20) — a summary of the Job's key facts. The
 * workflow phase progress bar + next-action lands here in #21; for now this is
 * the intake contact, assignment, and classification at a glance.
 */
export default async function JobOverviewPage({ params }: { params: { id: string } }) {
  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, params.id),
    with: { client: true, category: true, projectType: true, productionType: true, vp: true, pm: true, approver: true },
  });
  if (!job) notFound();

  const person = (u: { name: string | null; email: string } | null) => u?.name ?? u?.email ?? '—';

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-8">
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
