'use client';

import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';

/**
 * A clickable Jobs-list row that navigates to the Job hub (issue #23). The whole
 * row is the link; it's keyboard-accessible (Enter activates, focusable) so it
 * works without a mouse.
 */
export function JobRow({
  href,
  children,
  className,
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
}) {
  const router = useRouter();
  return (
    <tr
      role="link"
      tabIndex={0}
      onClick={() => router.push(href)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') router.push(href);
      }}
      className={cn(
        'cursor-pointer border-b transition-colors hover:bg-accent focus:bg-accent focus:outline-none',
        className,
      )}
    >
      {children}
    </tr>
  );
}
