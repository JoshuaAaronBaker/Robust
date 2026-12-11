'use client';

import Link from 'next/link';

import { usePathname } from 'next/navigation';
import { jobProgress, type WorkflowJob } from '@/lib/jobs/workflow';

const styles = {
  done: 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100',
  current: 'border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950 dark:text-blue-100',
  waiting: 'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100',
  blocked: 'border-red-600 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100',
  future: 'border-border bg-muted text-muted-foreground',
  skipped: 'border-border bg-muted text-muted-foreground',
};
const names = { done: 'Complete', current: 'In progress', waiting: 'Waiting', blocked: 'Blocked', future: 'Upcoming', skipped: 'Not required' };

export function JobProgress({ job, proposalStatus, billable, links }: {
  job: WorkflowJob; proposalStatus?: string | null; billable: boolean; links: (string | null)[];
}) {
  const pathname = usePathname();
  const progress = jobProgress(job, proposalStatus, billable);
  return <div className="py-3">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
      <span className="font-semibold uppercase tracking-wide">Project progress</span>

    </div>
    <nav aria-label="Project progress" className="pb-2">
      <ol className={`grid grid-cols-2 gap-1.5 sm:grid-cols-4 ${progress.steps.length === 8 ? 'xl:grid-cols-8' : 'xl:grid-cols-7'}`}>
        {progress.steps.map((step, i) => {
          const href = links[i];
          const selected = href === pathname;
          const content = <><span className="mb-1 block text-xs">{step.state === 'done' ? '✓' : step.state === 'blocked' ? '!' : i + 1} · {names[step.state]}</span><span className="font-semibold">{step.label}</span></>;
          const className = `block h-full rounded-lg border border-t-4 px-2.5 py-2 text-xs ${styles[step.state]} ${selected ? 'ring-2 ring-foreground ring-offset-1' : ''}`;
          return <li key={step.label} className="flex-1">{href ? <Link href={href} aria-current={selected ? 'page' : undefined} className={className}>{content}</Link> : <div className={className}>{content}</div>}</li>;
        })}
      </ol>
    </nav>
    {progress.message && <p className="mt-2 rounded-lg bg-muted/50 px-3 py-2 text-sm font-medium" role="status">{job.blockerNote ? 'Blocked: ' : ''}{progress.message}</p>}
  </div>;
}
