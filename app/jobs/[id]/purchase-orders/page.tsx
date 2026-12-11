import { ChoiceField } from '@/components/choice-field';
import { DeliveryHistory } from '@/components/delivery-history';
import { redirectServiceTicket } from '@/lib/jobs/project-guard';
import { requireJobAccess } from '@/lib/access/jobs';
import { purchasingBlocker } from '@/lib/purchase-orders/eligibility';
import { db } from '@/lib/db';
import { jobs, poTemplates, vendors } from '@/lib/db/schema';
import { asc, eq } from 'drizzle-orm';
import { notFound } from 'next/navigation';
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
  pending: 'bg-amber-400 text-amber-950',
  approved: 'bg-emerald-600 text-white',
  cancelled: 'bg-slate-500 text-white',
};

/**
 * The Purchase Order module (workflow stage 19, ADR 0001/0004). Finance Users
 * generate POs from the approved Estimate (split by Vendor), edit pending POs,
 * import from CSV, work with PO Templates, approve/cancel, and print or forward
 * the branded PDF. Page checks here are UX — the server actions hold the real
 * Finance guard and lifecycle rules.
 */
export default async function PurchaseOrdersPage({ params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  await redirectServiceTicket(params.id);
  await requireJobAccess(params.id, 'finance');

  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, params.id),
    with: { client: true, projectType: true, productionType: true },
  });
  if (!job) notFound();

  const [blocker, pos, templates, vendorList] = await Promise.all([
    purchasingBlocker(job.id),
    getPurchaseOrdersForJob(job.id),
    db.query.poTemplates.findMany({ orderBy: [asc(poTemplates.name)] }),
    db.query.vendors.findMany({ orderBy: [asc(vendors.name)] }),
  ]);

  return (
    <main className="mx-auto max-w-5xl p-8">

      <div className="grid gap-6">
        <Generate jobId={job.id} blocker={blocker} hasPos={pos.length > 0} />

        {pos.length === 0 ? (
          <p className="rounded border border-dashed p-6 text-sm text-muted-foreground">
            No Purchase Orders yet.
          </p>
        ) : (
          pos.map((po) => (
            <PurchaseOrderCard key={po.id} jobId={job.id} po={po} templateCount={templates.length} canPurchase={!blocker} />
          ))
        )}

        {!blocker && <CreateFromTemplate jobId={job.id} templates={templates} vendors={vendorList} />}
        <DeliveryHistory jobId={job.id} kind="purchase-order:%" />
      </div>
    </main>
  );
}

function Generate({
  jobId,
  blocker,
  hasPos,
}: {
  jobId: string;
  blocker: string | null;
  hasPos: boolean;
}) {
  return (
    <section className="rounded border p-4">
      <h2 className="mb-2 font-semibold">Generate from Estimate</h2>
      {!blocker ? (
        <p className="mb-3 text-sm text-muted-foreground">
          Client approval is recorded. Split the approved Estimate&apos;s material lines by Vendor into one Purchase Order each. Materials without a vendor are not ordered; review their sourcing before proceeding.
          {hasPos && ' Vendors that already have a PO are skipped.'}
        </p>
      ) : (
        <p className="mb-3 text-sm text-amber-700">
          {blocker}
        </p>
      )}
      <form action={generatePurchaseOrders.bind(null, jobId)}>
        <button
          type="submit"
          disabled={!!blocker}
          className="rounded bg-primary px-4 py-2 text-sm text-white hover:bg-primary/90 disabled:opacity-40"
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
  canPurchase,
}: {
  jobId: string;
  po: PurchaseOrder;
  templateCount: number;
  canPurchase: boolean;
}) {
  const editable = po.status === 'pending' && canPurchase;
  const total = poTotalCents(po.lines);

  return (
    <section className="rounded border p-4">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <h2 className="font-semibold">{po.vendor.name}</h2>
          <p className="text-sm text-muted-foreground">
            {po.lines.length} line{po.lines.length === 1 ? '' : 's'} · ${formatCents(total)}
          </p>
        </div>
        <span
          className={`rounded px-2 py-0.5 text-xs font-medium uppercase ${
            STATUS_STYLES[po.status] ?? 'bg-muted text-muted-foreground'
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
          className="text-brand hover:underline"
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
            <button type="submit" className="text-muted-foreground hover:underline">
              Cancel
            </button>
          </form>
        )}

        {editable && (
          <form action={deletePurchaseOrder.bind(null, po.id, jobId)}>
            <button type="submit" className="text-destructive hover:underline">
              Delete
            </button>
          </form>
        )}

        {po.lines.length > 0 && <SaveTemplate jobId={jobId} poId={po.id} />}
        {po.status === 'approved' && canPurchase && <Forward jobId={jobId} po={po} />}
      </div>

      {templateCount === 0 && po.lines.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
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
    return <p className="text-sm italic text-muted-foreground">No lines yet.</p>;
  }
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-left text-xs uppercase text-muted-foreground">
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
              <td className="py-1.5 pr-2 text-muted-foreground">{line.modelNumber ?? '—'}</td>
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
      <td className="py-1.5 pr-2 text-right text-muted-foreground">{formatCents(poLineTotalCents(line))}</td>
      <td className="py-1.5">
        <div className="flex gap-2">
          <form id={formId} action={updatePoLine.bind(null, line.id, poId, jobId)}>
            <button type="submit" className="text-brand hover:underline">
              Save
            </button>
          </form>
          <form action={deletePoLine.bind(null, line.id, poId, jobId)}>
            <button type="submit" className="text-destructive hover:underline">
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
      <p className="mb-2 text-xs font-medium uppercase text-muted-foreground">Add line</p>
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
        <button type="submit" className="justify-self-start rounded bg-primary px-3 py-1 text-sm text-white hover:bg-primary/90">
          Add
        </button>
      </div>
    </form>
  );
}

function ImportCsv({ jobId, poId }: { jobId: string; poId: string }) {
  return (
    <form action={importPoLinesCsv.bind(null, poId, jobId)} className="rounded border border-dashed p-3">
      <p className="mb-2 text-xs font-medium uppercase text-muted-foreground">Import lines from CSV</p>
      <p className="mb-2 text-xs text-muted-foreground">
        Columns: description, model #, quantity, unit cost.
      </p>
      <div className="flex items-center gap-2">
        <input
          name="file"
          type="file"
          accept=".csv,text/csv"
          required
          className="text-sm file:mr-2 file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-sm"
        />
        <button type="submit" className="rounded bg-primary px-3 py-1 text-sm text-white hover:bg-primary/90">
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
      <button type="submit" className="text-brand hover:underline">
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
      <button type="submit" className="text-brand hover:underline">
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
        <ChoiceField name="templateId" required defaultValue="" className="rounded border px-3 py-2 text-sm">
          <option value="" disabled>
            — Template —
          </option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </ChoiceField>
        <ChoiceField name="vendorId" required defaultValue="" className="rounded border px-3 py-2 text-sm">
          <option value="" disabled>
            — Vendor —
          </option>
          {vendors.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </ChoiceField>
        <button type="submit" className="rounded bg-primary px-4 py-2 text-sm text-white hover:bg-primary/90">
          Create PO
        </button>
      </form>
    </section>
  );
}
