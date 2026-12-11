import { requireJobAccess } from '@/lib/access/jobs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** Temporary compatibility for historical local uploads; middleware rewrites every /uploads request here. */
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const parts = (await params).path;
  if (parts.length !== 3 || !['proposals', 'client-pos'].includes(parts[0]) || !/^[0-9a-f-]{36}$/i.test(parts[1]) || !/^[a-zA-Z0-9._-]+$/.test(parts[2]) || parts[2].includes('..')) return new Response('Not found', { status: 404 });
  try { await requireJobAccess(parts[1], 'pricing'); } catch { return new Response('Forbidden', { status: 403 }); }
  try {
    const bytes = await readFile(path.join(process.cwd(), 'public/uploads', ...parts));
    return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch { return new Response('Not found', { status: 404 }); }
}
