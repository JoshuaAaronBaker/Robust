'use client';

import { useActionState, useContext, useRef, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { TaskPanelContext } from '@/components/action-panel';
import { Button } from '@/components/ui/button';
import type { JobFormState } from '@/lib/jobs/form-state';

export function JobActionForm({ action, children, submitLabel, pendingLabel, disabled = false, steps }: {
  action: (state: JobFormState, formData: FormData) => Promise<JobFormState>;
  children?: ReactNode; submitLabel: string; pendingLabel: string; disabled?: boolean;
  steps?: { title: string; content: ReactNode }[];
}) {
  const closeTask = useContext(TaskPanelContext);
  const [state, formAction] = useActionState(async (previous: JobFormState, data: FormData) => {
    const result = await action(previous, data);
    if (!result.error) closeTask?.();
    return result;
  }, {});
  const [step, setStep] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const [validation, setValidation] = useState(false);
  function next() {
    const controls = form.current?.querySelector(`[data-form-step="${step}"]`)?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
    const invalid = Array.from(controls ?? []).find(control => !control.checkValidity());
    if (invalid) { invalid.focus(); setValidation(true); return; }
    setValidation(false); setStep(current => current + 1);
  }
  return <form ref={form} action={formAction} className="grid gap-6" onSubmit={event => { if (steps && step < steps.length - 1) { event.preventDefault(); next(); } }} onInvalidCapture={event => {
    if (!steps) return;
    const element = event.target as HTMLElement;
    const targetStep = element.closest('[data-form-step]')?.getAttribute('data-form-step');
    if (targetStep !== undefined && targetStep !== null) { event.preventDefault(); setStep(Number(targetStep)); setValidation(true); }
  }}>
    {steps && <><nav aria-label="Form progress" className="flex gap-2">{steps.map((item, index) => <button key={item.title} type="button" disabled={index > step} aria-current={index === step ? 'step' : undefined} onClick={() => { setStep(index); setValidation(false); }} className={`flex-1 rounded-xl border px-3 py-3 text-left text-sm ${index === step ? 'border-primary bg-accent font-semibold text-accent-foreground' : 'bg-card text-muted-foreground'}`}><span className="mb-1 block text-xs">Step {index + 1}</span>{item.title}</button>)}</nav>{steps.map((item, index) => <div key={item.title} data-form-step={index} hidden={step !== index}>{item.content}</div>)}</>}
    {children}
    {validation && <p role="alert" className="text-sm text-destructive">Complete the required choices and fields in this step to continue.</p>}
    {state.error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{state.error}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">{steps && step > 0 && <Button type="button" variant="outline" onClick={() => setStep(step - 1)}>Back</Button>}{steps && step < steps.length - 1 ? <Button type="button" disabled={disabled} onClick={next}>Continue →</Button> : <SubmitButton label={submitLabel} pendingLabel={pendingLabel} disabled={disabled} />}</div>
  </form>;
}
function SubmitButton({ label, pendingLabel, disabled }: { label: string; pendingLabel: string; disabled: boolean }) {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending || disabled}>{pending ? pendingLabel : label}</Button>;
}
