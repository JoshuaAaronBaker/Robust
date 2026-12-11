'use server';

import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { cipAllowances, clientCategories, clients, jobs, jobAssignments, notifications, serviceActivity, serviceLabor, serviceMaterials, users } from '@/lib/db/schema';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import type { JobFormState } from '@/lib/jobs/form-state';
import { nonBillableServiceDetails } from '@/lib/jobs/non-billable';
import { listJobsForViewer } from '@/lib/jobs/queries';
import { COVERAGE_REASONS, SERVICE_STATUSES, type CoverageReason, type ServiceStatus } from '@/lib/services/constants';
import { serviceAccess, type ServiceJob, type ServiceTx } from '@/lib/services/access';
import { materialCostCents, validWorkDate } from '@/lib/services/cip';
import { notifyCipUsage } from '@/lib/services/cip-notifications';

const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
function required(form: FormData, key: string, label: string) {
  const value = field(form, key);
  if (!value || value.length > 4000) throw new Error(`${label} is required and must be under 4,000 characters`);
  return value;
}
function id(form: FormData, key: string, optional = false) {
  const value = field(form, key);
  if (optional && !value) return null;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) throw new Error(`Select a valid ${key}`);
  return value;
}
async function actor() {
  const session = (await auth())?.user;
  if (!session?.isActive) throw new Error('Forbidden');
  const user = await db.query.users.findFirst({ where: and(eq(users.id, session.id), eq(users.isActive, true)) });
  if (!user) throw new Error('Forbidden');
  return user;
}
function refresh(jobId: string) {
  revalidatePath('/jobs'); revalidatePath('/'); revalidatePath('/board');
  revalidatePath(`/jobs/${jobId}`, 'layout');
}
async function activity(tx: ServiceTx, jobId: string, actorId: string, event: string, description: string) {
  await tx.insert(serviceActivity).values({ jobId, actorId, event, description });
}
async function coverageSummary(tx: ServiceTx, values: Pick<ServiceJob, 'clientId' | 'categoryId' | 'coverageReason' | 'originalProjectId' | 'serviceReference'>) {
  const client = await tx.query.clients.findFirst({ where: eq(clients.id, values.clientId) });
  const category = await tx.query.clientCategories.findFirst({ where: eq(clientCategories.id, values.categoryId) });
  return `${client?.name}; ${category?.name}; ${values.coverageReason ? COVERAGE_REASONS[values.coverageReason] : 'No coverage reason'}; original project ${values.originalProjectId?.slice(0, 8) ?? 'none'}; reference: ${values.serviceReference ?? 'none'}`;
}
async function notifyReview(tx: ServiceTx, job: Pick<ServiceJob, 'id' | 'coverageReviewerId'>) {
  const recipients = job.coverageReviewerId ? [{ id: job.coverageReviewerId }] : await tx.select({ id: users.id }).from(users).where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
  if (recipients.length) await tx.insert(notifications).values(recipients.map(user => ({ userId: user.id, jobId: job.id, message: 'A non-billable service ticket is awaiting coverage approval.' })));
}
async function coverageFields(tx: ServiceTx, form: FormData, user: Awaited<ReturnType<typeof actor>>) {
  const clientId = id(form, 'clientId')!;
  const categoryId = id(form, 'categoryId')!;
  await tx.execute(sql`select id from ${clientCategories} where id = ${categoryId} for share`);
  const category = await tx.query.clientCategories.findFirst({ where: and(eq(clientCategories.id, categoryId), eq(clientCategories.isActive, true), eq(clientCategories.isBillable, false)) });
  if (!category) throw new Error('Select an active non-billable Client Category');
  if (!await tx.query.clients.findFirst({ where: eq(clients.id, clientId) })) throw new Error('Select an existing client');
  const coverageReason = field(form, 'coverageReason') as CoverageReason;
  if (!Object.hasOwn(COVERAGE_REASONS, coverageReason)) throw new Error('Select a coverage reason');
  const originalProjectId = id(form, 'originalProjectId', true);
  const serviceReference = field(form, 'serviceReference') || null;
  if (serviceReference && serviceReference.length > 4000) throw new Error('Keep the coverage reference under 4,000 characters');
  if (coverageReason !== 'maintenance' && !originalProjectId && !serviceReference) throw new Error('Link an original project or enter a coverage reference');
  let coverageReviewerId: string | null = null;
  if (originalProjectId) {
    const visible = await listJobsForViewer(user);
    const project = visible.find(j => j.id === originalProjectId && j.workflow === 'project' && j.clientId === clientId);
    if (!project) throw new Error('Select an accessible original project belonging to this client');
    if (project.pmId) {
      const pm = await tx.query.users.findFirst({ where: and(eq(users.id, project.pmId), eq(users.role, 'project_manager'), eq(users.isActive, true)) });
      coverageReviewerId = pm?.id ?? null;
    }
  }
  return { clientId, categoryId, coverageReason, originalProjectId, serviceReference, coverageReviewerId };
}

export async function createServiceTicket(_state: JobFormState, form: FormData): Promise<JobFormState> {
  let jobId: string;
  try {
    const user = await actor();
    const notes = required(form, 'notes', 'Request description');
    const nonBillableReason = field(form, 'nonBillableReason');
    if (!nonBillableServiceDetails(nonBillableReason)) throw new Error('Select a valid service category and service');
    const contactEmail = field(form, 'contactEmail') || null;
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) throw new Error('Enter a valid contact email');
    jobId = await db.transaction(async tx => {
      const coverage = await coverageFields(tx, form, user);
      const isCip = field(form, 'isCip') === 'true';
      if (isCip && (!coverage.serviceReference || !['prior_agreement', 'included_ongoing'].includes(coverage.coverageReason))) throw new Error('CIP requires an agreement reference and contractual coverage reason');
      const [job] = await tx.insert(jobs).values({
        ...coverage, isCip, isBillable: false, workflow: 'service', serviceStatus: 'coverage_pending', status: 'intake',
        createdById: user.id, responsibleEmployeeId: user.id, nonBillableReason, notes,
        serviceLocation: field(form, 'serviceLocation') || null,
        contactName: field(form, 'contactName') || null, contactEmail, contactPhone: field(form, 'contactPhone') || null,
      }).returning();
      await activity(tx, job.id, user.id, 'submitted', 'Submitted for coverage approval.');
      await notifyReview(tx, job);
      return job.id;
    });
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to create ticket' }; }
  refresh(jobId);
  redirect(`/jobs/${jobId}/service`);
}

// All mutations serialize on the Job row: review, coverage edits, work logs,
// and completion cannot race each other or leave partially updated history.
async function change(jobId: string, form: FormData, work: (tx: ServiceTx, job: ServiceJob, user: Awaited<ReturnType<typeof actor>>, access: Awaited<ReturnType<typeof serviceAccess>>) => Promise<void>): Promise<JobFormState> {
  try {
    const user = await actor();
    await db.transaction(async tx => {
      const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
      if (!job || job.workflow !== 'service') throw new Error('Service ticket not found');
      const access = await serviceAccess(job, user, tx);
      if (!access.view) throw new Error('Forbidden');
      const expected = field(form, 'expectedStatus');
      if (expected && expected !== job.serviceStatus) throw new Error('The ticket changed. Refresh before trying again.');
      const version = field(form, 'expectedVersion');
      if (version && version !== job.updatedAt.toISOString()) throw new Error('The ticket changed. Refresh before trying again.');
      await work(tx, job, user, access);
      await tx.update(jobs).set({ updatedAt: new Date() }).where(eq(jobs.id, jobId));
    });
    refresh(jobId); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to update ticket' }; }
}

export async function updateServiceCoverage(jobId: string, _state: JobFormState, form: FormData) {
  return change(jobId, form, async (tx, job, user, access) => {
    if (!access.manager && !access.responsible) throw new Error('Forbidden');
    if (job.serviceStartedAt || !['coverage_pending', 'ready'].includes(job.serviceStatus!)) throw new Error('Coverage is locked after work starts');
    const values = await coverageFields(tx, form, user);
    if (job.isCip && (!values.serviceReference || !['prior_agreement', 'included_ongoing'].includes(values.coverageReason))) throw new Error('CIP requires an agreement reference and contractual coverage reason');
    await tx.update(jobs).set({ ...values, serviceStatus: 'coverage_pending', coverageApprovedAt: null, coverageApprovedById: null }).where(eq(jobs.id, jobId));
    await activity(tx, jobId, user.id, 'coverage_changed', `Coverage resubmitted.\nPrevious: ${await coverageSummary(tx, job)}.\nUpdated: ${await coverageSummary(tx, values)}.`);
    await notifyReview(tx, { id: jobId, coverageReviewerId: values.coverageReviewerId });
  });
}

export async function reviewServiceCoverage(jobId: string, _state: JobFormState, form: FormData) {
  return change(jobId, form, async (tx, job, user, access) => {
    if (!access.manager) throw new Error('Forbidden');
    if (job.serviceStatus !== 'coverage_pending') throw new Error('This ticket is no longer awaiting coverage approval');
    const approve = field(form, 'decision') === 'approve';
    if (!approve && field(form, 'decision') !== 'decline') throw new Error('Choose approve or decline');
    const note = approve ? field(form, 'note') : required(form, 'note', 'Decline explanation');
    if (approve && job.isCip && !await tx.query.cipAllowances.findFirst({ where: eq(cipAllowances.jobId, jobId) })) throw new Error('Set a CIP hours allowance before approving coverage');
    await tx.update(jobs).set(approve ? { serviceStatus: 'ready', coverageApprovedById: user.id, coverageApprovedAt: new Date() } : { serviceStatus: 'cancelled', status: 'cancelled', blockerNote: note }).where(eq(jobs.id, jobId));
    await activity(tx, jobId, user.id, approve ? 'coverage_approved' : 'coverage_declined', note || 'Coverage approved. Ready to start.');
    const recipients = Array.from(new Set([job.createdById, job.responsibleEmployeeId].filter((v): v is string => !!v)));
    if (recipients.length) await tx.insert(notifications).values(recipients.map(userId => ({ userId, jobId, message: approve ? 'Service coverage approved. You can start work.' : `Service coverage declined: ${note}` })));
  });
}

export async function updateServiceStatus(jobId: string, _state: JobFormState, form: FormData) {
  return change(jobId, form, async (tx, job, user, access) => {
    const target = field(form, 'status') as ServiceStatus;
    if (job.serviceStatus === 'completed') {
      if (!access.manager || target !== 'in_progress') throw new Error('Only the reviewing PM or an admin can reopen completed work');
      required(form, 'note', 'Reopening reason');
    } else {
      if (!access.manager && !access.responsible) throw new Error('Only the responsible employee or manager can change progress');
      const allowed: Record<string, string[]> = { coverage_pending: ['cancelled'], ready: ['in_progress', 'cancelled'], in_progress: ['waiting', 'completed', 'cancelled'], waiting: ['in_progress', 'cancelled'] };
      if (!allowed[job.serviceStatus!]?.includes(target)) throw new Error('Invalid service status transition');
    }
    if (target !== 'cancelled' && !job.coverageApprovedAt) throw new Error('Coverage must be approved before work starts');
    const note = ['waiting', 'completed', 'cancelled'].includes(target) ? required(form, 'note', 'Work summary or reason') : field(form, 'note');
    await tx.update(jobs).set({
      serviceStatus: target, status: target === 'completed' ? 'closed' : target === 'cancelled' ? 'cancelled' : 'in_progress',
      blockerNote: target === 'waiting' || target === 'cancelled' ? note : null,
      serviceStartedAt: target === 'in_progress' ? job.serviceStartedAt ?? new Date() : job.serviceStartedAt,
      serviceCompletedAt: target === 'completed' ? new Date() : null,
    }).where(eq(jobs.id, jobId));
    await activity(tx, jobId, user.id, 'status_changed', `${SERVICE_STATUSES[job.serviceStatus!]} → ${SERVICE_STATUSES[target]}${note ? `: ${note}` : ''}`);
  });
}

export async function addServiceNote(jobId: string, _state: JobFormState, form: FormData) {
  return change(jobId, form, async (tx, job, user, access) => {
    if (!access.contribute && job.createdById !== user.id) throw new Error('Forbidden');
    await activity(tx, jobId, user.id, 'note', required(form, 'note', 'Note'));
  });
}

export async function assignServiceTeam(jobId: string, _state: JobFormState, form: FormData) {
  return change(jobId, form, async (tx, job, user, access) => {
    if (!access.manager) throw new Error('Forbidden');
    const responsibleEmployeeId = id(form, 'responsibleEmployeeId')!;
    const teamIds = Array.from(new Set(form.getAll('teamId').map(String)));
    if (teamIds.some(value => !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))) throw new Error('Choose valid team members');
    const allIds = Array.from(new Set([responsibleEmployeeId, ...teamIds]));
    const staff = await tx.select({ id: users.id }).from(users).where(and(inArray(users.id, allIds), eq(users.isActive, true)));
    if (staff.length !== allIds.length) throw new Error('Choose active staff members');
    const oldTeam = await tx.select({ id: jobAssignments.userId }).from(jobAssignments).where(eq(jobAssignments.jobId, jobId));
    const people = await tx.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, [...allIds, ...oldTeam.map(m => m.id), ...(job.responsibleEmployeeId ? [job.responsibleEmployeeId] : [])]));
    const name = (id: string | null) => people.find(p => p.id === id)?.name ?? people.find(p => p.id === id)?.email ?? 'Unassigned';
    await tx.update(jobs).set({ responsibleEmployeeId }).where(eq(jobs.id, jobId));
    await tx.delete(jobAssignments).where(eq(jobAssignments.jobId, jobId));
    if (teamIds.length) await tx.insert(jobAssignments).values(teamIds.map(userId => ({ jobId, userId })));
    await activity(tx, jobId, user.id, 'assignment_changed', `Responsible: ${name(job.responsibleEmployeeId)} → ${name(responsibleEmployeeId)}. Team: ${oldTeam.map(m => name(m.id)).join(', ') || 'None'} → ${teamIds.map(name).join(', ') || 'None'}`);
    await tx.insert(notifications).values({ jobId, userId: responsibleEmployeeId, message: 'You are responsible for this service ticket.' });
  });
}

export async function saveServiceWork(jobId: string, _state: JobFormState, form: FormData) {
  return change(jobId, form, async (tx, job, user, access) => {
    if (!access.contribute) throw new Error('Forbidden');
    if (job.isCip && !field(form, 'expectedVersion')) throw new Error('Refresh the CIP job before recording work');
    if (!job.coverageApprovedAt || !['ready', 'in_progress', 'waiting'].includes(job.serviceStatus!)) throw new Error('Work records require approved coverage and an open ticket');
    const kind = field(form, 'kind');
    if (!['labor', 'material'].includes(kind)) throw new Error('Choose labor or material');
    const entryId = id(form, 'entryId', true);
    const workDate = field(form, 'workDate');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate) || !Number.isFinite(Date.parse(workDate)) || new Date(workDate).toISOString().slice(0, 10) !== workDate) throw new Error('Enter a valid work date');
    const description = required(form, 'description', 'Work description');
    const amount = field(form, kind === 'labor' ? 'hours' : 'quantity');
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || Number(amount) > (kind === 'labor' ? 24 : 9999999999.99)) throw new Error(kind === 'labor' ? 'Hours must be greater than zero and at most 24 per entry, with up to two decimals' : 'Enter a positive quantity with up to two decimals');
    const table = kind === 'labor' ? serviceLabor : serviceMaterials;
    const [old] = entryId ? await tx.select().from(table).where(and(eq(table.id, entryId), eq(table.jobId, jobId))) : [];
    if (entryId && !old) throw new Error('Work entry not found');
    if (old && old.actorId !== user.id && !access.manager) throw new Error('Only the entry author or manager can correct this record');
    const correction = old ? required(form, 'correction', 'Correction reason') : '';
    const common = { workDate, description, updatedAt: new Date() };
    if (kind === 'labor') {
      const values = { ...common, hours: amount };
      if (old) await tx.update(serviceLabor).set(values).where(eq(serviceLabor.id, old.id));
      else await tx.insert(serviceLabor).values({ ...values, jobId, actorId: user.id });
    } else {
      if (form.has('unitCost') && (!job.isCip || !access.manager)) throw new Error('Only the CIP manager can set material costs');
      let unitCost = old && 'unitCost' in old ? old.unitCost : null;
      if (job.isCip && access.manager && form.has('unitCost')) {
        const raw = field(form, 'unitCost');
        if (raw && (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) > 9999999999.99)) throw new Error('Enter a non-negative material unit cost with at most two decimal places');
        unitCost = raw ? Number(raw).toFixed(2) : null;
      }
      if (unitCost !== null) materialCostCents(amount, unitCost);
      const values = { ...common, quantity: amount, unit: required(form, 'unit', 'Unit'), unitCost };
      if (old) await tx.update(serviceMaterials).set(values).where(eq(serviceMaterials.id, old.id));
      else await tx.insert(serviceMaterials).values({ ...values, jobId, actorId: user.id });
      const previousCost = old && 'unitCost' in old ? old.unitCost : null;
      if (previousCost !== unitCost) await activity(tx, jobId, user.id, 'material_cost_changed', `${description}: unit cost ${previousCost ?? 'unknown'} → ${unitCost ?? 'unknown'}.${old ? ` Reason: ${correction}` : ''}`);
    }
    const previous = old ? `${old.description}; ${'hours' in old ? `${old.hours} hours` : `${old.quantity} ${old.unit}`}; ${old.workDate}` : '';
    await activity(tx, jobId, user.id, old ? 'work_corrected' : 'work_recorded', `${kind === 'labor' ? 'Labor' : 'Material'}: ${description}; ${amount} ${kind === 'labor' ? 'hours' : field(form, 'unit')}; ${workDate}.${old ? `\nCorrection: ${correction}.\nPrevious: ${previous}` : ''}`);
    // Recording actual work also locks coverage and advances Ready to In progress.
    if (!job.serviceStartedAt) await tx.update(jobs).set({ serviceStartedAt: new Date(), serviceStatus: 'in_progress', status: 'in_progress' }).where(eq(jobs.id, jobId));
    if (job.isCip && kind === 'labor') await notifyCipUsage(tx, job, user.id);
  });
}

export async function saveCipAllowance(jobId: string, _state: JobFormState, form: FormData) {
  return change(jobId, form, async (tx, job, user, access) => {
    if (!job.isCip || !access.manager) throw new Error('Only the CIP manager can change allowances');
    if (['completed', 'cancelled'].includes(job.serviceStatus!)) throw new Error('Reopen completed work before changing allowances');
    const periodId = id(form, 'periodId', true);
    const periods = await tx.select().from(cipAllowances).where(eq(cipAllowances.jobId, jobId));
    const old = periodId ? periods.find(p => p.id === periodId) : undefined;
    if (periodId && !old) throw new Error('Allowance not found');
    if (old && field(form, 'periodVersion') !== old.updatedAt.toISOString()) throw new Error('The allowance changed. Refresh before trying again.');
    const startsOn = old?.startsOn ?? field(form, 'startsOn');
    const endsOn = old?.endsOn ?? field(form, 'endsOn');
    if (!validWorkDate(startsOn) || !validWorkDate(endsOn) || startsOn > endsOn) throw new Error('Enter a valid allowance start and end date');
    if (periods.some(p => p.id !== periodId && startsOn <= p.endsOn && endsOn >= p.startsOn)) throw new Error('Allowance periods cannot overlap');
    const raw = field(form, 'hours');
    if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0 || Number(raw) > 999999.99) throw new Error('Allotted hours must be positive with at most two decimal places');
    const hours = Number(raw).toFixed(2);
    const reason = old ? required(form, 'reason', 'Allowance change reason') : field(form, 'reason');
    if (old) await tx.update(cipAllowances).set({ hours, updatedAt: new Date() }).where(eq(cipAllowances.id, old.id));
    else await tx.insert(cipAllowances).values({ jobId, startsOn, endsOn, hours, createdById: user.id });
    await activity(tx, jobId, user.id, 'cip_allowance_changed', `${startsOn} – ${endsOn}: ${old ? `${old.hours} → ` : ''}${hours} allotted hours.${reason ? ` Reason: ${reason}` : ''}`);
    await notifyCipUsage(tx, job, user.id);
  });
}
