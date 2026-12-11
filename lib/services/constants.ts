export const COVERAGE_REASONS = {
  maintenance: 'Maintenance', warranty: 'Warranty', prior_agreement: 'Prior agreement', included_ongoing: 'Included ongoing work',
} as const;
export type CoverageReason = keyof typeof COVERAGE_REASONS;
export const SERVICE_STATUSES = {
  coverage_pending: 'Awaiting coverage approval', ready: 'Ready', in_progress: 'In progress',
  waiting: 'Waiting', completed: 'Completed', cancelled: 'Cancelled',
} as const;
export type ServiceStatus = keyof typeof SERVICE_STATUSES;
export const serviceInputClass = 'w-full rounded-md border border-input bg-card px-3 py-2 text-sm';

export function serviceProgress(status: ServiceStatus) {
  const current = status === 'coverage_pending' ? 0 : status === 'ready' ? 1 : status === 'completed' ? 3 : 2;
  return ['Coverage approval', 'Ready', 'In progress', 'Completed'].map((label, index) => ({
    label,
    state: status === 'cancelled' ? 'cancelled' : index < current || status === 'completed' ? 'done' : index > current ? 'future' : status === 'waiting' || status === 'coverage_pending' ? 'waiting' : 'current',
  }));
}
