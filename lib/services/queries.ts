import { db } from '@/lib/db';
import { clientCategories, clients } from '@/lib/db/schema';
import { and, asc, eq } from 'drizzle-orm';
import { listJobsForViewer, type JobListViewer } from '@/lib/jobs/queries';

export async function serviceFormOptions(viewer: JobListViewer) {
  const [clientList, categories, visible] = await Promise.all([
    db.select({ id: clients.id, name: clients.name }).from(clients).orderBy(asc(clients.name)),
    db.select({ id: clientCategories.id, name: clientCategories.name }).from(clientCategories).where(and(eq(clientCategories.isActive, true), eq(clientCategories.isBillable, false))).orderBy(asc(clientCategories.name)),
    listJobsForViewer(viewer),
  ]);
  return { clients: clientList, categories, projects: visible.filter(j => j.workflow === 'project').map(j => ({ id: j.id, clientId: j.clientId, label: `${j.id.slice(0, 8)} · ${j.notes?.slice(0, 80) || j.projectType?.name || 'Project'}` })) };
}
