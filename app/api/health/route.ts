import { db } from '@/lib/db';
import { sql } from 'drizzle-orm';
export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    await db.execute(sql`SELECT 1 FROM billing_invoices LIMIT 0`);
    return Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    console.error(JSON.stringify({ event: 'readiness_failed', at: new Date().toISOString() }));
    return Response.json({ status: 'unavailable' }, { status: 503 });
  }
}
