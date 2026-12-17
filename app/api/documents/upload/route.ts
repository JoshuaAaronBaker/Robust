import { requireJobAccess } from '@/lib/access/jobs';
import { prepareDirectUpload } from '@/lib/storage/s3';

export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(process.env.AUTH_URL ?? request.url).origin) return new Response('Forbidden', { status: 403 });
  try {
    const input = await request.json();
    if (!/^[0-9a-f-]{36}$/i.test(input.jobId ?? '') || !['proposals', 'client-pos'].includes(input.kind)) throw new Error('Invalid upload request');
    const { user, job } = await requireJobAccess(input.jobId, 'edit');
    if (['cancelled', 'closed', 'paid'].includes(job.status)) throw new Error('This job is closed');
    const result = await prepareDirectUpload({ jobId: job.id, actorId: user.id, kind: input.kind, filename: String(input.filename ?? ''), contentType: String(input.contentType ?? ''), size: input.size });
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch { return Response.json({ error: 'Upload could not be prepared. Check your access and choose a PDF, PNG or JPEG up to 10 MB.' }, { status: 400 }); }
}
