import { auth } from '@/lib/auth';
import { notFound, redirect } from 'next/navigation';
import { getDepositForJob, type DepositView } from '@/lib/deposits/queries';
import { formatCents } from '@/lib/proposals/queries';
import {
  authorizePm,
  recordDepositPayment,
  setDepositAmount,
} from '@/lib/actions/deposits';

/**
 * The Deposit gate (workflow Phase 2 → 3, ADR 0001/0005/0012). The GM sets the
 * per-Job deposit, generates the branded Deposit Invoice, and records the Deposit
 * as received — which lifts the PM-authorization gate. Page checks here are UX;
 * the server actions hold the real guards (GM/Admin for deposit work, PM/Admin
 * for authorization, deposit-paid enforced server-side for billable Jobs).
 */
export default async function DepositPage({ params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const { role } = session.user;
  const isGm = role === 'admin' || role === 'general_manager';
  const isPm = role === 'admin' || role === 'project_manager';
  if (!isGm && !isPm) redirect('/jobs');

  const deposit = await getDepositForJob(params.id);
  if (!deposit) notFound();

  const { job } = deposit;

  return (
    <main className="mx-auto max-w-3xl p-8">
      <a href="/jobs" className="text-sm text-gray-500 hover:underline">
        ← Jobs
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Deposit</h1>
      <p className="mb-6 text-sm text-gray-600">
        {job.client?.name ?? 'Job'}
        {' · '}
        {[job.projectType?.name, job.productionType?.name].filter(Boolean).join(' · ') ||
          'No type set'}
      </p>

      {!deposit.isBillable ? (
        <NonBillableNotice />
      ) : !gateReached(deposit) ? (
        <NotReachedNotice jobId={job.id} />
      ) : (
        <div className="grid gap-6">
          {deposit.isDepositPaid && <DepositPaidBanner deposit={deposit} />}
          {isGm && <SetDepositAmount deposit={deposit} />}
          {isGm && <DepositInvoice deposit={deposit} />}
          {isGm && <RecordPayment deposit={deposit} />}
          {isPm && <AuthorizePm deposit={deposit} />}
        </div>
      )}
    </main>
  );
}

/** The deposit gate is reached once the Proposal is signed (billable Jobs). */
function gateReached(deposit: DepositView): boolean {
  return deposit.job.status === 'awaiting_deposit' || deposit.isDepositPaid;
}

function money(cents: number | null): string {
  return cents === null ? '—' : `$${formatCents(cents)}`;
}

function NonBillableNotice() {
  return (
    <section className="max-w-xl rounded border border-dashed p-6 text-sm text-gray-600">
      This is a non-billable Job — it has no deposit and begins work automatically once the
      Proposal is signed (ADR 0005).
    </section>
  );
}

function NotReachedNotice({ jobId }: { jobId: string }) {
  return (
    <section className="max-w-xl rounded border border-dashed p-6 text-sm text-gray-600">
      <p className="mb-3">
        This Job has not reached the deposit gate yet. The Client must sign the Proposal before a
        deposit can be set.
      </p>
      <a href={`/jobs/${jobId}/client`} className="text-blue-600 hover:underline">
        Go to Client Action →
      </a>
    </section>
  );
}

function DepositPaidBanner({ deposit }: { deposit: DepositView }) {
  const at = deposit.depositPayment?.receivedAt;
  return (
    <section className="rounded border border-green-300 bg-green-50 p-4">
      <p className="text-sm font-medium text-green-800">
        Deposit of {money(Math.round(Number(deposit.depositAmount ?? 0) * 100))} recorded
        {at ? ` on ${at.toLocaleDateString()}` : ''} — the Job is in progress and the PM can be
        authorized.
      </p>
    </section>
  );
}

function StageHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2 font-semibold">{children}</h2>;
}

function SetDepositAmount({ deposit }: { deposit: DepositView }) {
  const { job } = deposit;
  const paid = deposit.isDepositPaid;

  return (
    <section className="rounded border p-4">
      <StageHeading>Deposit amount</StageHeading>
      <p className="mb-3 text-sm text-gray-600">
        Project total (per Proposal):{' '}
        <span className="font-medium">{money(deposit.proposalGrandTotalCents)}</span>. Set the
        deposit to request from the Client — typically enough to cover materials.
      </p>
      <form action={setDepositAmount.bind(null, job.id)} className="flex items-center gap-2">
        <span className="text-sm text-gray-500">$</span>
        <input
          name="depositAmount"
          type="number"
          min="0.01"
          step="0.01"
          required
          disabled={paid}
          defaultValue={deposit.depositAmount ?? ''}
          placeholder="0.00"
          className="w-40 rounded border px-3 py-2 text-sm disabled:bg-gray-100"
        />
        <button
          type="submit"
          disabled={paid}
          className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-40"
        >
          {deposit.depositAmount ? 'Update' : 'Set'}
        </button>
      </form>
    </section>
  );
}

function DepositInvoice({ deposit }: { deposit: DepositView }) {
  const { job } = deposit;
  const ready = !!deposit.depositAmount;

  return (
    <section className="rounded border p-4">
      <StageHeading>Deposit Invoice</StageHeading>
      <p className="mb-3 text-sm text-gray-600">
        Generate a branded Deposit Invoice derived from the Proposal amounts.
      </p>
      {ready ? (
        <a
          href={`/jobs/${job.id}/deposit/invoice`}
          className="inline-block rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
        >
          Download Deposit Invoice PDF
        </a>
      ) : (
        <p className="text-sm text-amber-700">Set the deposit amount first.</p>
      )}
    </section>
  );
}

function RecordPayment({ deposit }: { deposit: DepositView }) {
  const { job } = deposit;

  return (
    <section className="rounded border p-4">
      <StageHeading>Record deposit payment</StageHeading>
      {deposit.isDepositPaid ? (
        <p className="text-sm text-green-700">Deposit recorded as received.</p>
      ) : !deposit.depositAmount ? (
        <p className="text-sm text-amber-700">Set the deposit amount before recording payment.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-gray-600">
            Record the deposit of{' '}
            <span className="font-medium">
              {money(Math.round(Number(deposit.depositAmount) * 100))}
            </span>{' '}
            as received. This starts the Job and unblocks PM authorization.
          </p>
          <form action={recordDepositPayment.bind(null, job.id)}>
            <button
              type="submit"
              className="rounded bg-green-600 px-4 py-2 text-sm text-white hover:bg-green-700"
            >
              Record deposit received
            </button>
          </form>
        </>
      )}
    </section>
  );
}

function AuthorizePm({ deposit }: { deposit: DepositView }) {
  const { job } = deposit;
  const unblocked = deposit.isDepositPaid;

  return (
    <section className="rounded border p-4">
      <StageHeading>
        <span className="text-gray-400">17.</span> Authorize Project Manager
      </StageHeading>
      {unblocked ? (
        <form action={authorizePm.bind(null, job.id)} className="grid max-w-md gap-2">
          <input
            name="note"
            placeholder="Notes for start date (optional)"
            className="rounded border px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="justify-self-start rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
          >
            Authorize PM &amp; start Job
          </button>
        </form>
      ) : (
        <p className="text-sm text-amber-700">
          Blocked: the deposit must be recorded before the PM can be authorized.
        </p>
      )}
    </section>
  );
}
