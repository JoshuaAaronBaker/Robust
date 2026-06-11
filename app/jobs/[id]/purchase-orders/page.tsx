import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { estimates, jobs, poTemplates, vendors } from '@/lib/db/schema';
import { asc, eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import {
  addPoLine,
  approvePurchaseOrder,
  cancelPurchaseOrder,
  createPoFromTemplate,
  deletePoLine,
  deletePurchaseOrder,
  forwardPurchaseOrder,
  generatePurchaseOrders,
  importPoLinesCsv,
  savePoAsTemplate,
  updatePoLine,
} from '@/lib/actions/purchase-orders';
import {
  formatCents,
  getPurchaseOrdersForJob,
  poLineTotalCents,
  poTotalCents,
  type PurchaseOrderLine,
} from '@/lib/purchase-orders/queries';

type PurchaseOrder = Awaited<ReturnType<typeof getPurchaseOrdersForJob>>[number];

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800',
  approved: 'bg-green-100 text-green-800',
  cancelled: 'bg-gray-200 text-gray-600',
};

/**
 * The Purchase Order module (workflow stage 19, ADR 0001/0004). Finance Users
 * generate POs from the approved Estimate (split by Vendor), edit pending POs,
 * import from CSV, work with PO Templates, approve/cancel, and print or forward
 * the branded PDF. Page checks here are UX — the server actions hold the real
 * Finance guard and lifecycle rules.
 */
export default async function PurchaseOrdersPage({ params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) redirect('/login');
  // Finance is the gate for the whole module (ADR 0004/0006).
  if (!session.user.isFinance) redirect('/jobs');

  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, params.id),
    with: { client: true, projectType: true, productionType: true },
  });
  if (!job) notFound();

  const [estimate, pos, templates, vendorList] = await Promise.all([
    db.query.estimates.findFirst({
      where: eq(estimates.jobId, job.id),
      columns: { id: true, approvedAt: true },
    }),
    getPurchaseOrdersForJob(job.id),
    db.query.poTemplates.findMany({ orderBy: [asc(poTemplates.name)] }),
    db.query.vendors.findMany({ orderBy: [asc(vendors.name)] }),
  ]);

  const estimateApproved = !!estimate?.approvedAt;

  return (
    <main className="mx-auto max-w-5xl p-8">
      <a href="/jobs" className="text-sm text-gray-500 hover:underline">
        ← Jobs
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Purchase Orders</h1>
      <p className="mb-6 text-sm text-gray-600">
        {job.client?.name ?? 'Job'}
        {' · '}
        {[job.projectType?.name, job.productionType?.name].filter(Boolean).join(' · ') ||
          'No type set'}
      </p>

      <div className="grid gap-6">
        <Generate jobId={job.id} estimateApproved={estimateApproved} hasPos={pos.length > 0} />

        {pos.length === 0 ? (
          <p className="rounded border border-dashed p-6 text-sm text-gray-600">
            No Purchase Orders yet.
          </p>
        ) : (
          pos.map((po) => (
            <PurchaseOrderCard key={po.id} jobId={job.id} po={po} templateCount={templates.length} />
          ))
        )}

        <CreateFromTemplate jobId={job.id} templates={templates} vendors={vendorList} />
      </div>
    </main>
  );
}

function Generate({
  jobId,
  estimateApproved,
  hasPos,
}: {
  jobId: string;
  estimateApproved: boolean;
  hasPos: boolean;
}) {
  return (
    <section className="rounded border p-4">
      <h2 className="mb-2 font-semibold">Generate from Estimate</h2>
      {estimateApproved ? (
        <p className="mb-3 text-sm text-gray-600">
          Split the approved Estimate&apos;s material lines by Vendor into one Purchase Order each.
          {hasPos && ' Vendors that already have a PO are skipped.'}
        </p>
      ) : (
        <p className="mb-3 text-sm text-amber-700">
          The Estimate must be approved before Purchase Orders can be generated.
        </p>
      )}
      <form action={generatePurchaseOrders.bind(null, jobId)}>
        <button
          type="submit"
          disabled={!estimateApproved}
          className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-40"
        >
          {hasPos ? 'Generate missing POs' : 'Generate Purchase Orders'}
        </button>
      </form>
    </section>
  );
}

function PurchaseOrderCard({
  jobId,
  po,
  templateCount,
}: {
  jobId: string;
  po: PurchaseOrder;
  templateCount: number;
}) {
  const editable = po.status === 'pending';
  const total = poTotalCents(po.lines);

  return (
    <section className="rounded border p-4">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <h2 className="font-semibold">{po.vendor.name}</h2>
          <p className="text-sm text-gray-500">
            {po.lines.length} line{po.lines.length === 1 ? '' : 's'} · ${formatCents(total)}
          </p>
        </div>
        <span
          className={`rounded px-2 py-0.5 text-xs font-medium uppercase ${
            STATUS_STYLES[po.status] ?? 'bg-gray-100 text-gray-600'
          }`}
        >
          {po.status}
        </span>
      </div>

      <LineTable jobId={jobId} po={po} editable={editable} />

      {editable && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <AddLine jobId={jobId} poId={po.id} />
          <ImportCsv jobId={jobId} poId={po.id} />
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-3 text-sm">
        <a
          href={`/jobs/${jobId}/purchase-orders/${po.id}/pdf`}
          className="text-blue-600 hover:underline"
        >
          Download PDF
        </a>

        {editable && (
          <form action={approvePurchaseOrder.bind(null, po.id, jobId)}>
            <button type="submit" className="text-green-700 hover:underline">
              Approve
            </button>
          </form>
        )}

        {po.status !== 'cancelled' && (
          <form action={cancelPurchaseOrder.bind(null, po.id, jobId)}>
            <button type="submit" className="text-gray-600 hover:underline">
              Cancel
            </button>
          </form>
        )}

        {editable && (
          <form action={deletePurchaseOrder.bind(null, po.id, jobId)}>
            <button type="submit" className="text-red-600 hover:underline">
              Delete
            </button>
          </form>
        )}

        {po.lines.length > 0 && <SaveTemplate jobId={jobId} poId={po.id} />}
        {po.status === 'approved' && <Forward jobId={jobId} po={po} />}
      </div>

      {templateCount === 0 && po.lines.length > 0 && (
        <p className="mt-2 text-xs text-gray-400">
          Tip: save these lines as a PO Template to reuse them on other Jobs.
        </p>
      )}
    </section>
  );
}

function LineTable({
  jobId,
  po,
  editable,
}: {
  jobId: string;
  po: PurchaseOrder;
  editable: boolean;
}) {
  if (po.lines.length === 0) {
    return <p className="text-sm italic text-gray-400">No lines yet.</p>;
  }
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-left text-xs uppercase text-gray-500">
          <th className="py-1 pr-2 font-medium">Description</th>
          <th className="py-1 pr-2 font-medium">Model #</th>
          <th className="py-1 pr-2 text-right font-medium">Qty</th>
          <th className="py-1 pr-2 text-right font-medium">Unit Cost</th>
          <th className="py-1 pr-2 text-right font-medium">Amount</th>
          {editable && <th className="py-1" />}
        </tr>
      </thead>
      <tbody>
        {po.lines.map((line) =>
          editable ? (
            <EditableLineRow key={line.id} jobId={jobId} poId={po.id} line={line} />
          ) : (
            <tr key={line.id} className="border-b">
              <td className="py-1.5 pr-2">{line.description}</td>
              <td className="py-1.5 pr-2 text-gray-500">{line.modelNumber ?? '—'}</td>
              <td className="py-1.5 pr-2 text-right">{Number(line.quantity)}</td>
              <td className="py-1.5 pr-2 text-right">
                {line.wholesaleUnitCost
                  ? formatCents(Math.round(Number(line.wholesaleUnitCost) * 100))
                  : '—'}
              </td>
              <td className="py-1.5 pr-2 text-right">{formatCents(poLineTotalCents(line))}</td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}

function EditableLineRow({
  jobId,
  poId,
  line,
}: {
  jobId: string;
  poId: string;
  line: PurchaseOrderLine;
}) {
  const formId = `po-line-${line.id}`;
  return (
    <tr className="border-b align-top">
      <td className="py-1.5 pr-2">
        <input
          form={formId}
          name="description"
          defaultValue={line.description}
          required
          className="w-full rounded border px-2 py-1"
        />
      </td>
      <td className="py-1.5 pr-2">
        <input
          form={formId}
          name="modelNumber"
          defaultValue={line.modelNumber ?? ''}
          className="w-full rounded border px-2 py-1"
        />
      </td>
      <td className="py-1.5 pr-2">
        <input
          form={formId}
          name="quantity"
          type="number"
          step="any"
          min="0"
          defaultValue={Number(line.quantity)}
          className="w-16 rounded border px-2 py-1 text-right"
        />
      </td>
      <td className="py-1.5 pr-2">
        <input
          form={formId}
          name="wholesaleUnitCost"
          type="number"
          step="0.01"
          min="0"
          defaultValue={line.wholesaleUnitCost ?? ''}
          className="w-24 rounded border px-2 py-1 text-right"
        />
      </td>
      <td className="py-1.5 pr-2 text-right text-gray-500">{formatCents(poLineTotalCents(line))}</td>
      <td className="py-1.5">
        <div className="flex gap-2">
          <form id={formId} action={updatePoLine.bind(null, line.id, poId, jobId)}>
            <button type="submit" className="text-blue-600 hover:underline">
              Save
            </button>
          </form>
          <form action={deletePoLine.bind(null, line.id, poId, jobId)}>
            <button type="submit" className="text-red-600 hover:underline">
              ✕
            </button>
          </form>
        </div>
      </td>
    </tr>
  );
}

function AddLine({ jobId, poId }: { jobId: string; poId: string }) {
  return (
    <form action={addPoLine.bind(null, poId, jobId)} className="rounded border border-dashed p-3">
      <p className="mb-2 text-xs font-medium uppercase text-gray-500">Add line</p>
      <div className="grid gap-2">
        <input name="description" placeholder="Description" required className="rounded border px-2 py-1 text-sm" />
        <div className="flex gap-2">
          <input name="modelNumber" placeholder="Model #" className="flex-1 rounded border px-2 py-1 text-sm" />
          <input
            name="quantity"
            type="number"
            step="any"
            min="0"
            placeholder="Qty"
            className="w-20 rounded border px-2 py-1 text-sm"
          />
          <input
            name="wholesaleUnitCost"
            type="number"
            step="0.01"
            min="0"
            placeholder="Unit cost"
            className="w-28 rounded border px-2 py-1 text-sm"
          />
        </div>
        <button type="submit" className="justify-self-start rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700">
          Add
        </button>
      </div>
    </form>
  );
}

function ImportCsv({ jobId, poId }: { jobId: string; poId: string }) {
  return (
    <form action={importPoLinesCsv.bind(null, poId, jobId)} className="rounded border border-dashed p-3">
      <p className="mb-2 text-xs font-medium uppercase text-gray-500">Import lines from CSV</p>
      <p className="mb-2 text-xs text-gray-500">
        Columns: description, model #, quantity, unit cost.
      </p>
      <div className="flex items-center gap-2">
        <input
          name="file"
          type="file"
          accept=".csv,text/csv"
          required
          className="text-sm file:mr-2 file:rounded file:border-0 file:bg-gray-100 file:px-2 file:py-1 file:text-sm"
        />
        <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700">
          Import
        </button>
      </div>
    </form>
  );
}

function SaveTemplate({ jobId, poId }: { jobId: string; poId: string }) {
  return (
    <form action={savePoAsTemplate.bind(null, poId, jobId)} className="flex items-center gap-1">
      <input name="name" placeholder="Template name" required className="rounded border px-2 py-1 text-sm" />
      <button type="submit" className="text-blue-600 hover:underline">
        Save as template
      </button>
    </form>
  );
}

function Forward({ jobId, po }: { jobId: string; po: PurchaseOrder }) {
  return (
    <form action={forwardPurchaseOrder.bind(null, po.id, jobId)} className="flex items-center gap-1">
      <input
        name="to"
        type="email"
        placeholder={po.vendor.email ?? 'recipient@email'}
        defaultValue={po.vendor.email ?? ''}
        className="rounded border px-2 py-1 text-sm"
      />
      <button type="submit" className="text-blue-600 hover:underline">
        Forward PDF
      </button>
    </form>
  );
}

function CreateFromTemplate({
  jobId,
  templates,
  vendors,
}: {
  jobId: string;
  templates: { id: string; name: string }[];
  vendors: { id: string; name: string }[];
}) {
  if (templates.length === 0) return null;
  return (
    <section className="rounded border p-4">
      <h2 className="mb-2 font-semibold">Create from PO Template</h2>
      <form action={createPoFromTemplate.bind(null, jobId)} className="flex flex-wrap items-center gap-2">
        <select name="templateId" required defaultValue="" className="rounded border px-3 py-2 text-sm">
          <option value="" disabled>
            — Template —
          </option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select name="vendorId" required defaultValue="" className="rounded border px-3 py-2 text-sm">
          <option value="" disabled>
            — Vendor —
          </option>
          {vendors.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
          Create PO
        </button>
      </form>
    </section>
  );
}
