import { describe, it, expect } from 'vitest';
import { clientPoSatisfied, jobProgress } from '@/lib/jobs/workflow';
const job = { status: 'intake', pmId: null, blockerNote: null, clientPoRequired: null, clientPoNumber: null, clientPoDocumentUrl: null };
describe('Project tracker', () => {
  it('shows waiting for VP assignment, independently of the open page', () => {
    expect(jobProgress(job).steps[0].state).toBe('waiting');
    expect(jobProgress({...job, pmId: 'pm'}).steps[1].state).toBe('current');
  });
  it('shows approval and client-response waits at the correct step', () => {
    expect(jobProgress({...job, status: 'pending_approval'}).steps[2].state).toBe('waiting');
    expect(jobProgress({...job, status: 'approved'}, 'sent').steps[3].state).toBe('waiting');
  });
  it('turns only the current segment red for a recorded blocker', () => {
    const result = jobProgress({...job, status: 'in_progress', blockerNote: 'Parts delayed'});
    expect(result.steps[4].state).toBe('blocked');
    expect(result.steps[3].state).toBe('done');
    expect(result.message).toBe('Parts delayed');
  });
  it('maps legacy deposit waits to Client PO and skips non-billable billing', () => {
    expect(jobProgress({...job, status: 'awaiting_deposit'}).steps[3].state).toBe('waiting');
    expect(jobProgress({...job, status: 'in_progress'}, 'signed', false).steps[6].state).toBe('skipped');
  });
  it('does not count cancellation as completed work', () => {
    expect(jobProgress({...job, status: 'cancelled'}).steps.some(s => s.state === 'done')).toBe(false);
    expect(jobProgress({...job, status: 'cancelled', preparationStatus: 'admin_intake'}).steps.some(s => s.state === 'done')).toBe(false);
    expect(jobProgress({...job, status: 'closed'}).steps.every(s => s.state === 'done')).toBe(true);
  });
  it('requires an explicit PO decision, and a reference if required', () => {
    expect(clientPoSatisfied(job)).toBe(false);
    expect(clientPoSatisfied({...job, clientPoRequired: false})).toBe(true);
    expect(clientPoSatisfied({...job, clientPoRequired: true})).toBe(false);
    expect(clientPoSatisfied({...job, clientPoRequired: true, clientPoNumber: 'PO-123'})).toBe(true);
    expect(clientPoSatisfied({...job, clientPoRequired: true, clientPoDocumentUrl: '/uploads/po.pdf'})).toBe(true);
  });
});
