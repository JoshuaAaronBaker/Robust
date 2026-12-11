'use client';

import Link from 'next/link';

import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

/**
 * The Job hub's section tab strip (issue #20). Horizontally scrollable on narrow
 * screens (responsive, ADR 0015), with a brand-orange underline on the active
 * tab. The Overview tab matches the hub root exactly; section tabs match by
 * prefix so deeper routes still highlight their tab.
 */
export type JobTab = { label: string; href: string; exact?: boolean };

function isActive(pathname: string, tab: JobTab): boolean {
  if (tab.exact) return pathname === tab.href;
  return pathname === tab.href || pathname.startsWith(`${tab.href}/`);
}

export function JobTabs({ tabs }: { tabs: JobTab[] }) {
  const pathname = usePathname() ?? '';
  return (
    <nav aria-label="Job sections" className="-mb-px flex gap-1 overflow-x-auto">
      {tabs.map((tab) => {
        const active = isActive(pathname, tab);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              active
                ? 'border-brand text-foreground'
                : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground',
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
