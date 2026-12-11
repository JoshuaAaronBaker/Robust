'use client';
import { createContext, useId, useRef, type ReactNode } from 'react';

export const TaskPanelContext = createContext<(() => void) | null>(null);

/** Secondary tasks open only when requested; the main page stays readable. */
export function ActionPanel({ title, children, className = '' }: { title: ReactNode; children: ReactNode; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  return <div className={className}>
    <button type="button" className="task-button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>{title}<span aria-hidden="true">→</span></button>
    <dialog ref={dialog} aria-labelledby={id} className="choice-dialog max-w-3xl">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-card p-5"><h2 id={id} className="text-lg font-semibold">{title}</h2><button type="button" className="workspace-button" aria-label="Close task" onClick={() => dialog.current?.close()}>✕</button></header>
      <TaskPanelContext.Provider value={() => dialog.current?.close()}><div className="grid gap-5 p-5 sm:p-6">{children}</div></TaskPanelContext.Provider>
    </dialog>
  </div>;
}
