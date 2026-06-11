import { auth } from '@/lib/auth';
import { notFound, redirect } from 'next/navigation';
import { getClientActionForJob, type ClientAction } from '@/lib/client-response/queries';
import {
  notifyClient,
  recordClientResponse,
  uploadSignedProposal,
} from '@/lib/actions/client-notification';

/**
 * The Client Action phase (workflow stages 14–16). The PM notifies the Client by
 * email, uploads the signed Proposal they return, and records the response. Page
 * checks here are UX — the server actions hold the real guards (PM/Admin only;
 * notify requires a released Proposal; "Accepted/signed" signs and releases the
 * Job).
 */
export default async function ClientActionPage({ params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const { role } = session.user;
  if (role !== 'admin' && role !== 'project_manager') redirect('/jobs');

  const action = await getClientActionForJob(params.id);
  if (!action) notFound();

  const { job, proposal } = action;

  return (
    <main className="mx-auto max-w-3xl p-8">
      <a href="/jobs" className="text-sm text-gray-500 hover:underline">
        ← Jobs
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Client Action</h1>
      <p className="mb-6 text-sm text-gray-600">
        {job.client?.name ?? 'Job'}
        {' · '}
        {[job.projectType?.name, job.productionType?.name].filter(Boolean).join(' · ') ||
          'No type set'}
      </p>

      {!proposal || proposal.status === 'draft' ? (
        <NotReleased jobId={job.id} hasProposal={!!proposal} />
      ) : (
        <div className="grid gap-6">
          {proposal.status === 'signed' && <SignedBanner action={action} />}
          <NotifyClient action={action} />
          <ReceiveFromClient action={action} />
          <RecordResponse action={action} />
        </div>
      )}
    </main>
  );
}

function NotReleased({ jobId, hasProposal }: { jobId: string; hasProposal: boolean }) {
  return (
    <section className="max-w-xl rounded border border-dashed p-6 text-sm text-gray-600">
      <p className="mb-3">
        {hasProposal
          ? 'This Proposal has not been released to the Client yet. It must clear management review and be sent before the Client can be notified.'
          : 'This Job has no Proposal yet.'}
      </p>
      <a href={`/jobs/${jobId}/review`} className="text-blue-600 hover:underline">
        Go to Management Review →
      </a>
    </section>
  );
}

function SignedBanner({ action }: { action: ClientAction }) {
  const at = action.proposal?.signedAt;
  return (
    <section className="rounded border border-green-300 bg-green-50 p-4">
      <p className="text-sm font-medium text-green-800">
        Proposal signed{at ? ` on ${at.toLocaleDateString()}` : ''} — the Job is released into its
        work phase.
      </p>
    </section>
  );
}

function StageHeading({ number, name }: { number: number; name: string }) {
  return (
    <h2 className="mb-2 font-semibold">
      <span className="text-gray-400">{number}.</span> {name}
    </h2>
  );
}

function NotifyClient({ action }: { action: ClientAction }) {
  const { job, notifiedAt } = action;
  const to = job.contactEmail?.trim();

  return (
    <section className="rounded border p-4">
      <StageHeading number={14} name="Notify Client" />
      {to ? (
        <p className="mb-3 text-sm text-gray-600">
          Email the Proposal PDF to <span className="font-medium">{to}</span>.
        </p>
      ) : (
        <p className="mb-3 text-sm text-amber-700">
          This Job has no Client contact email — add one on the Job before notifying.
        </p>
      )}
      <div className="flex items-center gap-4">
        <form action={notifyClient.bind(null, job.id)}>
          <button
            type="submit"
            disabled={!to}
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-40"
          >
            {notifiedAt ? 'Resend Proposal email' : 'Send Proposal email'}
          </button>
        </form>
        {notifiedAt && (
          <span className="text-sm text-gray-500">Last sent {notifiedAt.toLocaleDateString()}</span>
        )}
      </div>
    </section>
  );
}

function ReceiveFromClient({ action }: { action: ClientAction }) {
  const { job, proposal, receivedAt } = action;
  const url = proposal?.signedDocumentUrl;

  return (
    <section className="rounded border p-4">
      <StageHeading number={15} name="Receive From Client" />
      {url && (
        <p className="mb-3 text-sm text-gray-600">
          Signed document on file:{' '}
          <a href={url} className="text-blue-600 hover:underline" target="_blank" rel="noreferrer">
            view
          </a>
          {receivedAt && <span className="text-gray-500"> · uploaded {receivedAt.toLocaleDateString()}</span>}
        </p>
      )}
      <form action={uploadSignedProposal.bind(null, job.id)} className="flex items-center gap-2">
        <input
          name="document"
          type="file"
          required
          className="text-sm file:mr-3 file:rounded file:border-0 file:bg-gray-100 file:px-3 file:py-1 file:text-sm"
        />
        <button
          type="submit"
          className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
        >
          {url ? 'Replace' : 'Upload'}
        </button>
      </form>
    </section>
  );
}

function RecordResponse({ action }: { action: ClientAction }) {
  const { job, proposal, responseOptions, recordedResponse, responseRecordedAt } = action;
  const signed = proposal?.status === 'signed';

  return (
    <section className="rounded border p-4">
      <StageHeading number={16} name="Record Client Response" />
      {recordedResponse && (
        <p className="mb-3 text-sm text-gray-600">
          Recorded: <span className="font-medium">{recordedResponse}</span>
          {responseRecordedAt && (
            <span className="text-gray-500"> on {responseRecordedAt.toLocaleDateString()}</span>
          )}
        </p>
      )}
      {signed ? (
        <p className="text-sm text-green-700">The Client accepted — this Proposal is signed.</p>
      ) : responseOptions.length === 0 ? (
        <p className="text-sm text-amber-700">
          No response options configured — an Admin must add them under Stage Options.
        </p>
      ) : (
        <form action={recordClientResponse.bind(null, job.id)} className="flex items-center gap-2">
          <select
            name="optionId"
            required
            defaultValue=""
            className="rounded border px-3 py-2 text-sm"
          >
            <option value="" disabled>
              — Select a response —
            </option>
            {responseOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
          >
            Record
          </button>
        </form>
      )}
    </section>
  );
}
