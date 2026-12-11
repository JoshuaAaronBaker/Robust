'use client';
import { ChoiceField } from '@/components/choice-field';


import { useEffect, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Live filter controls for the Jobs list (issue #23). Updates the URL search
 * params as the user types/selects — no Filter button. Search is debounced;
 * selects apply instantly. The server page reads the same params and re-renders,
 * so filtering stays server-side and URLs remain shareable.
 */
export type FilterOption = { value: string; label: string };

const selectClass =
  'h-9 w-full min-w-0 rounded-md border border-input bg-card px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function JobsFilters({
  phases,
  statuses,
  categories,
  pms,
}: {
  phases: FilterOption[];
  statuses: FilterOption[];
  categories: FilterOption[];
  pms: FilterOption[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [, startTransition] = useTransition();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [expanded, setExpanded] = useState(false);
  const extraCount = ['phase', 'status', 'category', 'pm'].filter(key => params.get(key)).length;

  function commit(next: URLSearchParams) {
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    commit(next);
  }

  // Debounce the search box so we don't navigate on every keystroke.
  useEffect(() => {
    const id = setTimeout(() => {
      if ((params.get('q') ?? '') !== q) setParam('q', q);
    }, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  function clearAll() {
    setQ('');
    startTransition(() => router.replace(pathname, { scroll: false }));
  }

  const hasFilters = q !== '' || ['phase', 'status', 'category', 'pm', 'workflow'].some((k) => params.get(k));

  return <div className="workspace-card mb-5 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap gap-1" role="group" aria-label="Job type">{[['', 'All jobs'], ['project', 'Projects'], ['service', 'Service tickets'], ['cip', 'CIP']].map(([value, label]) => <button key={value} type="button" aria-pressed={(params.get('workflow') ?? '') === value} onClick={() => setParam('workflow', value)} className={`rounded-lg px-3 py-2 text-sm font-medium ${(params.get('workflow') ?? '') === value ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted'}`}>{label}</button>)}</div>
      <div className="flex w-full flex-wrap gap-2 sm:w-auto"><Input aria-label="Search jobs" value={q} onChange={event => setQ(event.target.value)} placeholder="Search client or request…" className="min-w-0 flex-1 sm:w-60" /><Button variant="outline" size="sm" aria-expanded={expanded} aria-controls="job-filter-options" onClick={() => setExpanded(!expanded)}>Filters{extraCount ? ` (${extraCount})` : ''}</Button>{hasFilters && <Button variant="ghost" size="sm" onClick={clearAll}>Clear</Button>}</div>
    </div>
    <div id="job-filter-options" hidden={!expanded} className="mt-4 border-t pt-4"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Filter name="phase" all="All phases" options={phases} params={params} onChange={setParam} /><Filter name="status" all="All statuses" options={statuses} params={params} onChange={setParam} /><Filter name="category" all="All categories" options={categories} params={params} onChange={setParam} /><Filter name="pm" all="All PMs" options={pms} params={params} onChange={setParam} /></div></div>
    {!expanded && extraCount > 0 && <p className="mt-3 text-xs text-muted-foreground">{[['phase', phases], ['status', statuses], ['category', categories], ['pm', pms]].map(([key, options]) => (options as FilterOption[]).find(option => option.value === params.get(key as string))?.label).filter(Boolean).join(' · ')}</p>}
  </div>;
}

function Filter({
  name,
  all,
  options,
  params,
  onChange,
}: {
  name: string;
  all: string;
  options: FilterOption[];
  params: URLSearchParams;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <ChoiceField
      aria-label={all}
      className={cn(selectClass)}
      value={params.get(name) ?? ''}
      onChange={(e) => onChange(name, e.target.value)}
    >
      <option value="">{all}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </ChoiceField>
  );
}
