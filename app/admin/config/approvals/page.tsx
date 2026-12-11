import { ChoiceField } from '@/components/choice-field';
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { getApprovalRoute, listApprovers } from '@/lib/approvals/queries';
import { configureApprovalRoute } from '@/lib/actions/approvals';
import { JobActionForm } from '@/components/job-action-form';

export default async function ApprovalConfiguration() {
  const user = (await auth())?.user;
  if (!user?.isActive || user.role !== 'admin') redirect('/');
  const [route, users] = await Promise.all([getApprovalRoute(), listApprovers()]);
  return <main className="mx-auto max-w-3xl p-4 sm:p-8">
    <h1 className="text-2xl font-bold">Approval chain</h1>
    <p className="my-4 text-sm text-muted-foreground">All estimates and proposals follow Oscar → Ricardo → Tim → Ganim (CEO). Link each person to their own active account with the Approver capability. Four distinct accounts are required; no Admin override skips an approval.</p>
    <JobActionForm action={configureApprovalRoute} submitLabel="Save reviewer accounts" pendingLabel="Saving…" disabled={users.length < 4}>
      {route.map(step => <div key={step.position} className="grid gap-2 text-sm">{step.position + 1}. {step.label}
        <ChoiceField label={step.label} name={`reviewer${step.position}`} required defaultValue={users.some(user => user.id === step.reviewerId) ? step.reviewerId! : ''} className="rounded border bg-card p-3">
          <option value="" disabled>Select this person’s account…</option>
          {users.map(user => <option key={user.id} value={user.id}>{user.name ?? user.email} — {user.email}</option>)}
        </ChoiceField>
      </div>)}
      {users.length < 4 && <p className="text-sm text-destructive">Create the missing accounts or enable their Approver capability in Users first.</p>}
      <p className="text-sm text-muted-foreground">Changes apply only to new submissions. In-progress reviews retain the accounts assigned when submitted.</p>
    </JobActionForm>
  </main>;
}
