import * as React from 'react';
import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';

/**
 * Consistent form field (ADR 0015): a label above the control, with optional
 * helper text and an error message. Wrap any input/select/textarea:
 *
 *   <FormField label="Email" htmlFor="email" hint="We never share it">
 *     <Input id="email" name="email" />
 *   </FormField>
 *
 * Pass `error` to show a red message (and it takes visual precedence over hint).
 * The shared field used across the redesign so every form reads the same.
 */
export interface FormFieldProps {
  label?: React.ReactNode;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function FormField({ label, htmlFor, hint, error, required, className, children }: FormFieldProps) {
  return (
    <div className={cn('grid gap-1.5', className)}>
      {label && (
        <Label htmlFor={htmlFor}>
          {label}
          {required && <span className="ml-0.5 text-destructive">*</span>}
        </Label>
      )}
      {children}
      {error ? (
        <p className="text-xs font-medium text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
