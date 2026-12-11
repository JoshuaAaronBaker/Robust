import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableName, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

const mocks = vi.hoisted(() => ({ findJob: vi.fn(), auth: vi.fn(), transaction: vi.fn(), redirect: vi.fn(), revalidate: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/db', () => ({ db: { transaction: mocks.transaction, query: { jobs: { findFirst: mocks.findJob }, users: { findFirst: async () => (await mocks.auth())?.user } } } }));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));

import { assignProjectManager, updateJobTypes } from '@/lib/actions/jobs';
import { createEstimate } from '@/lib/actions/estimates';

const JOB = '00000000-0000-4000-8000-000000000001';
const CLIENT = '00000000-0000-4000-8000-000000000002';
const CATEGORY = '00000000-0000-4000-8000-000000000003';
const VP = '00000000-0000-4000-8000-000000000004';
const PM = '00000000-0000-4000-8000-000000000005';
const TYPE = '00000000-0000-4000-8000-000000000006';
const OTHER = '00000000-0000-4000-8000-000000000007';

function makeTransaction() {
  const writes: { table: string; value: unknown }[] = [];
  const updated = vi.fn().mockResolvedValue([{ id: JOB }]);
  const updateWhere = vi.fn((condition: SQL) => ({ returning: updated, condition }));
  const updateSet = vi.fn(() => ({ where: updateWhere }));
  return {
    writes, updated, updateWhere, updateSet,
    execute: vi.fn().mockResolvedValue([]),
    query: {
      jobs: { findFirst: vi.fn().mockResolvedValue({ id: JOB, vpId: VP, pmId: null, status: 'intake', projectTypeId: null, productionTypeId: null }) },
      users: { findFirst: vi.fn().mockResolvedValue({ id: PM }) },
      clients: { findFirst: vi.fn().mockResolvedValue({ id: CLIENT }) },
      clientCategories: { findFirst: vi.fn().mockResolvedValue({ id: CATEGORY, isBillable: true }) },
      projectTypes: { findFirst: vi.fn().mockResolvedValue({ id: TYPE }) },
      productionTypes: { findFirst: vi.fn().mockResolvedValue(undefined) },
      stageRecords: { findFirst: vi.fn().mockResolvedValue(undefined) },
      estimates: { findFirst: vi.fn().mockResolvedValue(undefined) },
    },
    insert: (table: Parameters<typeof getTableName>[0]) => ({
      values: (value: unknown) => {
        writes.push({ table: getTableName(table), value });
        return { returning: vi.fn().mockResolvedValue([{ id: getTableName(table) === 'clients' ? CLIENT : JOB }]) };
      },
    }),
    update: vi.fn(() => ({ set: updateSet })),
  };
}

let tx: ReturnType<typeof makeTransaction>;
function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}
function actAs(id: string, role = 'employee', isActive = true) {
  mocks.auth.mockResolvedValue({ user: { id, role, isActive } });
}

beforeEach(() => {
  vi.clearAllMocks();
  tx = makeTransaction();
  mocks.findJob.mockImplementation(() => tx.query.jobs.findFirst());
  mocks.transaction.mockImplementation(async (callback) => callback(tx));
  mocks.redirect.mockImplementation((path) => { throw new Error(`REDIRECT ${path}`); });
  actAs(VP, 'admin');
});

describe('Incoming Job and VP selection', () => {
  it('lets the selected VP assign an active PM, records the stage, and notifies the PM', async () => {
    actAs(VP);
    expect(await assignProjectManager(JOB, {}, form({ pmId: PM }))).toEqual({});
    expect(tx.updateSet).toHaveBeenCalledWith(expect.objectContaining({ pmId: PM }));
    const lookup = tx.query.users.findFirst.mock.calls[0][0];
    const query = new PgDialect().sqlToQuery(lookup.where);
    expect(query.params).toEqual([PM, 'project_manager', true]);
    expect(tx.writes.find((write) => write.table === 'stage_records')?.value).toMatchObject({ jobId: JOB, stageKey: 'select_pm', completedById: VP });
    expect(tx.writes.find((write) => write.table === 'notifications')?.value).toMatchObject({ jobId: JOB, userId: PM });
  });

  it.each(['admin', 'project_manager', 'employee'])('forbids a different user even with the %s role', async (role) => {
    actAs(OTHER, role);
    await expect(assignProjectManager(JOB, {}, form({ pmId: PM }))).rejects.toThrow('Forbidden');
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.writes).toHaveLength(0);
  });

  it('rejects a selected user who is inactive or does not have the PM role', async () => {
    tx.query.users.findFirst.mockResolvedValue(undefined);
    expect(await assignProjectManager(JOB, {}, form({ pmId: PM }))).toEqual({ error: 'Select an active Project Manager' });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('prevents replacing a PM who has already been selected', async () => {
    tx.query.jobs.findFirst.mockResolvedValue({ id: JOB, vpId: VP, pmId: OTHER, status: 'intake' });
    expect(await assignProjectManager(JOB, {}, form({ pmId: PM }))).toEqual({ error: 'This Job is no longer awaiting PM selection' });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('rejects a job that has moved beyond intake', async () => {
    tx.query.jobs.findFirst.mockResolvedValue({ id: JOB, vpId: VP, pmId: null, status: 'cancelled' });
    expect(await assignProjectManager(JOB, {}, form({ pmId: PM }))).toEqual({ error: 'This Job is no longer awaiting PM selection' });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('handles another selection winning the race without duplicate stamps or notifications', async () => {
    tx.updated.mockResolvedValue([]);
    expect(await assignProjectManager(JOB, {}, form({ pmId: PM }))).toEqual({ error: 'This Job has already changed. Refresh to see its current assignment.' });
    const condition = new PgDialect().sqlToQuery(tx.updateWhere.mock.calls[0][0]);
    expect(condition.sql).toContain('"jobs"."pm_id" is null');
    expect(condition.params).toEqual([JOB, VP, 'intake']);
    expect(tx.writes).toHaveLength(0);
  });

  it('forbids an unassigned PM from creating a worksheet before VP selection', async () => {
    actAs(OTHER, 'project_manager');
    await expect(createEstimate(JOB, new FormData())).rejects.toThrow('Forbidden');
    expect(tx.writes).toHaveLength(0);
    expect(tx.update).not.toHaveBeenCalled();
  });
});

describe('Assessment types', () => {
  it('lets the assigned PM select a Project Type after intake', async () => {
    actAs(PM, 'project_manager');
    tx.query.jobs.findFirst.mockResolvedValue({ id: JOB, vpId: VP, pmId: PM, status: 'estimating', projectTypeId: null, productionTypeId: null });
    expect(await updateJobTypes(JOB, {}, form({ projectTypeId: TYPE }))).toEqual({});
    expect(tx.updateSet).toHaveBeenCalledWith(expect.objectContaining({ projectTypeId: TYPE, productionTypeId: null }));
  });

  it('forbids an unrelated PM', async () => {
    actAs(OTHER, 'project_manager');
    await expect(updateJobTypes(JOB, {}, form({ projectTypeId: TYPE }))).rejects.toThrow('Forbidden');
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('does not change types after approval', async () => {
    tx.query.jobs.findFirst.mockResolvedValue({ id: JOB, vpId: VP, pmId: PM, status: 'approved' });
    expect(await updateJobTypes(JOB, {}, form({ projectTypeId: TYPE }))).toEqual({ error: 'Types can only be updated during assessment and estimating' });
    expect(tx.update).not.toHaveBeenCalled();
  });
});
