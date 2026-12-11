import type { PoolClient } from 'pg';
import { versioned } from './helpers/worksheet';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
const session: {user: Record<string, unknown>} = {user:{}};
vi.mock('@/lib/auth', () => ({auth: vi.fn(async () => session)}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
import pool, {db} from '@/lib/db';
import {approvalRoute, clientCategories, clients, estimates, jobs, lineItems, notifications, proposals, stageRecords, users} from '@/lib/db/schema';
import {and, eq, inArray} from 'drizzle-orm';
import {configureApprovalRoute, approveEstimate, submitEstimateForReview} from '@/lib/actions/approvals';
import {setDiscount, setLineClientPrice, addLaborLine, updateLaborLine, deleteLaborLine, sendProposal} from '@/lib/actions/proposals';
import {addEstimateLine, updateEstimateLine, deleteEstimateLine} from '@/lib/actions/estimates';
import {completeStage, markStageNotApplicable} from '@/lib/actions/stages';
import {getReviewForJob} from '@/lib/approvals/queries';
import {getDashboardForViewer} from '@/lib/dashboard/queries';

let previousRoute: typeof approvalRoute.$inferSelect[] = [];
let adminId:string, pmId:string, categoryId:string, clientId:string, jobId:string, estimateId:string, lineId:string;
const reviewers:string[] = [];
const jobIds:string[] = [];
const asPm = () => {session.user = {id:pmId,role:'project_manager',isActive:true,isApprover:false};};
const asReviewer = (index:number) => {session.user = {id:reviewers[index],role:'general_manager',isActive:true,isApprover:true};};
const form = (fields:Record<string,string>) => {const data=new FormData(); for (const [key,value] of Object.entries(fields)) data.set(key,value); return data;};

async function fixture(billable = true) {
  const [job] = await db.insert(jobs).values({clientId,categoryId,pmId,status:'estimating'}).returning();
  jobIds.push(job.id);
  if (!billable) await db.update(clientCategories).set({isBillable:false}).where(eq(clientCategories.id,categoryId));
  const [estimate]=await db.insert(estimates).values({jobId:job.id}).returning();
  const [line]=await db.insert(lineItems).values({estimateId:estimate.id,kind:'material',description:'Approval test display',quantity:'1',wholesaleUnitCost:'500',clientUnitPrice:'750',position:0}).returning();
  await db.insert(proposals).values({jobId:job.id});
  return {jobId:job.id,estimateId:estimate.id,lineId:line.id};
}
let routeLock: PoolClient;
beforeAll(async () => {
  routeLock = await pool.connect();
  await routeLock.query('SELECT pg_advisory_lock(76421002)');
  previousRoute=await db.select().from(approvalRoute);
  [adminId]=(await db.insert(users).values({name:'Approval test Admin',email:'approval-chain-admin@test.local',role:'admin',isApprover:true}).returning()).map(u=>u.id);
  const [pm]=await db.insert(users).values({name:'Approval test PM',email:'approval-chain-pm@test.local',role:'project_manager'}).returning(); pmId=pm.id;
  for (const name of ['Oscar','Ricardo','Tim','Ganim']) {
    const [reviewer]=await db.insert(users).values({name:`Approval test ${name}`,email:`approval-chain-${name}@test.local`,role:'general_manager',isApprover:true}).returning();
    reviewers.push(reviewer.id);
  }
  const [category]=await db.insert(clientCategories).values({name:'Approval chain fixture',isBillable:true}).returning(); categoryId=category.id;
  const [client]=await db.insert(clients).values({name:'Approval chain fixture'}).returning(); clientId=client.id;
  ({jobId,estimateId,lineId}=await fixture());
});
afterAll(async () => {
  if (jobIds.length) await db.delete(jobs).where(inArray(jobs.id,jobIds));
  await db.transaction(async tx => {
    await tx.delete(approvalRoute);
    if(previousRoute.length) await tx.insert(approvalRoute).values(previousRoute);
  });
  if(clientId) await db.delete(clients).where(eq(clients.id,clientId));
  if(categoryId) await db.delete(clientCategories).where(eq(clientCategories.id,categoryId));
  if(pmId) await db.delete(users).where(inArray(users.id,[adminId,pmId,...reviewers]));
  await routeLock.query('SELECT pg_advisory_unlock(76421002)'); routeLock.release();
  await pool.end();
});
describe('Sequential approval chain', () => {
  it('does not allow approval before submission or sending from an unapproved draft', async () => {
    asReviewer(0); await expect(approveEstimate(jobId, await versioned(jobId))).rejects.toThrow(/Submit.*four-step/i);
    asPm(); await expect(sendProposal(jobId)).rejects.toThrow(/must be approved/i);
  });
  it('requires an Admin and four distinct active Approvers to configure the fixed slots', async () => {
    const data=form(Object.fromEntries(reviewers.map((id,i)=>[`reviewer${i}`,id])));
    asPm(); expect(await configureApprovalRoute({},data)).toEqual({error:'Forbidden'});
    session.user={id:adminId,role:'admin',isActive:true};
    data.set('reviewer3',reviewers[0]);
    expect(await configureApprovalRoute({},data)).toMatchObject({error:expect.stringMatching(/four different/i)});
    data.set('reviewer3',reviewers[3]);
    await db.update(users).set({isActive:false}).where(eq(users.id,reviewers[2]));
    expect(await configureApprovalRoute({},data)).toMatchObject({error:expect.stringMatching(/active/i)});
    await db.update(users).set({isActive:true}).where(eq(users.id,reviewers[2]));
    expect(await configureApprovalRoute({},data)).toEqual({});
  });
  it('rejects an unrelated PM and requires both documents', async () => {
    session.user={id:reviewers[0],role:'project_manager',isActive:true};
    await expect(submitEstimateForReview(jobId, await versioned(jobId))).rejects.toThrow('Forbidden');
    const blank=await fixture();
    await db.delete(proposals).where(eq(proposals.jobId,blank.jobId));
    asPm(); await expect(submitEstimateForReview(blank.jobId, await versioned(blank.jobId))).resolves.toBeUndefined();
  });
  it('snapshots all four reviewers and only notifies Oscar, ignoring forged form assignments', async () => {
    asPm(); await submitEstimateForReview(jobId, await versioned(jobId, form({approverId:pmId,reviewer0:pmId})));
    const review=(await getReviewForJob(jobId))!;
    expect(review.steps.map(step=>step.reviewerId)).toEqual(reviewers);
    expect(review.current?.reviewerId).toBe(reviewers[0]);
    expect(review.fullyApproved).toBe(false);
    expect((await db.select().from(notifications).where(eq(notifications.jobId,jobId))).map(note=>note.userId)).toEqual([reviewers[0]]);
    await expect(submitEstimateForReview(jobId, await versioned(jobId))).rejects.toThrow(/already been submitted/i);
  });
  it('locks all pricing mutation paths and rejects approval-stage bypasses', async () => {
    asPm(); const data=form({description:'Changed',quantity:'3',clientUnitPrice:'10',wholesaleUnitCost:'10',discountType:'amount',discountValue:'10'});
    for(const attempt of [
      async ()=>setDiscount(jobId, await versioned(jobId, data)), async ()=>setLineClientPrice(lineId,jobId, await versioned(jobId, data)),
      async ()=>addLaborLine(estimateId,jobId, await versioned(jobId, data)), async ()=>updateLaborLine(lineId,jobId, await versioned(jobId, data)), async ()=>deleteLaborLine(lineId,jobId, await versioned(jobId)),
      async ()=>addEstimateLine(estimateId,jobId, await versioned(jobId, data)), async ()=>updateEstimateLine(lineId,jobId, await versioned(jobId, data)), async ()=>deleteEstimateLine(lineId,jobId, await versioned(jobId)),
    ]) await expect(attempt()).rejects.toThrow(/locked/i);
    await expect(completeStage(jobId,'management_review_approval',data)).rejects.toThrow(/four-step/i);
    await expect(markStageNotApplicable(jobId,'management_review_approval',data)).rejects.toThrow(/four-step/i);
  });
  it('rejects out-of-order reviewers, inactive accounts, and an Admin override', async () => {
    asReviewer(3); await expect(approveEstimate(jobId, await versioned(jobId))).rejects.toThrow(/Waiting for Oscar/i);
    session.user={id:adminId,role:'admin',isActive:true,isApprover:true};
    await expect(approveEstimate(jobId, await versioned(jobId))).rejects.toThrow(/only the current reviewer/i);
    asReviewer(0);
    await db.update(users).set({isActive:false}).where(eq(users.id,reviewers[0]));
    try { await expect(approveEstimate(jobId, await versioned(jobId))).rejects.toThrow(/Forbidden|inactive/i); }
    finally { await db.update(users).set({isActive:true}).where(eq(users.id,reviewers[0])); }
  });
  it('approves Oscar exactly once even with concurrent requests, then notifies Ricardo', async () => {
    asReviewer(0);
    const result=await Promise.allSettled([approveEstimate(jobId, await versioned(jobId)),approveEstimate(jobId, await versioned(jobId))]);
    expect(result.filter(item=>item.status==='fulfilled')).toHaveLength(1);
    const review=(await getReviewForJob(jobId))!;
    expect(review.steps.filter(step=>step.approvedAt)).toHaveLength(1);
    expect(review.current?.reviewerId).toBe(reviewers[1]);
    expect(review.estimate!.approvedAt).toBeNull();
    expect(review.job.status).toBe('pending_approval');
    expect(await db.select().from(stageRecords).where(eq(stageRecords.jobId,jobId))).toHaveLength(0);
    expect(await db.select().from(notifications).where(and(eq(notifications.jobId,jobId),eq(notifications.userId,reviewers[1])))).toHaveLength(1);
  });
  it('only puts the job in the current reviewer’s action queue', async () => {
    const viewer={role:'general_manager' as const,isApprover:true,isFinance:false};
    expect((await getDashboardForViewer({...viewer,id:reviewers[0]})).queues.pendingApproval!.some(job=>job.id===jobId)).toBe(false);
    expect((await getDashboardForViewer({...viewer,id:reviewers[1]})).queues.pendingApproval!.some(job=>job.id===jobId)).toBe(true);
  });
  it('advances Ricardo and Tim but keeps sending blocked until Ganim approves', async () => {
    for (const index of [1,2]) {
      asReviewer(index); await approveEstimate(jobId, await versioned(jobId));
      asPm(); await expect(sendProposal(jobId)).rejects.toThrow(/must be approved/i);
    }
    asReviewer(3); await approveEstimate(jobId, await versioned(jobId));
    const review=(await getReviewForJob(jobId))!;
    expect(review.fullyApproved).toBe(true);
    expect(review.estimate!.approvedById).toBe(reviewers[3]);
    expect(review.job.status).toBe('approved');
    expect(await db.select().from(stageRecords).where(eq(stageRecords.jobId,jobId))).toHaveLength(3);
    await expect(approveEstimate(jobId, await versioned(jobId))).rejects.toThrow(/already approved/i);
    asPm(); await sendProposal(jobId);
    expect((await db.query.proposals.findFirst({where:eq(proposals.jobId,jobId)}))!.status).toBe('sent');
  });
  it('does not treat a legacy single approval as four approvals', async () => {
    const legacy=await fixture();
    await db.update(estimates).set({approvedAt:new Date(),approvedById:reviewers[0]}).where(eq(estimates.id,legacy.estimateId));
    asPm(); await expect(sendProposal(legacy.jobId)).rejects.toThrow(/Oscar, Ricardo, Tim, and Ganim/i);
    await submitEstimateForReview(legacy.jobId, await versioned(legacy.jobId));
    expect((await getReviewForJob(legacy.jobId))!.fullyApproved).toBe(false);
  });
  it('applies the chain to non-billable jobs too', async () => {
    const nonbillable=await fixture(false);
    asPm(); await submitEstimateForReview(nonbillable.jobId, await versioned(nonbillable.jobId));
    expect((await getReviewForJob(nonbillable.jobId))!.steps).toHaveLength(4);
  });
  it('keeps an in-flight route intact when Admin config changes', async () => {
    const data=form(Object.fromEntries([...reviewers].reverse().map((id,i)=>[`reviewer${i}`,id])));
    session.user={id:adminId,role:'admin',isActive:true};
    expect(await configureApprovalRoute({},data)).toEqual({});
    expect((await getReviewForJob(jobId))!.steps.map(step=>step.reviewerId)).toEqual(reviewers);
  });
});
