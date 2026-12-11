'use client';

import { Children, Fragment, isValidElement, useId, useRef, useState, type ReactNode } from 'react';

type Option = { value: string; label: string; disabled: boolean };
type Props = {
  children: ReactNode; name?: string; id?: string; label?: string;
  value?: string; defaultValue?: string; required?: boolean; disabled?: boolean;
  onChange?: (event: { target: { value: string } }) => void;
  className?: string; 'aria-label'?: string;
  presentation?: 'cards' | 'picker';
};
function textOf(node: ReactNode): string {
  return Children.toArray(node).map(child => isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : String(child)).join('');
}
function optionsOf(children: ReactNode): Option[] {
  return Children.toArray(children).flatMap(child => {
    if (!isValidElement<{ value?: string; children?: ReactNode; disabled?: boolean }>(child)) return [];
    if (child.type === Fragment) return optionsOf(child.props.children);
    return [{ value: String(child.props.value ?? textOf(child.props.children)), label: textOf(child.props.children), disabled: !!child.props.disabled }];
  });
}

/** Visible choices for small decisions; a searchable, keyboard-accessible dialog for records. */
export function ChoiceField(props: Props) {
  const generated = useId();
  const id = props.id ?? generated;
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = optionsOf(props.children);
  const [localValue, setLocalValue] = useState(props.defaultValue ?? options[0]?.value ?? '');
  const [query, setQuery] = useState('');
  const [error, setError] = useState(false);
  const value = props.value ?? localValue;
  const labels: Record<string, string> = { vendorId: 'Vendor', defaultVendorId: 'Default vendor', catalogItemId: 'Catalog item', templateId: 'Template', role: 'Role', projectTypeId: 'Project category', productionTypeId: 'Production type' };
  const label = props.label ?? props['aria-label'] ?? labels[props.name ?? ''] ?? props.name?.replace(/([A-Z])/g, ' $1') ?? 'option';
  const choices = options.filter(option => !option.disabled && (!props.required || option.value !== ''));
  const picker = props.presentation === 'picker' || (props.presentation !== 'cards' && (choices.length > 6 || /clientId|pmId|employeeId|responsibleEmployeeId|vendorId|VendorId|catalogItemId|originalProjectId|reviewer\d|templateId/.test(props.name ?? props.id ?? '')));
  const selected = options.find(option => option.value === value && !option.disabled);
  function choose(next: string) {
    setLocalValue(next); setError(false); props.onChange?.({ target: { value: next } });
    dialog.current?.close();
  }
  if (!picker) return <fieldset data-choice={props.name ?? props.id} id={id} aria-label={label} disabled={props.disabled} className="min-w-0">
    <legend className="sr-only">{label}</legend>
    <div className="grid gap-2 sm:grid-cols-2">{choices.map(option => <label key={option.value} className={`choice-card ${value === option.value ? 'choice-card-selected' : ''}`}>
      <input type="radio" name={props.name ?? generated} value={option.value} required={props.required} checked={value === option.value} onChange={() => choose(option.value)} className="mt-0.5 shrink-0 accent-[hsl(var(--primary))]" />
      <span>{option.label}</span>
    </label>)}</div>
    {!choices.length && <p className="text-sm text-muted-foreground">{props.disabled ? 'Complete the previous choice first.' : 'No options available.'}</p>}
  </fieldset>;
  return <div className="relative min-w-0" data-choice={props.name ?? props.id}>
    <input aria-hidden="true" tabIndex={-1} className="sr-only" name={props.name} value={value} onChange={() => {}} required={props.required} disabled={props.disabled} onInvalid={event => { event.preventDefault(); setError(true); trigger.current?.focus(); }} />
    <button id={id} ref={trigger} type="button" disabled={props.disabled} aria-haspopup="dialog" aria-label={`Choose ${label}`} onClick={() => { setQuery(''); dialog.current?.showModal(); }} className="flex w-full min-w-0 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-left text-sm shadow-sm hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
      <span className={selected && value ? 'font-medium' : 'text-muted-foreground'}>{selected?.label ?? `Choose ${label.toLowerCase()}`}</span><span className="shrink-0 text-xs font-semibold text-primary">{value ? 'Change' : 'Choose'} →</span>
    </button>
    {error && <p role="alert" className="mt-2 text-sm text-destructive">Choose {label.toLowerCase()} to continue.</p>}
    <dialog ref={dialog} aria-label={`Choose ${label}`} className="choice-dialog">
      <header className="flex items-center justify-between gap-3 border-b p-5"><h2 className="text-lg font-semibold">Choose {label.toLowerCase()}</h2><button type="button" aria-label="Close selection" className="workspace-button" onClick={() => dialog.current?.close()}>✕</button></header>
      <div className="p-5"><input autoFocus aria-label={`Search ${label}`} placeholder="Type to find…" value={query} onChange={event => setQuery(event.target.value)} className="workspace-input" /></div>
      <div className="grid max-h-[50vh] gap-2 overflow-y-auto px-5 pb-5">{choices.filter(option => option.label.toLowerCase().includes(query.trim().toLowerCase())).map(option => <button data-value={option.value} key={option.value} type="button" onClick={() => choose(option.value)} className={`choice-card text-left ${option.value === value ? 'choice-card-selected' : ''}`}><span className="flex-1">{option.label}</span>{option.value === value && <span aria-label="Selected">✓</span>}</button>)}{!choices.some(option => option.label.toLowerCase().includes(query.trim().toLowerCase())) && <p className="py-5 text-sm text-muted-foreground">No matches. Try a different search.</p>}</div>
    </dialog>
  </div>;
}
