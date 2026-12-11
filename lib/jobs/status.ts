import type { BadgeProps } from '@/components/ui/badge';

/**
 * Display label + semantic Badge variant for a Job's lifecycle status (ADR
 * 0015). Centralised so the Job hub header, the Jobs list, and the Dashboard
 * read the same. Variants are the harmonised semantic palette.
 */
type Variant = NonNullable<BadgeProps['variant']>;

const STATUS: Record<string, { label: string; variant: Variant }> = {
  coverage_pending: { label: 'Awaiting coverage approval', variant: 'pending' },
  ready: { label: 'Ready', variant: 'brand' },
  waiting: { label: 'Waiting', variant: 'pending' },
  completed: { label: 'Completed', variant: 'success' },
  intake: { label: 'Intake', variant: 'neutral' },
  estimating: { label: 'Estimating', variant: 'pending' },
  pending_approval: { label: 'Pending approval', variant: 'pending' },
  approved: { label: 'Approved', variant: 'success' },
  awaiting_client_po: { label: 'Awaiting Client PO', variant: 'pending' },
  awaiting_deposit: { label: 'Awaiting Client PO', variant: 'pending' },
  in_progress: { label: 'In progress', variant: 'brand' },
  ready_to_invoice: { label: 'Ready to invoice', variant: 'pending' },
  invoiced: { label: 'Invoiced', variant: 'pending' },
  paid: { label: 'Paid', variant: 'success' },
  closed: { label: 'Closed', variant: 'neutral' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
};

export function jobStatusLabel(status: string): string {
  return STATUS[status]?.label ?? status;
}

export function jobStatusVariant(status: string): Variant {
  return STATUS[status]?.variant ?? 'neutral';
}
