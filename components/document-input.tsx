'use client';
import { useRef, useState } from 'react';

/** Direct S3 upload keeps document bytes out of Lambda/server-action requests. */
export function DocumentInput({ jobId, kind, direct, required = false }: { jobId: string; kind: 'proposals' | 'client-pos'; direct: boolean; required?: boolean }) {
  const [token, setToken] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const attempt = useRef(0);
  return <span className="grid gap-2">
    <input ref={inputRef} name={direct ? undefined : 'document'} type="file" accept="application/pdf,image/png,image/jpeg" required={required}
      aria-label="Document" className="text-sm" onChange={async event => {
        const input = event.currentTarget; const file = input.files?.[0];
        const current = ++attempt.current;
        setToken(''); setMessage('');
        if (!file) { input.setCustomValidity(''); setPending(false); return; }
        if (file.size > 10 * 1024 * 1024) { input.setCustomValidity('Choose a file up to 10 MB'); setMessage('Choose a file up to 10 MB'); return; }
        if (!direct) { input.setCustomValidity(''); return; }
        input.setCustomValidity('Wait for the document upload to finish'); setPending(true);
        try {
          const response = await fetch('/api/documents/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId, kind, filename: file.name, contentType: file.type, size: file.size }) });
          const data = await response.json(); if (!response.ok) throw new Error(data.error);
          const form = new FormData(); for (const [key, value] of Object.entries(data.fields)) form.append(key, String(value)); form.append('file', file);
          const uploaded = await fetch(data.url, { method: 'POST', body: form });
          if (!uploaded.ok) throw new Error('Document upload failed. Select the file again to retry.');
          if (current === attempt.current) { setToken(data.token); input.setCustomValidity(''); setMessage('Document uploaded. Save this form to attach it.'); }
        } catch (error) {
          if (current === attempt.current) { const detail = error instanceof Error ? error.message : 'Upload failed'; input.setCustomValidity(detail); setMessage(detail); }
        } finally { if (current === attempt.current) setPending(false); }
      }} />
    {direct && <input type="hidden" name="documentUploadToken" value={token} />}
    <span role="status" className="text-xs text-muted-foreground">{pending ? 'Uploading document…' : message}</span>
  </span>;
}
