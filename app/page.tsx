import { ActionPanel } from '@/components/action-panel';
import { preparationStep, PREPARATION_LABELS } from '@/lib/jobs/preparation';
import { projectNextAction } from '@/lib/jobs/workflow';

import Link from 'next/link';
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
  if (!session?.user?.isActive) redirect('/login');
  const { id, role, isApprover, isFinance, name } = session.user;

  const dash = await getDashboardForViewer({ id, role, isApprover, isFinance });
  const firstName = name?.split(' ')[0];

  return (
    <main className="mx-auto max-w-[1400px] p-4 sm:p-8">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Your workspace</h1><div className="flex gap-2"><Link className="workspace-button" href="/jobs">Find a job</Link><Link className="workspace-primary" href={role === 'employee' ? '/jobs/new/service' : '/jobs/new'}>+ New job</Link></div></div>
      <p className="mb-6 text-sm text-muted-foreground">
        {firstName ? `Welcome, ${firstName}. ` : ''}Robust Audio Visual Engineering
      </p>

<h2 className="mb-3 text-lg font-semibold">Needs my action</h2>

      <Queues dash={dash} />
      <section className="my-6"><h2 className="mb-3 text-lg font-semibold">Blocked / waiting</h2><div className="grid gap-3 sm:grid-cols-2">{[...dash.board.flatMap(c=>c.cards),...dash.services].filter(c=>c.blockerNote || ['pending_approval','awaiting_client_po'].includes(c.status) || c.serviceStatus==='coverage_pending').map(c=><Link className="rounded border p-4" href={`/jobs/${c.id}`} key={c.id}>{c.client?.name} · {c.blockerNote || jobStatusLabel(c.serviceStatus ?? c.status)}</Link>)}</div></section>
      {dash.serviceUpdates.length > 0 && <ActionPanel className="mt-6" title={`Notifications (${dash.serviceUpdates.length})`}><ul className="grid gap-2">{dash.serviceUpdates.map(update => <li key={update.id}><Link href={`/jobs/${update.jobId}`} className="block text-sm underline">{update.message}</Link><span className="text-xs text-muted-foreground">{update.createdAt.toLocaleString('en-US')}</span></li>)}</ul></ActionPanel>}
      <section className="mt-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Service tickets</h2><Link className="text-sm underline" href="/jobs/new/service">New non-billable service ticket</Link></div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{dash.services.map(card => <Link key={card.id} href={`/jobs/${card.id}/service`} className="rounded-lg border bg-card p-4"><p className="font-medium">{card.client?.name} · {card.isCip ? 'CIP · ' : ''}{card.id.slice(0, 8)}</p><p className="my-2 text-sm">{card.notes?.slice(0, 120)}</p><Badge variant={jobStatusVariant(card.serviceStatus!)}>{jobStatusLabel(card.serviceStatus!)}</Badge>{card.blockerNote && <p className="mt-2 text-sm">{card.blockerNote}</p>}</Link>)}</div>
        {!dash.services.length && <p className="text-sm text-muted-foreground">No service tickets yet.</p>}
      </section>

      <ActionPanel title={<>Pipeline overview</>}><Pipeline pipeline={dash.pipeline} />
      <section>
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
      </section></ActionPanel>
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
  if (queues.preparation?.length) blocks.push(<QueueCard key="preparation" title="Job preparation" count={queues.preparation.length}>{queues.preparation.map(job => <Link key={job.id} className="block border-b py-2 text-sm underline" href={`/jobs/${job.id}${projectNextAction(job.status, null, preparationStep(job)).section}`}>{job.client?.name} · {PREPARATION_LABELS[preparationStep(job)!]}</Link>)}</QueueCard>);
  if (queues.coverageReview?.length) blocks.push(<QueueCard key="coverage" title="Service coverage to review" count={queues.coverageReview.length}>{queues.coverageReview.map(j => <JobRefRow key={j.id} id={j.id} label={`${j.client?.name ?? 'Service'} · ${j.id.slice(0, 8)}`} statusKey={j.serviceStatus!} href={`/jobs/${j.id}/service`} />)}</QueueCard>);

  if (queues.pendingApproval?.length) {
    blocks.push(
      <QueueCard key="approve" title="Estimates pending review" count={queues.pendingApproval.length}>
        {queues.pendingApproval.map((j) => (
          <JobRefRow key={j.id} id={j.id} label={j.clientName} statusKey={j.status} href={`/jobs/${j.id}/review`} />
        ))}
      </QueueCard>,
    );
  }
  if (queues.posToApprove?.length) {
    blocks.push(
      <QueueCard key="pos" title="Purchase Orders to approve" count={queues.posToApprove.length}>
        {queues.posToApprove.map((po) => (
          <Link
            key={po.id}
            href={`/jobs/${po.jobId}/purchase-orders`}
            className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-sm hover:bg-accent"
          >
            <span className="font-medium">{po.vendorName}</span>
            <span className="text-xs text-muted-foreground">{po.clientName ?? '—'}</span>
          </Link>
        ))}
      </QueueCard>,
    );
  }
  if (queues.clientPosToRecord?.length) {
    blocks.push(
      <QueueCard key="deposits" title="Client POs to confirm" count={queues.clientPosToRecord.length}>
        {queues.clientPosToRecord.map((j) => (
          <JobRefRow key={j.id} id={j.id} label={j.clientName} statusKey={j.status} href={`/jobs/${j.id}/client-po`} />
        ))}
      </QueueCard>,
    );
  }
  if (queues.myJobs?.length) {
    blocks.push(
      <QueueCard key="mine" title="My active work" count={queues.myJobs.length}>
        {queues.myJobs.map((c) => (
          <JobRefRow key={c.id} id={c.id} label={c.client?.name ?? null} statusKey={c.status} href={`/jobs/${c.id}`} />
        ))}
      </QueueCard>,
    );
  }
  if (queues.teamJobs?.length) {
    blocks.push(
      <QueueCard key="team" title="My team's Jobs" count={queues.teamJobs.length}>
        {queues.teamJobs.map((c) => (
          <JobRefRow key={c.id} id={c.id} label={c.client?.name ?? null} statusKey={c.status} href={`/jobs/${c.id}`} />
        ))}
      </QueueCard>,
    );
  }

  if (blocks.length === 0) return <p className="workspace-card p-6 text-sm text-muted-foreground">You’re all caught up. Open Jobs to find work or create a new request.</p>;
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
    <Link href={href} className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-sm hover:bg-accent">
      <span className="font-medium">{label ?? 'Job'}</span>
      <Badge variant={jobStatusVariant(statusKey)}>{jobStatusLabel(statusKey)}</Badge>
    </Link>
  );
}

function JobCard({ card }: { card: DashboardCard }) {
  const types = [card.projectType?.name, card.productionType?.name].filter(Boolean).join(' · ');
  return (
    <Link
      href={`/jobs/${card.id}`}
      className="block rounded-lg border bg-card p-3 text-sm shadow-sm hover:border-brand"
    >
      <div className="font-medium">{card.client?.name ?? 'Job'}</div>
      <div className="mt-1 text-xs text-muted-foreground">{types || 'No type set'}</div>
      <div className="mt-2 flex items-center justify-between">
        <Badge variant={jobStatusVariant(card.status)}>{jobStatusLabel(card.status)}</Badge>
        {card.pm && <span className="text-xs text-muted-foreground">{card.pm.name ?? card.pm.email}</span>}
      </div>
    </Link>
  );
}
