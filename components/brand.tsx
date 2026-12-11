import { cn } from '@/lib/utils';
import Image from 'next/image';

/**
 * The RAVE brand mark (ADR 0015) — RAVE = Robust Audio Visual Engineering.
 * Official supplied artwork, including its tagline. A white backing preserves
 * the black tagline on both light and dark app surfaces.
 */
export function Brand({
  size = 'md',
  className,
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const wordmark = {
    sm: 'w-32',
    md: 'w-48',
    lg: 'w-[280px]',
  }[size];

  return (
    <div className={cn('inline-block max-w-full shrink-0 rounded bg-white p-2', wordmark, className)}>
      <Image src="/branding/rave-logo.png" alt="RAVE — Robust Audio Visual Engineering" width={860} height={228} priority unoptimized className="h-auto w-full" />
    </div>
  );
}
