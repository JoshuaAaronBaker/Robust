'use client';
import { useState } from 'react';

export function DiscountFields({ name, label, type, value }: { name: string; label: string; type: string | null; value: string | null }) {
  const [selected, setSelected] = useState(type ?? '');
  return <div className="grid gap-4"><fieldset><legend className="mb-2 text-sm font-medium">{label} type</legend><div className="flex flex-wrap gap-2">{[['', 'None'], ['percent', 'Percent (%)'], ['amount', 'Fixed amount ($)']].map(([choice, text]) => <label key={choice} className={`cursor-pointer rounded-lg border px-3 py-2 text-sm ${selected === choice ? 'border-primary bg-accent text-accent-foreground' : 'bg-card'}`}><input className="mr-2 accent-[hsl(var(--primary))]" type="radio" name={`${name}Type`} value={choice} checked={selected === choice} onChange={() => setSelected(choice)} />{text}</label>)}</div></fieldset>{selected ? <label className="workspace-label">{label} value<input className="workspace-input max-w-xs" name={`${name}Value`} type="number" min="0" step="0.01" defaultValue={value ?? ''} /></label> : <input type="hidden" name={`${name}Value`} value="0" />}</div>;
}
