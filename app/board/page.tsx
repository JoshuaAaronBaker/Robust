import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { getBoardForViewer, type BoardCard, type BoardColumn } from '@/lib/workflow/stage-tracking';

/**
 * The Kanban board (ADR 0002/0006). Every Job the viewer may see — Admin/GM all,
 * a PM their assigned Jobs, an Employee their Team's Jobs (read-only) — is shown
 * as a card in the column for its **current stage** (the furthest stage it has
 * reached), with a leading "Not started" column for Jobs that have no stage
 * records yet. Columns follow the fixed stage order (ADR 0002). Empty columns
 * are hidden to keep the 26-stage board scannable.
 */
export default async function BoardPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const columns = await getBoardForViewer({ id: session.user.id, role: session.user.role });
  const total = columns.reduce((n, c) => n + c.cards.length, 0);
  // Hide empty columns so the board isn't 27 mostly-empty lanes.
  const visible = columns.filter((c) => c.cards.length > 0);

  return (
    <main className="mx-auto max-w-[1400px] p-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Board</h1>
          <p className="text-sm text-gray-600">
            {total} Job{total === 1 ? '' : 's'} by current workflow stage
          </p>
        </div>
        <a href="/jobs" className="text-sm text-blue-600 hover:underline">
          List view →
        </a>
      </div>

      {total === 0 ? (
        <p className="rounded border border-dashed p-8 text-center text-sm text-gray-500">
          No Jobs to show.
        </p>
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {visible.map((column) => (
            <Column key={column.stage?.stageKey ?? 'not-started'} column={column} />
          ))}
        </div>
      )}
    </main>
  );
}

function Column({ column }: { column: BoardColumn }) {
  const title = column.stage ? column.stage.name : 'Not started';
  const number = column.stage?.number;

  return (
    <section className="w-72 shrink-0">
      <div className="mb-2 flex items-baseline gap-2 border-b pb-1">
        {number !== undefined && <span className="text-sm text-gray-400">{number}</span>}
        <h2 className="text-sm font-semibold">{title}</h2>
        <span className="ml-auto rounded-full bg-gray-100 px-2 text-xs text-gray-600">{column.cards.length}</span>
      </div>
      <div className="grid gap-2">
        {column.cards.map((card) => (
          <Card key={card.id} card={card} />
        ))}
      </div>
    </section>
  );
}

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

function Card({ card }: { card: BoardCard }) {
  const types = [card.projectType?.name, card.productionType?.name].filter(Boolean).join(' · ');
  return (
    <a
      href={`/jobs/${card.id}/stages`}
      className="block rounded border bg-white p-3 text-sm shadow-sm hover:border-blue-400 hover:shadow"
    >
      <div className="font-medium">{card.client?.name ?? 'Job'}</div>
      {card.contactName && <div className="text-xs text-gray-500">{card.contactName}</div>}
      <div className="mt-1 text-xs text-gray-500">{types || 'No type set'}</div>
      <div className="mt-2 flex items-center justify-between">
        <span className="rounded bg-blue-600 px-2 py-0.5 text-xs font-medium text-white">
          {STATUS_LABELS[card.status] ?? card.status}
        </span>
        {card.pm && (
          <span className="text-xs text-gray-400">{card.pm.name ?? card.pm.email}</span>
        )}
      </div>
    </a>
  );
}
