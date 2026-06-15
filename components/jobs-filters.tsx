'use client';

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
  'h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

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

  const hasFilters = q !== '' || ['phase', 'status', 'category', 'pm'].some((k) => params.get(k));

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search client…"
        className="w-44"
      />
      <Filter name="phase" all="All phases" options={phases} params={params} onChange={setParam} />
      <Filter name="status" all="All statuses" options={statuses} params={params} onChange={setParam} />
      <Filter name="category" all="All categories" options={categories} params={params} onChange={setParam} />
      <Filter name="pm" all="All PMs" options={pms} params={params} onChange={setParam} />
      {hasFilters && (
        <Button variant="ghost" size="sm" onClick={clearAll}>
          Clear
        </Button>
      )}
    </div>
  );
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
    <select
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
    </select>
  );
}
