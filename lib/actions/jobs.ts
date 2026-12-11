'use server';
import { assertProject } from '@/lib/jobs/project-guard';

import { db } from '@/lib/db';
import { clientCategories, clients, jobs, notifications, productionTypes, projectTypes, stageRecords, users } from '@/lib/db/schema';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { JobFormState } from '@/lib/jobs/form-state';
import { requireActiveUser } from '@/lib/access/jobs';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
class JobInputError extends Error {}

function field(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function identifier(formData: FormData, key: string, label: string, required = true): string | null {
  const value = field(formData, key);
  if (!value && required) throw new JobInputError(`${label} is required`);
  if (value && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new JobInputError(`Select a valid ${label}`);
  }
  return value;
}

async function resolveClientId(tx: Tx, formData: FormData, categoryId: string): Promise<string> {
  const picked = identifier(formData, 'clientId', 'Client', false);
  if (picked) {
    const existing = await tx.query.clients.findFirst({ where: eq(clients.id, picked), columns: { id: true } });
    if (!existing) throw new JobInputError('Select an existing Client');
    return existing.id;
  }

  const name = field(formData, 'newClientName');
  if (!name) throw new JobInputError('Select a Client or enter a new Client name');
  const existing = await tx.query.clients.findFirst({
    where: sql`lower(${clients.name}) = lower(${name})`,
    columns: { id: true },
  });
  if (existing) return existing.id;
  const [created] = await tx.insert(clients).values({ name, defaultCategoryId: categoryId }).returning();
  return created.id;
}

/** New jobs enter Admin intake. Historical VP assignments remain readable. */
export async function createJob(_state: JobFormState, formData: FormData): Promise<JobFormState> {
  const user = await requireActiveUser();
  if (!['admin', 'project_manager'].includes(user.role)) return { error: 'Employees create non-billable work through the service-ticket form.' };
  let jobId: string;
  try {
    const categoryId = identifier(formData, 'categoryId', 'Client Category')!;
    const contactEmail = field(formData, 'contactEmail');
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) throw new JobInputError('Enter a valid contact email');
    jobId = await db.transaction(async tx => {
      await tx.execute(sql`select id from ${clientCategories} where id = ${categoryId} for share`);
      const category = await tx.query.clientCategories.findFirst({ where: and(eq(clientCategories.id, categoryId), eq(clientCategories.isActive, true)) });
      if (!category) throw new JobInputError('Select an active Client Category');
      if (!category.isBillable) throw new JobInputError('Use the non-billable service-ticket form for this work');
      const clientId = await resolveClientId(tx, formData, categoryId);
      const [job] = await tx.insert(jobs).values({
        clientId, categoryId, isBillable: true, preparationStatus: 'admin_intake', createdById: user.id,
        contactName: field(formData, 'contactName'), contactDepartment: field(formData, 'contactDepartment'),
        contactPhone: field(formData, 'contactPhone'), contactEmail, notes: field(formData, 'notes'),
      }).returning({ id: jobs.id });
      await tx.insert(stageRecords).values(['incoming_job', 'select_category'].map(stageKey => ({ jobId: job.id, stageKey, completedAt: new Date(), completedById: user.id })));
      const admins = await tx.select({ id: users.id }).from(users).where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
      if (admins.length) await tx.insert(notifications).values(admins.map(admin => ({ jobId: job.id, userId: admin.id, message: 'New job awaiting Admin assignment of PM and assessment employee.' })));
      return job.id;
    });
  } catch (error) { if (error instanceof JobInputError) return { error: error.message }; throw error; }
  revalidatePath('/jobs'); revalidatePath('/');
  redirect(`/jobs/${jobId}`);
}

/** Selection grants estimating responsibility; it does not authorize installation. */
export async function assignProjectManager(jobId: string, _state: JobFormState, formData: FormData): Promise<JobFormState> {
  const session = await auth();
  const user = session?.user;
  if (!user?.isActive) throw new Error('Forbidden');

  try {
    const pmId = identifier(formData, 'pmId', 'Project Manager')!;
    await db.transaction(async (tx) => {
      const job = await tx.query.jobs.findFirst({ where: eq(jobs.id, jobId) });
      if (!job) throw new JobInputError('Job not found');
      assertProject(job);
      if (job.preparationStatus) throw new JobInputError('Use Admin intake assignment for this job');
      if (job.vpId !== user.id) throw new Error('Forbidden');
      if (job.pmId || job.status !== 'intake') throw new JobInputError('This Job is no longer awaiting PM selection');

      const pm = await tx.query.users.findFirst({
        where: and(eq(users.id, pmId), eq(users.role, 'project_manager'), eq(users.isActive, true)),
        columns: { id: true },
      });
      if (!pm) throw new JobInputError('Select an active Project Manager');
      const [updated] = await tx.update(jobs).set({ pmId, updatedAt: new Date() }).where(
        and(eq(jobs.id, jobId), eq(jobs.vpId, user.id), isNull(jobs.pmId), eq(jobs.status, 'intake')),
      ).returning({ id: jobs.id });
      if (!updated) throw new JobInputError('This Job has already changed. Refresh to see its current assignment.');
      const recorded = await tx.query.stageRecords.findFirst({
        where: and(eq(stageRecords.jobId, jobId), eq(stageRecords.stageKey, 'select_pm')),
        columns: { id: true },
      });
      if (!recorded) {
        await tx.insert(stageRecords).values({
          jobId, stageKey: 'select_pm', completedAt: new Date(), completedById: user.id,
          note: `Project Manager selected: ${pmId}`,
        });
      }
      await tx.insert(notifications).values({
        jobId, userId: pmId, message: 'You have been selected as Project Manager. Assess the request and prepare the worksheet.',
      });
    });
  } catch (error) {
    if (error instanceof JobInputError) return { error: error.message };
    throw error;
  }
  revalidateJob(jobId);
  return {};
}

/** The PM identifies the technical types during assessment, rather than intake. */
export async function updateJobTypes(jobId: string, _state: JobFormState, formData: FormData): Promise<JobFormState> {
  const session = await auth();
  const user = session?.user;
  if (!user?.isActive) throw new Error('Forbidden');
  try {
    const projectTypeId = identifier(formData, 'projectTypeId', 'Project Category')!;
    const productionTypeId = identifier(formData, 'productionTypeId', 'Production Type', false);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select id from ${jobs} where id = ${jobId} for update`);
      const job = await tx.query.jobs.findFirst({ where: eq(jobs.id, jobId) });
      if (!job) throw new JobInputError('Job not found');
      assertProject(job);
      if (user.role !== 'admin' && !(user.role === 'project_manager' && job.pmId === user.id)) throw new Error('Forbidden');
      if (!['intake', 'estimating'].includes(job.status)) throw new JobInputError('Types can only be updated during assessment and estimating');

      if (projectTypeId !== job.projectTypeId) {
        const type = await tx.query.projectTypes.findFirst({
          where: and(eq(projectTypes.id, projectTypeId), eq(projectTypes.isActive, true)), columns: { id: true },
        });
        if (!type) throw new JobInputError('Select an active Project Category');
      }
      if (productionTypeId && productionTypeId !== job.productionTypeId) {
        const type = await tx.query.productionTypes.findFirst({
          where: and(eq(productionTypes.id, productionTypeId), eq(productionTypes.isActive, true)), columns: { id: true },
        });
        if (!type) throw new JobInputError('Select an active Production Type');
      }
      const [updated] = await tx.update(jobs).set({ projectTypeId, productionTypeId, updatedAt: new Date() }).where(
        and(eq(jobs.id, jobId), eq(jobs.status, job.status)),
      ).returning({ id: jobs.id });
      if (!updated) throw new JobInputError('This Job has moved beyond assessment. Refresh to see its current stage.');
    });
  } catch (error) {
    if (error instanceof JobInputError) return { error: error.message };
    throw error;
  }
  revalidateJob(jobId);
  revalidatePath(`/jobs/${jobId}/estimate`);
  return {};
}

function revalidateJob(jobId: string) {
  revalidatePath(`/jobs/${jobId}`, 'layout');
  revalidatePath('/jobs');
  revalidatePath('/');
}
