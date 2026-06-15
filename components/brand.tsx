import { cn } from '@/lib/utils';

/**
 * The RAVE brand mark (ADR 0015) — RAVE = Robust Audio Visual Engineering.
 * A typographic stand-in for the logo: a bright-orange block with the "RAVE"
 * wordmark, optionally over the tagline. Swap in the official SVG later without
 * touching call sites. Used in the app shell header, the login screen, and as
 * the brand reference for PDFs.
 */
export function Brand({
  size = 'md',
  showTagline = false,
  className,
}: {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
}) {
  const wordmark = {
    sm: 'px-2 py-0.5 text-base',
    md: 'px-2.5 py-1 text-xl',
    lg: 'px-3 py-1.5 text-3xl',
  }[size];

  return (
    <div className={cn('inline-flex flex-col', className)}>
      <span
        className={cn(
          'inline-block rounded bg-brand font-extrabold italic tracking-tight text-brand-foreground',
          wordmark,
        )}
        aria-label="RAVE — Robust Audio Visual Engineering"
      >
        RAVE
      </span>
      {showTagline && (
        <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.15em] text-foreground">
          Robust Audio Visual Engineering
        </span>
      )}
    </div>
  );
}
