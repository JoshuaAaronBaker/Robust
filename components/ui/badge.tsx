import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/**
 * Semantic tags (ADR 0015). Bright, readable, and harmonised with the RAVE
 * orange brand — pending uses blue (not amber) so it doesn't clash with orange.
 *   brand    → orange tint w/ deep-orange text   success → emerald
 *   pending  → blue                              danger  → red (destructive)
 *   capability → violet                          neutral → slate
 */
const badgeVariants = cva(
  'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium',
  {
    variants: {
      variant: {
        neutral: 'bg-slate-500 text-white',
        brand: 'bg-accent text-accent-foreground',
        success: 'bg-emerald-600 text-white',
        pending: 'bg-blue-600 text-white',
        danger: 'bg-destructive text-destructive-foreground',
        capability: 'bg-violet-600 text-white',
        outline: 'border border-input text-foreground',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
