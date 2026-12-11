import { serviceProgress, SERVICE_STATUSES, type ServiceStatus } from '@/lib/services/constants';

const colors: Record<string, string> = {
  done: 'bg-emerald-100 text-emerald-900 border-emerald-300', current: 'bg-blue-100 text-blue-900 border-blue-300',
  waiting: 'bg-amber-100 text-amber-950 border-amber-300', cancelled: 'bg-red-100 text-red-900 border-red-300', future: 'bg-muted text-muted-foreground border-border',
};
export function ServiceProgress({ status, reason }: { status: ServiceStatus; reason: string | null }) {
  return <div className="my-4">
    <ol aria-label="Service ticket progress" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {serviceProgress(status).map((step, i) => <li key={step.label} aria-current={step.state === 'current' || step.state === 'waiting' ? 'step' : undefined} className={`rounded-md border px-3 py-3 text-sm ${colors[step.state]}`}>
        <span className="font-semibold">{step.state === 'done' ? '✓' : i + 1}. {step.label}</span>
        <span className="block text-xs mt-1">{step.state === 'done' ? 'Complete' : step.state === 'future' ? 'Upcoming' : SERVICE_STATUSES[status]}</span>
      </li>)}
    </ol>
    {(status === 'waiting' || status === 'cancelled') && <p className={`mt-3 rounded border p-3 text-sm ${colors[status === 'waiting' ? 'waiting' : 'cancelled']}`}><strong>{SERVICE_STATUSES[status]}:</strong> {reason}</p>}
  </div>;
}
