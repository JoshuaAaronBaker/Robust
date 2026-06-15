import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { getDashboardForViewer, type Dashboard, type DashboardCard } from '@/lib/dashboard/queries';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { jobStatusLabel, jobStatusVariant } from '@/lib/jobs/status';

/**
 * The role-aware Dashboard (issue #22) — the landing page. Shows the viewer's
 * capability action queues, a pipeline snapshot, and the phase board (Jobs by
 * workflow phase). Replaces the interim welcome. Responsive: queues stack and
 * the board scrolls on small screens.
 */
export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const { id, role, isApprover, isFinance, name } = session.user;

  const dash = await getDashboardForViewer({ id, role, isApprover, isFinance });
  const firstName = name?.split(' ')[0];

  return (
    <main className="mx-auto max-w-[1400px] p-4 sm:p-8">
      <h1 className="text-2xl font-bold">Dashboard</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        {firstName ? `Welcome, ${firstName}. ` : ''}Robust Audio Visual Engineering
      </p>

      <Pipeline pipeline={dash.pipeline} />

      <Queues dash={dash} />

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Pipeline by phase
        </h2>
        <div className="flex gap-4 overflow-x-auto pb-4">
          {dash.board.map((col) => (
            <div key={col.phase.key} className="w-72 shrink-0">
              <div className="mb-2 flex items-baseline justify-between border-b pb-1">
                <h3 className="text-sm font-semibold">{col.phase.name}</h3>
                <span className="rounded-full bg-muted px-2 text-xs text-muted-foreground">
                  {col.cards.length}
                </span>
              </div>
              <div className="grid gap-2">
                {col.cards.length === 0 ? (
                  <p className="rounded border border-dashed p-3 text-center text-xs text-muted-foreground">
                    No Jobs
                  </p>
                ) : (
                  col.cards.map((card) => <JobCard key={card.id} card={card} />)
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

function Pipeline({ pipeline }: { pipeline: Dashboard['pipeline'] }) {
  const total = pipeline.reduce((n, p) => n + p.count, 0);
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {pipeline.map((p) => (
        <Card key={p.key}>
          <CardContent className="p-4">
            <div className="text-2xl font-bold">{p.count}</div>
            <div className="text-xs text-muted-foreground">{p.name}</div>
          </CardContent>
        </Card>
      ))}
      <p className="sr-only">{total} jobs total</p>
    </div>
  );
}

function Queues({ dash }: { dash: Dashboard }) {
  const { queues } = dash;
  const blocks: React.ReactNode[] = [];

  if (queues.pendingApproval) {
    blocks.push(
      <QueueCard key="approve" title="Estimates pending review" count={queues.pendingApproval.length}>
        {queues.pendingApproval.map((j) => (
          <JobRefRow key={j.id} id={j.id} label={j.clientName} statusKey={j.status} href={`/jobs/${j.id}/review`} />
        ))}
      </QueueCard>,
    );
  }
  if (queues.posToApprove) {
    blocks.push(
      <QueueCard key="pos" title="Purchase Orders to approve" count={queues.posToApprove.length}>
        {queues.posToApprove.map((po) => (
          <a
            key={po.id}
            href={`/jobs/${po.jobId}/purchase-orders`}
            className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-sm hover:bg-accent"
          >
            <span className="font-medium">{po.vendorName}</span>
            <span className="text-xs text-muted-foreground">{po.clientName ?? '—'}</span>
          </a>
        ))}
      </QueueCard>,
    );
  }
  if (queues.depositsToRecord) {
    blocks.push(
      <QueueCard key="deposits" title="Deposits to record" count={queues.depositsToRecord.length}>
        {queues.depositsToRecord.map((j) => (
          <JobRefRow key={j.id} id={j.id} label={j.clientName} statusKey={j.status} href={`/jobs/${j.id}/deposit`} />
        ))}
      </QueueCard>,
    );
  }
  if (queues.myJobs) {
    blocks.push(
      <QueueCard key="mine" title="My Jobs" count={queues.myJobs.length}>
        {queues.myJobs.map((c) => (
          <JobRefRow key={c.id} id={c.id} label={c.client?.name ?? null} statusKey={c.status} href={`/jobs/${c.id}`} />
        ))}
      </QueueCard>,
    );
  }
  if (queues.teamJobs) {
    blocks.push(
      <QueueCard key="team" title="My team's Jobs" count={queues.teamJobs.length}>
        {queues.teamJobs.map((c) => (
          <JobRefRow key={c.id} id={c.id} label={c.client?.name ?? null} statusKey={c.status} href={`/jobs/${c.id}`} />
        ))}
      </QueueCard>,
    );
  }

  if (blocks.length === 0) return null;
  return <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{blocks}</div>;
}

function QueueCard({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm">{title}</CardTitle>
        <Badge variant={count > 0 ? 'brand' : 'neutral'}>{count}</Badge>
      </CardHeader>
      <CardContent>
        {count === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing needs you here.</p>
        ) : (
          <div className="-mx-2 max-h-64 overflow-y-auto">{children}</div>
        )}
      </CardContent>
    </Card>
  );
}

function JobRefRow({
  id,
  label,
  statusKey,
  href,
}: {
  id: string;
  label: string | null;
  statusKey: string;
  href: string;
}) {
  return (
    <a href={href} className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-sm hover:bg-accent">
      <span className="font-medium">{label ?? 'Job'}</span>
      <Badge variant={jobStatusVariant(statusKey)}>{jobStatusLabel(statusKey)}</Badge>
    </a>
  );
}

function JobCard({ card }: { card: DashboardCard }) {
  const types = [card.projectType?.name, card.productionType?.name].filter(Boolean).join(' · ');
  return (
    <a
      href={`/jobs/${card.id}`}
      className="block rounded-lg border bg-card p-3 text-sm shadow-sm hover:border-brand"
    >
      <div className="font-medium">{card.client?.name ?? 'Job'}</div>
      <div className="mt-1 text-xs text-muted-foreground">{types || 'No type set'}</div>
      <div className="mt-2 flex items-center justify-between">
        <Badge variant={jobStatusVariant(card.status)}>{jobStatusLabel(card.status)}</Badge>
        {card.pm && <span className="text-xs text-muted-foreground">{card.pm.name ?? card.pm.email}</span>}
      </div>
    </a>
  );
}
