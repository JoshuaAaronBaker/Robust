import { preparationStep } from './preparation';
export type WorkflowJob = {
  status: string; pmId: string | null; blockerNote: string | null;
  clientPoRequired: boolean | null; clientPoNumber: string | null;
  clientPoDocumentUrl: string | null;
  preparationStatus?: 'admin_intake' | 'assessment' | 'employee_draft' | 'pm_review' | null;
  approvalReviewer?: string | null;
};

export function clientPoSatisfied(job: Pick<WorkflowJob, 'clientPoRequired' | 'clientPoNumber' | 'clientPoDocumentUrl'>) {
  return job.clientPoRequired === false || (job.clientPoRequired === true && !!(job.clientPoNumber?.trim() || job.clientPoDocumentUrl));
}

export function jobProgress(job: WorkflowJob, proposalStatus?: string | null, billable = true) {
  let current = 0;
  let waiting: string | null = null;
  switch (job.status) {
    case 'intake': current = job.pmId ? 1 : 0; waiting = job.pmId ? null : 'Waiting for the VP to select a PM'; break;
    case 'estimating': current = 1; break;
    case 'pending_approval': current = 2; waiting = job.approvalReviewer ? `Waiting for ${job.approvalReviewer}’s approval` : 'Waiting for management review'; break;
    case 'approved': current = 3; waiting = proposalStatus === 'sent' ? 'Waiting for the client’s response' : null; break;
    case 'awaiting_deposit':
    case 'awaiting_client_po': current = 3; waiting = !billable ? 'Ready to authorize work' : job.clientPoRequired === null ? 'Confirm whether this job requires a Client PO' : clientPoSatisfied(job) ? 'Ready to authorize work' : 'Waiting for the Client PO'; break;
    case 'in_progress': current = 4; break;
    case 'ready_to_invoice':
    case 'invoiced': current = 6; waiting = job.status === 'invoiced' ? 'Waiting for payment' : null; break;
    case 'paid':
    case 'closed': current = 7; break;
    case 'cancelled': waiting = 'Job cancelled'; break;
  }
  let labels = ['Incoming', 'Worksheet', 'Management review', 'Client approval', 'Work', 'Completion', 'Billing / collection'];
  if (job.preparationStatus) {
    labels = ['Admin intake', 'Site assessment', 'Worksheet / PM review', 'Management review', 'Client approval', 'Work', 'Completion', 'Billing / collection'];
    const prep = preparationStep(job);
    if (prep) {
      current = prep === 'admin_intake' ? 0 : prep === 'assessment' ? 1 : 2;
      waiting = prep === 'admin_intake' ? 'Waiting for Admin to assign a PM and employee' : prep === 'pm_review' ? 'Waiting for PM scope and pricing review' : null;
    } else if (job.status !== 'cancelled') current += 1;
  }
  const blocker = job.status === 'cancelled' ? 'Job cancelled' : job.blockerNote;
  return {
    message: blocker || waiting,
    steps: labels.map((label, index) => ({
      label,
      state: index === labels.length - 1 && !billable ? 'skipped' as const : index < current ? 'done' as const : index === current ? blocker ? 'blocked' as const : waiting ? 'waiting' as const : 'current' as const : 'future' as const,
    })),
  };
}


/** Business status is canonical; checklist history cannot advance a job. */
export function projectPhase(status: string): 'intake_estimate' | 'client_action' | 'work_installation' | 'collections' {
  if (['ready_to_invoice', 'invoiced', 'paid', 'closed'].includes(status)) return 'collections';
  if (status === 'in_progress') return 'work_installation';
  if (['approved', 'awaiting_client_po', 'awaiting_deposit'].includes(status)) return 'client_action';
  return 'intake_estimate';
}
export function projectNextAction(status: string, proposalStatus?: string | null, prep?: WorkflowJob['preparationStatus']) {
  if (['intake', 'estimating'].includes(status) && prep) return { label: prep === 'admin_intake' ? 'Assign PM and employee' : prep === 'assessment' ? 'Complete site assessment' : prep === 'employee_draft' ? 'Draft worksheet' : 'Review employee worksheet and pricing', section: prep === 'admin_intake' ? '#admin-assignment' : prep === 'assessment' ? '/assessment' : '/estimate' };
  if (status === 'intake') return { label: 'Select PM', section: '' };
  if (status === 'estimating') return { label: 'Prepare worksheet', section: '/estimate' };
  if (status === 'pending_approval') return { label: 'Review worksheet', section: '/review' };
  if (status === 'approved') return proposalStatus === 'sent' ? { label: 'Send proposal and record client approval', section: '/client' } : { label: 'Release approved proposal', section: '/review' };
  if (['awaiting_client_po','awaiting_deposit'].includes(status)) return { label: 'Confirm Client PO and authorize work', section: '/client-po' };
  if (status === 'in_progress') return { label: 'Manage work', section: '#work' };
  if (['ready_to_invoice','invoiced'].includes(status)) return { label: 'Review invoices and payments', section: '/billing' };
  return { label: 'View job history', section: '#work' };
}
