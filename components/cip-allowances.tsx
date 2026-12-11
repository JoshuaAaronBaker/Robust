import { ActionPanel } from '@/components/action-panel';
import { saveCipAllowance } from '@/lib/actions/services';
import type { cipAllowances, serviceLabor } from '@/lib/db/schema';
import { cipUsage, containsDate } from '@/lib/services/cip';
import { serviceInputClass as input } from '@/lib/services/constants';
import { JobActionForm } from './job-action-form';

type Period = typeof cipAllowances.$inferSelect;
export function CipAllowances({ jobId, periods, labor, manager, closed, people }: {
  jobId: string; periods: Period[]; labor: (typeof serviceLabor.$inferSelect)[];
  manager: boolean; closed: boolean; people: { id: string; name: string | null; email: string }[];
}) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const unallocated = labor.filter(entry => !periods.some(period => containsDate(period, entry.workDate)));
  const current = periods.find(period => containsDate(period, today));
  return <section className="mb-6 grid gap-4 rounded-lg border bg-card p-5" aria-label="CIP hours allowance">
    <div><h2 className="text-lg font-semibold">CIP · Contract hours</h2><p className="text-sm text-muted-foreground">Shared by all assigned employees. Covered by agreement; no client invoices or labor dollar charges.</p></div>
    {!current && <p role="status" className="rounded bg-amber-50 p-3 text-sm text-amber-950">No allowance covers today. Ask the administrator to confirm the contract period before further work.</p>}
    {unallocated.length > 0 && <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><p className="font-semibold">{(unallocated.reduce((sum, entry) => sum + Math.round(Number(entry.hours) * 100), 0) / 100).toFixed(2)} hours outside configured periods</p><p>These actual hours are preserved but are not deducted from an allowance. An administrator must review the dates.</p></div>}
    {periods.map(period => {
      const usage = cipUsage(period, labor);
      const color = usage.level >= 2 ? 'border-red-300 bg-red-50 text-red-950' : usage.level === 1 ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-blue-200 bg-blue-50 text-blue-950';
      return <div key={period.id} className={`rounded-lg border p-4 ${color}`}>
        <h3 className="font-semibold">{period.startsOn} – {period.endsOn}{current?.id === period.id ? ' · Current period' : ''}</h3>
        <dl className="my-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([['Allotted', usage.allotted], ['Used', usage.used], ['Remaining', usage.remaining], ['Over allowance', usage.excess]] as const).map(([label, value]) => <div key={label}><dt className="text-xs">{label}</dt><dd className="font-semibold">{value.toFixed(2)} hrs</dd></div>)}
        </dl>
        <div className="h-4 w-full overflow-hidden rounded border-2 border-slate-600 bg-white" role="progressbar" aria-valuemin={0} aria-valuemax={usage.allotted} aria-valuenow={Math.min(usage.used, usage.allotted)} aria-valuetext={`${usage.used.toFixed(2)} of ${usage.allotted.toFixed(2)} hours used; ${usage.excess.toFixed(2)} hours over allowance`} aria-label={`Hours used for ${period.startsOn} to ${period.endsOn}`}><div className={`h-full ${usage.level >= 2 ? 'bg-red-600' : usage.level === 1 ? 'bg-amber-600' : 'bg-blue-600'}`} style={{ width: `${Math.min(100, usage.percent)}%` }} /></div>
        <p className="mt-2 text-sm font-medium">{usage.excess > 0 ? 'Allowance exceeded — administrator notified. Confirm authorization before further work.' : usage.remaining === 0 ? 'Allowance reached — administrator notified. Confirm authorization before further work.' : usage.level === 1 ? 'Hours running low — review remaining work with your manager.' : 'Hours available'}</p>
        <ActionPanel title={<>Hours by employee</>}><ul className="mt-2 text-sm">{usage.employees.map(person => <li key={person.actorId}>{people.find(p => p.id === person.actorId)?.name ?? people.find(p => p.id === person.actorId)?.email ?? 'Employee'}: {person.hours.toFixed(2)} hrs</li>)}{!usage.employees.length && <li>No hours recorded for this period.</li>}</ul></ActionPanel>
        {manager && !closed && <ActionPanel title={<>Adjust allowance</>}><div className="mt-3 rounded bg-card p-3 text-foreground"><AllowanceForm jobId={jobId} period={period} /></div></ActionPanel>}
      </div>;
    })}
    {manager && !closed && <ActionPanel title={<>Add allowance period</>}><p className="my-3 text-sm text-muted-foreground">Usually one year. Periods cannot overlap. Previous usage is preserved; hours do not automatically carry forward.</p><AllowanceForm jobId={jobId} /></ActionPanel>}
  </section>;
}

function AllowanceForm({ jobId, period }: { jobId: string; period?: Period }) {
  return <JobActionForm action={saveCipAllowance.bind(null, jobId)} submitLabel={period ? 'Save allowance change' : 'Add allowance'} pendingLabel="Saving…">
    {period ? <><input type="hidden" name="periodId" value={period.id} /><input type="hidden" name="periodVersion" value={period.updatedAt.toISOString()} /></> : <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-2 text-sm">Period start<input name="startsOn" type="date" required className={input} /></label><label className="grid gap-2 text-sm">Period end<input name="endsOn" type="date" required className={input} /></label></div>}
    <label className="grid gap-2 text-sm">Allotted hours<input name="hours" type="number" min="0.01" step="0.01" max="999999.99" required defaultValue={period?.hours} className={input} /></label>
    <label className="grid gap-2 text-sm">{period ? 'Reason for change' : 'Allowance note (optional)'}<textarea name="reason" required={!!period} maxLength={4000} className={input} /></label>
  </JobActionForm>;
}
