import { versioned } from './helpers/worksheet';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
const session = { user: {} as Record<string, unknown> };
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
import pool, { db } from '@/lib/db';
import { users, clients, clientCategories, jobs, estimates, proposals, lineItems, estimateApprovals, billingInvoices, billingPayments, outgoingMessages, reviewRevisions, proposalSnapshots, jobActivity } from '@/lib/db/schema';
import { asc, eq, inArray } from 'drizzle-orm';
import { requireJobAccess } from '@/lib/access/jobs';
import { createEstimate, updateEstimateLine } from '@/lib/actions/estimates';
import { sendProposal, saveProposalContent } from '@/lib/actions/proposals';
import { PROPOSAL_SECTIONS, parseProposalContent } from '@/lib/proposals/content';
import { renderProposalPdf } from '@/lib/proposals/proposal-pdf';
import { issueInvoice, recordPayment, reversePayment, voidInvoice, sendInvoice } from '@/lib/actions/billing';
import { updateProjectWork } from '@/lib/actions/project-work';
import { getBilling } from '@/lib/billing/queries';
import { requestReviewChanges, submitEstimateForReview } from '@/lib/actions/approvals';
import { saveWorksheetNotes } from '@/lib/actions/job-workflow';
import { getProposalForJob } from '@/lib/proposals/queries';
import { setMailerForTests } from '@/lib/email/mailer';
import { readDocument, validateDocument } from '@/lib/storage/documents';
import { projectPhase, jobProgress } from '@/lib/jobs/workflow';
import { updateClientCategory } from '@/lib/actions/config';

let admin: string, pm: string, stranger: string, reviewer: string, client: string, category: string;
const allJobs: string[] = [];
const form = (values: Record<string,string>) => { const f=new FormData(); for (const [k,v] of Object.entries(values)) f.set(k,v); return f; };
const as = (id: string, role: string, flags = {}) => { session.user={ id, role, isActive:true, isApprover:false, isFinance:false, ...flags }; };
async function job(status: 'estimating'|'pending_approval'|'approved'='approved') {
  const [j] = await db.insert(jobs).values({ clientId:client,categoryId:category,pmId:pm,status,clientPoRequired:false,contactEmail:'client@example.test' }).returning(); allJobs.push(j.id);
  const [e] = await db.insert(estimates).values({jobId:j.id,approvedAt:status==='approved'?new Date():null,laborDiscountType:'percent',laborDiscountValue:'20',taxAmount:'10',shippingAmount:'5'}).returning();
  await db.insert(lineItems).values([{estimateId:e.id,kind:'material',description:'Display',quantity:'1',clientUnitPrice:'100',wholesaleUnitCost:'50'},{estimateId:e.id,kind:'labor',description:'Install',quantity:'2',clientUnitPrice:'50'}]);
  await db.insert(proposals).values({jobId:j.id,discountType:'percent',discountValue:'10'});
  if (status!=='estimating') await db.insert(estimateApprovals).values([admin,pm,reviewer,stranger].map((reviewerId,position)=>({estimateId:e.id,reviewerId,position,approvedAt:status==='approved'||position<2?new Date():null})));
  return {j,e};
}
beforeAll(async()=>{
  const rows=await db.insert(users).values(['admin','pm','stranger','reviewer'].map((n,i)=>({email:`pilot-${n}-${randomUUID()}@test.local`,name:n,role:(i===0?'admin':i===1||i===2?'project_manager':'employee') as 'admin'|'project_manager'|'employee',isApprover:true}))).returning();
  [admin,pm,stranger,reviewer]=rows.map(r=>r.id);
  const [c]=await db.insert(clients).values({name:'Pilot integration'}).returning();client=c.id;
  const [cat]=await db.insert(clientCategories).values({name:'Pilot billing',isBillable:true}).returning();category=cat.id;
});
afterAll(async()=>{
  setMailerForTests(null);
  for(const id of allJobs) await db.delete(jobs).where(eq(jobs.id,id));
  await db.delete(clients).where(eq(clients.id,client));await db.delete(clientCategories).where(eq(clientCategories.id,category));
  await db.delete(users).where(inArray(users.id,[admin,pm,stranger,reviewer]));await pool.end();
});
describe('Pilot business safeguards',()=>{
  it('denies unrelated PM access and disabled-user edits',async()=>{
    const {j,e}=await job('estimating');as(stranger,'project_manager');
    await expect(requireJobAccess(j.id)).rejects.toThrow('Forbidden');
    const line=await db.query.lineItems.findFirst({where:eq(lineItems.estimateId,e.id)});
    await expect(updateEstimateLine(line!.id,j.id, await versioned(j.id, form({description:'Changed',quantity:'1',wholesaleUnitCost:'1'})))).rejects.toThrow('Forbidden');
    as(pm,'project_manager',{isActive:false});await expect(requireJobAccess(j.id,'edit')).rejects.toThrow('Forbidden');
  });
  it('rejects stale worksheet forms and preserves the successful edit',async()=>{
    const {j,e}=await job('estimating');as(pm,'project_manager');
    const first=await versioned(j.id,form({notes:'First editor'}));
    const stale=await versioned(j.id,form({notes:'Stale editor'}));
    expect(await saveWorksheetNotes(j.id,{},first)).toEqual({});
    expect((await saveWorksheetNotes(j.id,{},stale)).error).toMatch(/worksheet changed/);
    expect((await db.query.estimates.findFirst({where:eq(estimates.id,e.id)}))?.notes).toBe('First editor');
  });
  it('cannot revive a cancelled project through worksheet or proposal actions',async()=>{
    const {j}=await job();as(admin,'admin');
    await db.update(jobs).set({status:'cancelled'}).where(eq(jobs.id,j.id));
    await expect(createEstimate(j.id,new FormData())).rejects.toThrow(/not open/);
    await expect(sendProposal(j.id)).rejects.toThrow(/closed/);
  });
  it('does not retroactively change a used category to non-billable',async()=>{
    await job();as(admin,'admin');await expect(updateClientCategory(category,form({name:'Changed'}))).rejects.toThrow(/existing jobs/);
  });
  it('resumes wording changes at the requester and restarts scope changes',async()=>{
    const {j,e}=await job('pending_approval');as(reviewer,'employee',{isApprover:true});
    expect(await requestReviewChanges(j.id,{}, await versioned(j.id, form({reason:'Clarify wording'})))).toEqual({});
    as(pm,'project_manager');expect(await saveWorksheetNotes(j.id,{}, await versioned(j.id, form({notes:'Clarified explanation'})))).toEqual({});
    await submitEstimateForReview(j.id, await versioned(j.id));
    let steps=await db.select().from(estimateApprovals).where(eq(estimateApprovals.estimateId,e.id));expect(steps.filter(s=>s.approvedAt)).toHaveLength(2);
    as(reviewer,'employee',{isApprover:true});expect(await requestReviewChanges(j.id,{}, await versioned(j.id, form({reason:'Change quantity'})))).toEqual({});
    as(pm,'project_manager');const line=await db.query.lineItems.findFirst({where:eq(lineItems.estimateId,e.id)});
    await updateEstimateLine(line!.id,j.id, await versioned(j.id, form({description:line!.description,quantity:'3',wholesaleUnitCost:'50',clientUnitPrice:'100'})));await submitEstimateForReview(j.id, await versioned(j.id));
    steps=await db.select().from(estimateApprovals).where(eq(estimateApprovals.estimateId,e.id));expect(steps.every(s=>!s.approvedAt)).toBe(true);
    const history=await db.select().from(reviewRevisions).where(eq(reviewRevisions.jobId,j.id)).orderBy(asc(reviewRevisions.createdAt));expect(history).toHaveLength(2);expect(history.map(h=>h.restartRequired)).toEqual([false,true]);
  });
  it('saves proposal scope with assignment checks, validation, history, and stale-edit protection',async()=>{
    const {j,e}=await job('estimating');
    const contentForm=()=>form(Object.fromEntries([['title','Training Room AV System'],...PROPOSAL_SECTIONS.map(s=>[s.key,s.key==='projectScope'?'Install and commission the room.':''])]));
    as(stranger,'project_manager');expect((await saveProposalContent(j.id,{},await versioned(j.id,contentForm()))).error).toMatch(/Forbidden/);
    as(pm,'project_manager');
    const stale=await versioned(j.id,contentForm());
    expect(await saveProposalContent(j.id,{},await versioned(j.id,contentForm()))).toEqual({});
    expect((await getProposalForJob(j.id))?.content).toEqual({title:'Training Room AV System',projectScope:'Install and commission the room.'});
    expect((await saveProposalContent(j.id,{},stale)).error).toMatch(/changed/);
    const history=await db.query.jobActivity.findFirst({where:eq(jobActivity.jobId,j.id)});
    expect(JSON.parse(history!.detail).after.proposalContent.projectScope).toBe('Install and commission the room.');
    const incomplete=contentForm();incomplete.delete('timeline');
    expect((await saveProposalContent(j.id,{},await versioned(j.id,incomplete))).error).toMatch(/incomplete/);
    const long=contentForm();long.set('projectScope','x'.repeat(8001));
    expect((await saveProposalContent(j.id,{},await versioned(j.id,long))).error).toMatch(/8,000/);
    as(pm,'project_manager',{isActive:false});expect((await saveProposalContent(j.id,{},await versioned(j.id,contentForm()))).error).toMatch(/Forbidden/);
    as(pm,'project_manager');await db.update(proposals).set({status:'sent'}).where(eq(proposals.jobId,j.id));
    expect((await saveProposalContent(j.id,{},await versioned(j.id,contentForm()))).error).toMatch(/unreleased/);
    await db.update(proposals).set({status:'draft'}).where(eq(proposals.jobId,j.id));
    await db.update(jobs).set({status:'cancelled'}).where(eq(jobs.id,j.id));
    expect((await saveProposalContent(j.id,{},await versioned(j.id,contentForm()))).error).toMatch(/locked/);
    expect((await db.query.estimates.findFirst({where:eq(estimates.id,e.id)}))?.approvedAt).toBeNull();
  });
  it('restarts all approvals after a scope correction and freezes the combined document on release',async()=>{
    const {j,e}=await job('pending_approval');
    const contentForm=()=>form(Object.fromEntries([['title','Training Room AV System'],...PROPOSAL_SECTIONS.map(s=>[s.key,s.key==='laborScope'?'Programming, commissioning, and staff training.':''])]));
    as(pm,'project_manager');expect((await saveProposalContent(j.id,{},await versioned(j.id,contentForm()))).error).toMatch(/locked/);
    as(reviewer,'employee',{isApprover:true});expect(await requestReviewChanges(j.id,{},await versioned(j.id,form({reason:'Include training in labor scope'})))).toEqual({});
    as(pm,'project_manager');expect(await saveProposalContent(j.id,{},await versioned(j.id,contentForm()))).toEqual({});
    await submitEstimateForReview(j.id,await versioned(j.id));
    expect((await db.select().from(estimateApprovals).where(eq(estimateApprovals.estimateId,e.id))).every(s=>!s.approvedAt)).toBe(true);
    const revision=await db.query.reviewRevisions.findFirst({where:eq(reviewRevisions.jobId,j.id)});expect(revision?.restartRequired).toBe(true);
    // Complete the review fixture, then exercise the actual release and immutable download.
    await db.update(estimateApprovals).set({approvedAt:new Date()}).where(eq(estimateApprovals.estimateId,e.id));
    await db.update(estimates).set({approvedAt:new Date()}).where(eq(estimates.id,e.id));
    await db.update(jobs).set({status:'approved'}).where(eq(jobs.id,j.id));
    await sendProposal(j.id);
    const snapshot=await db.query.proposalSnapshots.findFirst({where:eq(proposalSnapshots.jobId,j.id)});
    expect(snapshot!.payload.content).toEqual(parseProposalContent(contentForm()));expect(snapshot!.totalCents).toBe(17700);
    const bytes=(await readDocument(snapshot!.documentId)).bytes;
    expect(bytes.subarray(0,5).toString()).toBe('%PDF-');
    expect((await saveProposalContent(j.id,{},await versioned(j.id,contentForm()))).error).toMatch(/locked/);
    await db.update(proposals).set({content:{title:'Later database value'}}).where(eq(proposals.jobId,j.id));
    await sendProposal(j.id);
    expect((await readDocument(snapshot!.documentId)).bytes.equals(bytes)).toBe(true);
    expect((await db.query.proposalSnapshots.findFirst({where:eq(proposalSnapshots.jobId,j.id)}))!.payload.content).toEqual(parseProposalContent(contentForm()));
  });
  it('renders a complete proposal with scope, pricing, both discounts, and acceptance',async()=>{
    const {j}=await job('estimating');as(pm,'project_manager');
    const values={title:'Training Room AV System',projectScope:'Assess the room, design the AV system, and install and commission the approved equipment.',introduction:'An integrated training and presentation room for local and remote participants.',overview:'Audio, video, and room controls are combined in a single system.',objectives:'Support clear speech and presentations.\nProvide consistent controls for staff.',audio:'Ceiling microphones and speakers with DSP.',video:'Network video routing for laptops and room cameras.',control:'Touchscreen controls for source selection and volume.',conferencing:'Integration with the client’s approved conferencing platform.',connectivity:'Client-provided network connections and approved VLAN configuration.',laborScope:'Design, installation, integration, programming, testing, and staff training.',timeline:'Design approval: before procurement.\nEquipment delivery: confirm lead times after Client PO.\nInstallation: scheduled after site readiness.',supportWarranty:'Manufacturer warranty applies to equipment. Ongoing support is subject to a separately agreed service agreement.',conclusion:'A consistent training room experience with room for future expansion.',clientResponsibilities:'Provide power, network access, and access to the installation area.',disclaimers:'Confirm site conditions and equipment availability before scheduling.',exclusions:'Electrical work and construction are excluded.',deliverablesTraining:'Equipment documentation, configuration files, and a staff training session.'};
    expect(await saveProposalContent(j.id,{},await versioned(j.id,form(values)))).toEqual({});
    const proposal=(await getProposalForJob(j.id))!;
    const pdf=await renderProposalPdf(proposal);expect(pdf.length).toBeGreaterThan(5000);
    if(process.env.COMBINED_PROPOSAL_PREVIEW){const {writeFile}=await import('node:fs/promises');await writeFile(process.env.COMBINED_PROPOSAL_PREVIEW,pdf);}
    // Historical released payloads have no content field and must still render.
    const legacy={...proposal};delete (legacy as {content?:unknown}).content;
    expect((await renderProposalPdf(legacy)).subarray(0,5).toString()).toBe('%PDF-');
  });
  it('issues progress/final invoices, rejects overbilling, preserves PDFs, and reverses receipts',async()=>{
    const {j}=await job();as(pm,'project_manager');await sendProposal(j.id);
    await db.update(proposals).set({status:'signed',signedDocumentUrl:'/documents/test'}).where(eq(proposals.jobId,j.id));await db.update(jobs).set({status:'in_progress'}).where(eq(jobs.id,j.id));
    as(admin,'admin');const due='2099-01-01';const key=randomUUID();
    const attempt=()=>issueInvoice(j.id,{},form({requestKey:key,kind:'progress',amount:'50',dueDate:due}));
    const results=await Promise.all([attempt(),attempt()]);expect(results).toEqual([{},{}]);
    let balance=await getBilling(j.id);expect(balance.totalCents).toBe(17700);expect(balance.invoices).toHaveLength(1);expect(balance.uninvoicedCents).toBe(12700);
    expect((await issueInvoice(j.id,{},form({requestKey:randomUUID(),kind:'progress',amount:'200',dueDate:due}))).error).toMatch(/remaining/);
    expect((await issueInvoice(j.id,{},form({requestKey:randomUUID(),kind:'final',dueDate:due}))).error).toMatch(/Complete/);
    const invoice=balance.invoices[0];const original=(await readDocument(invoice.documentId)).bytes;
    const today=new Date().toISOString().slice(0,10);
    expect(await recordPayment(j.id,invoice.id,{},form({requestKey:randomUUID(),amount:'30',receivedDate:today,reference:'Bank 123'}))).toEqual({});
    expect((await recordPayment(j.id,invoice.id,{},form({requestKey:randomUUID(),amount:'30',receivedDate:today,reference:'Duplicate'}))).error).toMatch(/exceeds/);
    const receipt=await db.query.billingPayments.findFirst({where:eq(billingPayments.invoiceId,invoice.id)});
    expect((await voidInvoice(j.id,invoice.id,{},form({reason:'Correction'}))).error).toMatch(/Reverse/);
    expect(await reversePayment(j.id,receipt!.id,{},form({requestKey:randomUUID(),reason:'Wrong receipt'}))).toEqual({});
    expect(await voidInvoice(j.id,invoice.id,{},form({reason:'Replace invoice'}))).toEqual({});
    expect((await readDocument(invoice.documentId)).bytes.equals(original)).toBe(true);
    const latest=await db.query.jobs.findFirst({where:eq(jobs.id,j.id)});as(pm,'project_manager');expect(await updateProjectWork(j.id,{},form({version:latest!.updatedAt.toISOString(),action:'complete',note:'Installed and tested'}))).toEqual({});
    as(admin,'admin');expect(await issueInvoice(j.id,{},form({requestKey:randomUUID(),kind:'final',dueDate:due}))).toEqual({});
    balance=await getBilling(j.id);const final=balance.invoices.find(i=>!i.voidedAt)!;expect(final.amountCents).toBe(17700);
    expect(await recordPayment(j.id,final.id,{},form({requestKey:randomUUID(),amount:'177',receivedDate:today,reference:'Bank 124'}))).toEqual({});
    expect((await db.query.jobs.findFirst({where:eq(jobs.id,j.id)}))?.status).toBe('closed');
    const saved=await db.query.billingInvoices.findFirst({where:eq(billingInvoices.id,final.id)});expect(saved?.documentId).toBe(final.documentId);
    if(process.env.PILOT_PDF_PREVIEW) { const {writeFile}=await import('node:fs/promises');await writeFile(process.env.PILOT_PDF_PREVIEW,(await readDocument(final.documentId)).bytes); }
    const captured:unknown[]=[];setMailerForTests({send:async message=>{captured.push(message);}});
    expect(await sendInvoice(j.id,final.id,{},form({recipient:'client@example.test'}))).toEqual({});
    expect((await sendInvoice(j.id,final.id,{},form({recipient:'client@example.test'}))).error).toMatch(/already sent/);expect(captured).toHaveLength(1);
    expect((await db.query.outgoingMessages.findFirst({where:eq(outgoingMessages.documentId,final.documentId)}))?.status).toBe('accepted');
    setMailerForTests({send:async()=>{throw new Error('Timeout');}});
    expect((await sendInvoice(j.id,final.id,{},form({recipient:'other@example.test'}))).error).toBe('Timeout');
    expect((await sendInvoice(j.id,final.id,{},form({recipient:'other@example.test'}))).error).toMatch(/uncertain/);
    expect((await getProposalForJob(j.id))?.status).toBe('signed');
  });
  it('rejects mismatched uploads and derives progress from business status',()=>{
    expect(()=>validateDocument(Buffer.from('<script>bad</script>'),'application/pdf')).toThrow();
    expect(projectPhase('estimating')).toBe('intake_estimate');expect(projectPhase('in_progress')).toBe('work_installation');
    expect(jobProgress({status:'estimating',pmId:pm,blockerNote:null,clientPoRequired:null,clientPoNumber:null,clientPoDocumentUrl:null}).steps[1].state).toBe('current');
  });
});
