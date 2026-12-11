'use client';

import { useActionState, useId, useRef, type ReactNode } from 'react';

/** Native dialog supplies keyboard focus containment, Escape and focus restoration. */
export function WorksheetDialog({ title, trigger, action, children, secondary }: {
  title: string; trigger: string; action: (data: FormData) => Promise<void>; children: ReactNode; secondary?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [error, submit, pending] = useActionState(async (_: string, data: FormData) => {
    try { await action(data); dialog.current?.close(); return ''; }
    catch (error) { return error instanceof Error ? error.message : 'Unable to save. Please try again.'; }
  }, '');
  return <>
    <button type="button" className="workspace-button" onClick={() => dialog.current?.showModal()}>{trigger}</button>
    <dialog ref={dialog} aria-labelledby={id} className="w-[calc(100%-2rem)] max-w-xl rounded-2xl border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/40" onCancel={event => { if (pending) event.preventDefault(); }}>
      <div className="flex items-center justify-between border-b px-6 py-4"><h2 id={id} className="text-lg font-semibold">{title}</h2><button type="button" disabled={pending} aria-label="Close dialog" className="workspace-button" onClick={() => dialog.current?.close()}>✕</button></div>
      <form action={submit} className="grid gap-5 p-6"><fieldset disabled={pending} className="grid min-w-0 gap-4">{children}</fieldset>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<div className="flex justify-end gap-3"><button type="button" disabled={pending} className="workspace-button" onClick={() => dialog.current?.close()}>Cancel</button><button disabled={pending} className="workspace-primary">{pending ? 'Saving…' : 'Save'}</button></div></form>
      {secondary && <div className="flex flex-wrap gap-4 border-t px-6 py-4 text-sm">{secondary}</div>}
    </dialog>
  </>;
}
