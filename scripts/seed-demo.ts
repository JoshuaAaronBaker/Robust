import { config } from 'dotenv';
config({ path: '.env.local' });

import { hash } from 'bcryptjs';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { and, eq, inArray, like } from 'drizzle-orm';
import {
  catalogItems,
  clientCategories,
  clients,
  estimateTemplateLines,
  estimateTemplates,
  estimates,
  jobAssignments,
  jobs,
  lineItems,
  merchandise,
  notifications,
  payments,
  poTemplateLines,
  poTemplates,
  productionTypes,
  projectTypes,
  proposals,
  purchaseOrderLines,
  purchaseOrders,
  stageOptions,
  stageRecordSelections,
  stageRecords,
  users,
  vendors,
} from '../lib/db/schema';

/**
 * Demo data seed — a realistic Robust dataset so the whole app can be clicked
 * through end to end (ADR 0001–0014). It populates Users spanning every Role +
 * Capability combination, the admin-configurable lists, a Catalog, Clients,
 * Estimate/PO Templates, and a spread of Jobs at every workflow stage — including
 * Jobs whose Purchase Orders sit in pending / approved / cancelled states so the
 * PO screen (issue #10) can be exercised in full.
 *
 * Re-runnable: it deletes the data it previously created (matched by the demo
 * `@robust.demo` user domain and the known names below) and re-inserts a fresh
 * set, all in one transaction. Real data you created under other names is left
 * untouched. Run with:  npm run db:seed:demo
 */

const DEMO_PASSWORD = 'demo1234';
const DEMO_DOMAIN = '@robust.demo';

if (process.env.DEPLOYMENT_ENV === 'pilot' || process.env.AUTH_MODE === 'entra') throw new Error('Demo/password seeding is disabled for the pilot');
const seedTarget = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid/');
if (!['localhost', '127.0.0.1', '::1'].includes(seedTarget.hostname) || !seedTarget.pathname.slice(1)) throw new Error('Demo/password seeds only run against a local development database');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool);

/* ------------------------------------------------------------------ */
/* Static reference data — names double as the idempotent delete keys  */
/* ------------------------------------------------------------------ */

const CATEGORIES = [
  { name: 'LLUH Billable', isBillable: true },
  { name: 'LLUH non-Billable', isBillable: false },
  { name: 'LLBN', isBillable: true },
  { name: 'Internal', isBillable: false },
  { name: 'New Clients', isBillable: true },
] as const;

const VENDORS = [
  { name: 'Crestron Electronics', email: 'orders@crestron.demo', phone: '800-555-0101' },
  { name: 'Sony Professional', email: 'pro-sales@sony.demo', phone: '800-555-0102' },
  { name: 'Shure Incorporated', email: 'orders@shure.demo', phone: '800-555-0103' },
  { name: 'Samsung Displays', email: 'b2b@samsung.demo', phone: '800-555-0104' },
  { name: 'Middle Atlantic', email: 'sales@middleatlantic.demo', phone: '800-555-0105' },
  { name: 'Extron', email: 'orders@extron.demo', phone: '800-555-0106' },
  { name: 'Liberty AV', email: 'sales@libertyav.demo', phone: '800-555-0107' },
] as const;

const PROJECT_TYPES = ['MATV', 'PA', 'Conference Room', 'Digital Signage'] as const;
const PRODUCTION_TYPES = ['Production', 'Live Streaming', 'Chapel', 'WOR', 'Easter', 'Christmas'] as const;

const CATALOG = [
  { description: '4K Laser Projector', modelNumber: 'VPL-FHZ91L', cost: '6500.00', vendor: 'Sony Professional' },
  { description: '98" 4K Display', modelNumber: 'QM98C', cost: '9200.00', vendor: 'Samsung Displays' },
  { description: '55" Commercial Display', modelNumber: 'QM55C', cost: '1150.00', vendor: 'Samsung Displays' },
  { description: 'Ceiling Microphone Array', modelNumber: 'MXA920', cost: '3400.00', vendor: 'Shure Incorporated' },
  { description: 'Wireless Handheld Mic System', modelNumber: 'QLXD24/SM58', cost: '1100.00', vendor: 'Shure Incorporated' },
  { description: 'DSP Audio Processor', modelNumber: 'P300', cost: '1850.00', vendor: 'Shure Incorporated' },
  { description: 'Control Processor', modelNumber: 'CP4N', cost: '2400.00', vendor: 'Crestron Electronics' },
  { description: '10" Touch Panel', modelNumber: 'TS-1070', cost: '1600.00', vendor: 'Crestron Electronics' },
  { description: 'Presentation Switcher', modelNumber: 'DMPS3-4K-150', cost: '3900.00', vendor: 'Crestron Electronics' },
  { description: '4x4 HDMI Matrix Switcher', modelNumber: 'DXP 44 HD 4K', cost: '1750.00', vendor: 'Extron' },
  { description: '42U AV Rack', modelNumber: 'WRK-42SA', cost: '980.00', vendor: 'Middle Atlantic' },
  { description: 'Rack Power Conditioner', modelNumber: 'PDLT-1415RV', cost: '420.00', vendor: 'Middle Atlantic' },
  { description: 'Bulk HDMI Cable (per ft)', modelNumber: 'HDMI-PLENUM', cost: '1.85', vendor: 'Liberty AV' },
  { description: 'Wall Plate HDMI Input', modelNumber: 'WP-HDMI', cost: '38.00', vendor: 'Liberty AV' },
] as const;

const CLIENTS = [
  { name: 'Loma Linda University Health', category: 'LLUH Billable', returning: true },
  { name: 'LLU School of Medicine', category: 'LLUH Billable', returning: true },
  { name: "Children's Hospital", category: 'LLUH Billable', returning: false },
  { name: 'LLBN Television', category: 'LLBN', returning: true },
  { name: 'Centennial Complex', category: 'Internal', returning: false },
  { name: 'Drayson Center', category: 'LLUH non-Billable', returning: false },
  { name: 'Riverside Community Clinic', category: 'New Clients', returning: false },
] as const;

const ESTIMATE_TEMPLATE_NAMES = [
  'Conference Room — Standard',
  'Digital Signage — Lobby',
  'Chapel — Live Streaming',
] as const;

const PO_TEMPLATE_NAMES = ['Crestron Control Kit', 'Shure Audio Package', 'Rack & Power Bundle'] as const;

/** Config-stage dropdown options to seed so the workflow's dropdowns aren't empty. */
const STAGE_OPTIONS: Record<string, string[]> = {
  project_assessment: ['Schedule survey', 'Site walk', 'Pictures of room', 'Room measurements', 'Floor plan', 'Rough AV design'],
  develop_estimate_worksheet: ['Shipping', 'Recycling fee', 'To be purchased', 'Off-catalog item'],
  combine_estimate_with_proposal: ['Notify PM', 'Notify VP', 'Notify Admin'],
  forward: ['Email Client', 'Email PM', 'Email Estimator'],
  record_client_response: ['Accepted/signed', 'Has questions', 'Awaiting response'],
  authorizing_project_manager: ['Acknowledge approval', 'Notes for start date'],
  initiate_project: ['Kickoff scheduled', 'Materials ordered'],
  schedule_install_preassemble: ['Scheduled', 'Pre-assembled', 'Staged'],
  notify_client_of_progress: ['Progress emailed', 'Call completed'],
  conduct_installation: ['Installed', 'Tested', 'Punch list'],
  completion: ['Walkthrough done', 'Sign-off received'],
  completed_job: ['Archived', 'Closed'],
};

const DEMO_USERS = [
  { name: 'Pat Rivera', email: `pat.rivera${DEMO_DOMAIN}`, role: 'admin', isApprover: true, isFinance: true },
  { name: 'Dana Cole', email: `dana.cole${DEMO_DOMAIN}`, role: 'general_manager', isApprover: true, isFinance: true },
  { name: 'Robin Diaz', email: `robin.diaz${DEMO_DOMAIN}`, role: 'general_manager', isApprover: false, isFinance: true },
  { name: 'Morgan Lee', email: `morgan.lee${DEMO_DOMAIN}`, role: 'project_manager', isApprover: true, isFinance: false },
  { name: 'Sam Patel', email: `sam.patel${DEMO_DOMAIN}`, role: 'project_manager', isApprover: false, isFinance: true },
  { name: 'Jordan Kim', email: `jordan.kim${DEMO_DOMAIN}`, role: 'project_manager', isApprover: false, isFinance: false },
  { name: 'Alex Chen', email: `alex.chen${DEMO_DOMAIN}`, role: 'employee', isApprover: false, isFinance: false },
  { name: 'Taylor Brooks', email: `taylor.brooks${DEMO_DOMAIN}`, role: 'employee', isApprover: false, isFinance: false },
] as const;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

async function clearDemoData(tx: typeof db) {
  // Delete in FK-dependency order. Demo Jobs (matched via their demo Clients)
  // cascade their estimates, proposals, lines, POs, stage records, etc.
  const demoClients = await tx
    .select({ id: clients.id })
    .from(clients)
    .where(inArray(clients.name, CLIENTS.map((c) => c.name)));
  const clientIds = demoClients.map((c) => c.id);
  if (clientIds.length) {
    await tx.delete(jobs).where(inArray(jobs.clientId, clientIds));
    await tx.delete(clients).where(inArray(clients.id, clientIds));
  }

  await tx.delete(estimateTemplates).where(inArray(estimateTemplates.name, ESTIMATE_TEMPLATE_NAMES as unknown as string[]));
  await tx.delete(poTemplates).where(inArray(poTemplates.name, PO_TEMPLATE_NAMES as unknown as string[]));
  await tx.delete(catalogItems).where(inArray(catalogItems.description, CATALOG.map((c) => c.description)));
  await tx.delete(vendors).where(inArray(vendors.name, VENDORS.map((v) => v.name)));
  await tx.delete(projectTypes).where(inArray(projectTypes.name, PROJECT_TYPES as unknown as string[]));
  await tx.delete(productionTypes).where(inArray(productionTypes.name, PRODUCTION_TYPES as unknown as string[]));
  await tx.delete(clientCategories).where(inArray(clientCategories.name, CATEGORIES.map((c) => c.name)));
  await tx.delete(users).where(like(users.email, `%${DEMO_DOMAIN}`));

  // Stage options are seeded additively (skip-if-exists), so nothing to clear.
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main() {
  const passwordHash = await hash(DEMO_PASSWORD, 12);

  await db.transaction(async (tx) => {
    await clearDemoData(tx as unknown as typeof db);

    /* Users -------------------------------------------------------- */
    const userRows = await tx
      .insert(users)
      .values(DEMO_USERS.map((u) => ({ ...u, passwordHash })))
      .returning({ id: users.id, name: users.name, email: users.email });
    const userByName = new Map(userRows.map((u) => [u.name!, u.id]));
    const u = (name: string) => userByName.get(name)!;

    /* Categories --------------------------------------------------- */
    const categoryRows = await tx.insert(clientCategories).values(CATEGORIES.map((c) => ({ ...c }))).returning();
    const categoryByName = new Map(categoryRows.map((c) => [c.name, c.id]));

    /* Vendors ------------------------------------------------------ */
    const vendorRows = await tx.insert(vendors).values(VENDORS.map((v) => ({ ...v }))).returning();
    const vendorByName = new Map(vendorRows.map((v) => [v.name, v.id]));

    /* Types -------------------------------------------------------- */
    const projectTypeRows = await tx.insert(projectTypes).values(PROJECT_TYPES.map((name) => ({ name }))).returning();
    const projectTypeByName = new Map(projectTypeRows.map((t) => [t.name, t.id]));
    const productionTypeRows = await tx.insert(productionTypes).values(PRODUCTION_TYPES.map((name) => ({ name }))).returning();
    const productionTypeByName = new Map(productionTypeRows.map((t) => [t.name, t.id]));

    /* Catalog ------------------------------------------------------ */
    const catalogRows = await tx
      .insert(catalogItems)
      .values(
        CATALOG.map((c) => ({
          description: c.description,
          modelNumber: c.modelNumber,
          defaultWholesaleCost: c.cost,
          defaultVendorId: vendorByName.get(c.vendor)!,
        })),
      )
      .returning();
    const catalogByDesc = new Map(catalogRows.map((c) => [c.description, c]));
    const cat = (desc: string) => catalogByDesc.get(desc)!;

    /* Clients ------------------------------------------------------ */
    const clientRows = await tx
      .insert(clients)
      .values(
        CLIENTS.map((c) => ({
          name: c.name,
          isReturning: c.returning,
          defaultCategoryId: categoryByName.get(c.category)!,
        })),
      )
      .returning();
    const clientByName = new Map(clientRows.map((c) => [c.name, c.id]));

    /* Stage options (additive / skip-if-exists) -------------------- */
    for (const [stageKey, labels] of Object.entries(STAGE_OPTIONS)) {
      const existing = await tx
        .select({ label: stageOptions.label })
        .from(stageOptions)
        .where(eq(stageOptions.stageKey, stageKey));
      const have = new Set(existing.map((o) => o.label));
      let position = existing.length;
      const toAdd = labels.filter((l) => !have.has(l)).map((label) => ({ stageKey, label, position: position++ }));
      if (toAdd.length) await tx.insert(stageOptions).values(toAdd);
    }
    // Map record_client_response options for wiring signed Jobs' selections.
    const responseOptions = await tx
      .select()
      .from(stageOptions)
      .where(eq(stageOptions.stageKey, 'record_client_response'));
    const acceptedOption = responseOptions.find((o) => o.label === 'Accepted/signed');

    /* Estimate Templates ------------------------------------------- */
    const confTemplate = (await tx.insert(estimateTemplates).values({
      name: 'Conference Room — Standard',
      projectTypeId: projectTypeByName.get('Conference Room'),
    }).returning())[0];
    const signageTemplate = (await tx.insert(estimateTemplates).values({
      name: 'Digital Signage — Lobby',
      projectTypeId: projectTypeByName.get('Digital Signage'),
    }).returning())[0];
    const chapelTemplate = (await tx.insert(estimateTemplates).values({
      name: 'Chapel — Live Streaming',
      productionTypeId: productionTypeByName.get('Live Streaming'),
    }).returning())[0];

    await tx.insert(estimateTemplateLines).values([
      tplLine(confTemplate.id, cat('98" 4K Display'), '1'),
      tplLine(confTemplate.id, cat('Ceiling Microphone Array'), '1'),
      tplLine(confTemplate.id, cat('DSP Audio Processor'), '1'),
      tplLine(confTemplate.id, cat('Control Processor'), '1'),
      tplLine(confTemplate.id, cat('10" Touch Panel'), '1'),
      tplLine(confTemplate.id, cat('Presentation Switcher'), '1'),
      tplLine(signageTemplate.id, cat('55" Commercial Display'), '4'),
      tplLine(signageTemplate.id, cat('4x4 HDMI Matrix Switcher'), '1'),
      tplLine(signageTemplate.id, cat('Wall Plate HDMI Input'), '4'),
      tplLine(chapelTemplate.id, cat('4K Laser Projector'), '2'),
      tplLine(chapelTemplate.id, cat('Wireless Handheld Mic System'), '4'),
      tplLine(chapelTemplate.id, cat('DSP Audio Processor'), '1'),
    ]);

    /* PO Templates ------------------------------------------------- */
    const crestronTemplate = (await tx.insert(poTemplates).values({ name: 'Crestron Control Kit' }).returning())[0];
    const shureTemplate = (await tx.insert(poTemplates).values({ name: 'Shure Audio Package' }).returning())[0];
    const rackTemplate = (await tx.insert(poTemplates).values({ name: 'Rack & Power Bundle' }).returning())[0];
    await tx.insert(poTemplateLines).values([
      poTplLine(crestronTemplate.id, cat('Control Processor'), vendorByName.get('Crestron Electronics')!, '1'),
      poTplLine(crestronTemplate.id, cat('10" Touch Panel'), vendorByName.get('Crestron Electronics')!, '1'),
      poTplLine(crestronTemplate.id, cat('Presentation Switcher'), vendorByName.get('Crestron Electronics')!, '1'),
      poTplLine(shureTemplate.id, cat('Ceiling Microphone Array'), vendorByName.get('Shure Incorporated')!, '2'),
      poTplLine(shureTemplate.id, cat('DSP Audio Processor'), vendorByName.get('Shure Incorporated')!, '1'),
      poTplLine(shureTemplate.id, cat('Wireless Handheld Mic System'), vendorByName.get('Shure Incorporated')!, '2'),
      poTplLine(rackTemplate.id, cat('42U AV Rack'), vendorByName.get('Middle Atlantic')!, '1'),
      poTplLine(rackTemplate.id, cat('Rack Power Conditioner'), vendorByName.get('Middle Atlantic')!, '1'),
    ]);

    /* ----------------------------------------------------------------
     * Jobs across the lifecycle
     * -------------------------------------------------------------- */

    // Shared assignment helpers.
    const assign = async (jobId: string, userIds: string[]) => {
      await tx.insert(jobAssignments).values(userIds.map((userId) => ({ jobId, userId })));
    };
    const stamp = async (jobId: string, stageKey: string, byId: string, when: Date) => {
      await tx.insert(stageRecords).values({ stageKey, jobId, completedById: byId, completedAt: when });
    };

    /* (1) Intake — routed to the VP, awaiting PM selection ---------- */
    const job1 = (await tx.insert(jobs).values({
      clientId: clientByName.get('Riverside Community Clinic')!,
      categoryId: categoryByName.get('New Clients')!,
      status: 'intake',
      vpId: u('Dana Cole'),
      contactName: 'Erin Sloan',
      contactDepartment: 'Facilities',
      contactPhone: '951-555-0190',
      contactEmail: 'erin.sloan@riverside.demo',
      notes: 'New client — single huddle room quote requested.',
      createdAt: daysAgo(2),
    }).returning())[0];
    for (const stageKey of ['incoming_job', 'select_category', 'select_vp']) {
      await stamp(job1.id, stageKey, u('Jordan Kim'), daysAgo(2));
    }
    await tx.insert(notifications).values({
      userId: u('Dana Cole'),
      jobId: job1.id,
      message: 'An incoming Job is awaiting your Project Manager selection.',
    });

    /* (2) Estimating — estimate with material lines, not approved -- */
    const job2 = (await tx.insert(jobs).values({
      clientId: clientByName.get('Drayson Center')!,
      categoryId: categoryByName.get('LLUH non-Billable')!,
      status: 'estimating',
      projectTypeId: projectTypeByName.get('Digital Signage'),
      contactName: 'Chris Vega',
      contactDepartment: 'Recreation',
      contactEmail: 'chris.vega@drayson.demo',
      vpId: u('Dana Cole'),
      pmId: u('Morgan Lee'),
      createdAt: daysAgo(9),
    }).returning())[0];
    const est2 = (await tx.insert(estimates).values({ jobId: job2.id, notes: 'Lobby signage refresh.' }).returning())[0];
    await tx.insert(lineItems).values([
      matLine(est2.id, cat('55" Commercial Display'), vendorByName, '4', 0),
      matLine(est2.id, cat('4x4 HDMI Matrix Switcher'), vendorByName, '1', 1),
      matLine(est2.id, cat('Wall Plate HDMI Input'), vendorByName, '4', 2),
      matLine(est2.id, cat('Bulk HDMI Cable (per ft)'), vendorByName, '250', 3),
    ]);
    await assign(job2.id, [u('Morgan Lee'), u('Alex Chen')]);

    /* (3) Pending approval — submitted, approver notified ---------- */
    const job3 = (await tx.insert(jobs).values({
      clientId: clientByName.get("Children's Hospital")!,
      categoryId: categoryByName.get('LLUH Billable')!,
      status: 'pending_approval',
      projectTypeId: projectTypeByName.get('Conference Room'),
      contactName: 'Dr. Aisha Bello',
      contactDepartment: 'Pediatrics',
      contactEmail: 'aisha.bello@childrens.demo',
      vpId: u('Dana Cole'),
      pmId: u('Jordan Kim'),
      approverId: u('Morgan Lee'),
      createdAt: daysAgo(14),
    }).returning())[0];
    const est3 = (await tx.insert(estimates).values({ jobId: job3.id }).returning())[0];
    await tx.insert(lineItems).values([
      matLine(est3.id, cat('98" 4K Display'), vendorByName, '1', 0),
      matLine(est3.id, cat('Ceiling Microphone Array'), vendorByName, '1', 1),
      matLine(est3.id, cat('Control Processor'), vendorByName, '1', 2),
      matLine(est3.id, cat('10" Touch Panel'), vendorByName, '1', 3),
    ]);
    await assign(job3.id, [u('Jordan Kim'), u('Taylor Brooks')]);
    await tx.insert(notifications).values({
      userId: u('Morgan Lee'),
      jobId: job3.id,
      message: 'An Estimate is awaiting your review and approval.',
    });

    /* (4) Approved — estimate approved, Proposal in draft ---------- */
    const job4 = (await tx.insert(jobs).values({
      clientId: clientByName.get('LLU School of Medicine')!,
      categoryId: categoryByName.get('LLUH Billable')!,
      status: 'approved',
      projectTypeId: projectTypeByName.get('Conference Room'),
      contactName: 'Pat Holloway',
      contactDepartment: 'Dean of Students',
      contactEmail: 'pat.holloway@llusm.demo',
      vpId: u('Dana Cole'),
      pmId: u('Morgan Lee'),
      approverId: u('Dana Cole'),
      createdAt: daysAgo(20),
    }).returning())[0];
    const est4 = (await tx.insert(estimates).values({
      jobId: job4.id,
      approvedById: u('Dana Cole'),
      approvedAt: daysAgo(12),
    }).returning())[0];
    await tx.insert(lineItems).values([
      matLine(est4.id, cat('98" 4K Display'), vendorByName, '1', 0, '11500.00'),
      matLine(est4.id, cat('Presentation Switcher'), vendorByName, '1', 1, '4995.00'),
      matLine(est4.id, cat('Ceiling Microphone Array'), vendorByName, '1', 2, '4250.00'),
      matLine(est4.id, cat('42U AV Rack'), vendorByName, '1', 3, '1280.00'),
    ]).returning();
    // Labor line (Proposal-only) + a draft Proposal.
    await tx.insert(lineItems).values({
      estimateId: est4.id,
      kind: 'labor',
      description: 'Installation & commissioning',
      quantity: '24',
      clientUnitPrice: '95.00',
      position: 4,
    });
    await tx.insert(proposals).values({ jobId: job4.id, status: 'draft', discountType: 'percent', discountValue: '5.00' });
    await assign(job4.id, [u('Morgan Lee'), u('Alex Chen')]);
    for (const key of ['management_review_approval', 'convert_estimate_to_proposal', 'combine_estimate_with_proposal']) {
      await stamp(job4.id, key, u('Dana Cole'), daysAgo(12));
    }

    /* (5) Approved + Proposal sent — ready for Client action ------- */
    const job5 = (await tx.insert(jobs).values({
      clientId: clientByName.get('Centennial Complex')!,
      categoryId: categoryByName.get('Internal')!,
      status: 'approved',
      productionTypeId: productionTypeByName.get('Live Streaming'),
      contactName: 'Lee Carter',
      contactDepartment: 'Events',
      contactEmail: 'lee.carter@centennial.demo',
      vpId: u('Robin Diaz'),
      pmId: u('Jordan Kim'),
      approverId: u('Morgan Lee'),
      createdAt: daysAgo(26),
    }).returning())[0];
    const est5 = (await tx.insert(estimates).values({
      jobId: job5.id,
      approvedById: u('Morgan Lee'),
      approvedAt: daysAgo(18),
    }).returning())[0];
    await tx.insert(lineItems).values([
      matLine(est5.id, cat('4K Laser Projector'), vendorByName, '2', 0, '7995.00'),
      matLine(est5.id, cat('Wireless Handheld Mic System'), vendorByName, '4', 1, '1450.00'),
      matLine(est5.id, cat('DSP Audio Processor'), vendorByName, '1', 2, '2400.00'),
    ]);
    await tx.insert(proposals).values({ jobId: job5.id, status: 'sent' });
    await assign(job5.id, [u('Jordan Kim')]);
    for (const key of ['management_review_approval', 'convert_estimate_to_proposal', 'combine_estimate_with_proposal', 'forward']) {
      await stamp(job5.id, key, u('Morgan Lee'), daysAgo(18));
    }

    /* (6) Awaiting deposit (billable, signed) — POs generated:
     *     one Approved, one Pending. The flagship PO demo Job.         */
    const job6 = (await tx.insert(jobs).values({
      clientId: clientByName.get('Loma Linda University Health')!,
      categoryId: categoryByName.get('LLUH Billable')!,
      status: 'awaiting_deposit',
      projectTypeId: projectTypeByName.get('Conference Room'),
      contactName: 'Sandra Okafor',
      contactDepartment: 'Administration',
      contactEmail: 'sandra.okafor@lluh.demo',
      vpId: u('Dana Cole'),
      pmId: u('Sam Patel'),
      approverId: u('Dana Cole'),
      createdAt: daysAgo(34),
    }).returning())[0];
    const est6 = (await tx.insert(estimates).values({
      jobId: job6.id,
      approvedById: u('Dana Cole'),
      approvedAt: daysAgo(28),
    }).returning())[0];
    const est6Lines = await tx.insert(lineItems).values([
      matLine(est6.id, cat('Control Processor'), vendorByName, '1', 0, '3100.00'),
      matLine(est6.id, cat('10" Touch Panel'), vendorByName, '2', 1, '2050.00'),
      matLine(est6.id, cat('Presentation Switcher'), vendorByName, '1', 2, '4995.00'),
      matLine(est6.id, cat('Ceiling Microphone Array'), vendorByName, '1', 3, '4250.00'),
      matLine(est6.id, cat('DSP Audio Processor'), vendorByName, '1', 4, '2400.00'),
      matLine(est6.id, cat('42U AV Rack'), vendorByName, '1', 5, '1280.00'),
    ]).returning();
    await tx.insert(lineItems).values({
      estimateId: est6.id, kind: 'labor', description: 'Installation & programming', quantity: '40', clientUnitPrice: '95.00', position: 6,
    });
    await tx.insert(proposals).values({ jobId: job6.id, status: 'signed', signedAt: daysAgo(22) });
    await assign(job6.id, [u('Sam Patel'), u('Alex Chen'), u('Taylor Brooks')]);

    // Crestron PO — APPROVED.
    const crestronId = vendorByName.get('Crestron Electronics')!;
    const shureId = vendorByName.get('Shure Incorporated')!;
    const midAtlId = vendorByName.get('Middle Atlantic')!;
    const crestronPo = (await tx.insert(purchaseOrders).values({
      jobId: job6.id, vendorId: crestronId, status: 'approved', approvedById: u('Sam Patel'), approvedAt: daysAgo(20),
    }).returning())[0];
    await tx.insert(purchaseOrderLines).values(
      est6Lines.filter((l) => l.vendorId === crestronId).map((l) => poLineFrom(crestronPo.id, l)),
    );
    // Shure PO — PENDING (editable).
    const shurePo = (await tx.insert(purchaseOrders).values({ jobId: job6.id, vendorId: shureId, status: 'pending' }).returning())[0];
    await tx.insert(purchaseOrderLines).values(
      est6Lines.filter((l) => l.vendorId === shureId).map((l) => poLineFrom(shurePo.id, l)),
    );
    // Middle Atlantic PO — PENDING.
    const midAtlPo = (await tx.insert(purchaseOrders).values({ jobId: job6.id, vendorId: midAtlId, status: 'pending' }).returning())[0];
    await tx.insert(purchaseOrderLines).values(
      est6Lines.filter((l) => l.vendorId === midAtlId).map((l) => poLineFrom(midAtlPo.id, l)),
    );
    for (const key of ['management_review_approval', 'convert_estimate_to_proposal', 'combine_estimate_with_proposal', 'forward', 'notify_client', 'receive_from_client', 'record_client_response', 'generate_purchase_orders']) {
      await stamp(job6.id, key, u('Sam Patel'), daysAgo(20));
    }
    if (acceptedOption) {
      const rec = await tx
        .select()
        .from(stageRecords)
        .where(and(eq(stageRecords.jobId, job6.id), eq(stageRecords.stageKey, 'record_client_response')))
        .limit(1);
      if (rec[0]) await tx.insert(stageRecordSelections).values({ stageRecordId: rec[0].id, optionId: acceptedOption.id });
    }
    // A recorded deposit (pending) so the payment gate is visible.
    await tx.insert(payments).values({
      jobId: job6.id, kind: 'deposit', amount: '12000.00', status: 'pending', recordedById: u('Sam Patel'),
    });

    /* (7) In progress (non-billable, signed) — POs all Approved ---- */
    const job7 = (await tx.insert(jobs).values({
      clientId: clientByName.get('LLBN Television')!,
      categoryId: categoryByName.get('LLBN')!,
      status: 'in_progress',
      productionTypeId: productionTypeByName.get('Chapel'),
      contactName: 'Marcus Webb',
      contactDepartment: 'Broadcast Ops',
      contactEmail: 'marcus.webb@llbn.demo',
      vpId: u('Robin Diaz'),
      pmId: u('Sam Patel'),
      approverId: u('Morgan Lee'),
      createdAt: daysAgo(48),
    }).returning())[0];
    const est7 = (await tx.insert(estimates).values({
      jobId: job7.id, approvedById: u('Morgan Lee'), approvedAt: daysAgo(40),
    }).returning())[0];
    const est7Lines = await tx.insert(lineItems).values([
      matLine(est7.id, cat('4K Laser Projector'), vendorByName, '2', 0, '7995.00'),
      matLine(est7.id, cat('Wireless Handheld Mic System'), vendorByName, '6', 1, '1450.00'),
      matLine(est7.id, cat('Bulk HDMI Cable (per ft)'), vendorByName, '500', 2, '3.20'),
    ]).returning();
    await tx.insert(proposals).values({ jobId: job7.id, status: 'signed', signedAt: daysAgo(36) });
    await assign(job7.id, [u('Sam Patel'), u('Alex Chen')]);
    const sonyId = vendorByName.get('Sony Professional')!;
    const libertyId = vendorByName.get('Liberty AV')!;
    const sonyPo = (await tx.insert(purchaseOrders).values({
      jobId: job7.id, vendorId: sonyId, status: 'approved', approvedById: u('Sam Patel'), approvedAt: daysAgo(34),
    }).returning())[0];
    await tx.insert(purchaseOrderLines).values(est7Lines.filter((l) => l.vendorId === sonyId).map((l) => poLineFrom(sonyPo.id, l)));
    const shurePo7 = (await tx.insert(purchaseOrders).values({
      jobId: job7.id, vendorId: shureId, status: 'approved', approvedById: u('Sam Patel'), approvedAt: daysAgo(34),
    }).returning())[0];
    await tx.insert(purchaseOrderLines).values(est7Lines.filter((l) => l.vendorId === shureId).map((l) => poLineFrom(shurePo7.id, l)));
    const libertyPo = (await tx.insert(purchaseOrders).values({
      jobId: job7.id, vendorId: libertyId, status: 'cancelled',
    }).returning())[0];
    await tx.insert(purchaseOrderLines).values(est7Lines.filter((l) => l.vendorId === libertyId).map((l) => poLineFrom(libertyPo.id, l)));
    // Received merchandise on the in-progress Job.
    await tx.insert(merchandise).values([
      { jobId: job7.id, sourceLineItemId: est7Lines[0].id, description: '4K Laser Projector', quantity: '2', serialNumber: 'SNY-4471-A' },
      { jobId: job7.id, sourceLineItemId: est7Lines[1].id, description: 'Wireless Handheld Mic System', quantity: '6', serialNumber: 'SHR-9920-K' },
    ]);
    for (const key of ['management_review_approval', 'convert_estimate_to_proposal', 'record_client_response', 'authorizing_project_manager', 'initiate_project', 'generate_purchase_orders', 'assign_team_members', 'record_received_merchandise']) {
      await stamp(job7.id, key, u('Sam Patel'), daysAgo(30));
    }

    /* (8) Cancelled Job ------------------------------------------- */
    const job8 = (await tx.insert(jobs).values({
      clientId: clientByName.get('Riverside Community Clinic')!,
      categoryId: categoryByName.get('New Clients')!,
      status: 'cancelled',
      projectTypeId: projectTypeByName.get('PA'),
      contactName: 'Erin Sloan',
      contactEmail: 'erin.sloan@riverside.demo',
      pmId: u('Jordan Kim'),
      notes: 'Client postponed indefinitely — budget freeze.',
      createdAt: daysAgo(55),
    }).returning())[0];
    const est8 = (await tx.insert(estimates).values({ jobId: job8.id }).returning())[0];
    await tx.insert(lineItems).values([matLine(est8.id, cat('Wireless Handheld Mic System'), vendorByName, '2', 0)]);

    console.log('Seeded demo data:');
    console.log(`  Users:     ${userRows.length}`);
    console.log(`  Vendors:   ${vendorRows.length}   Categories: ${categoryRows.length}   Catalog: ${catalogRows.length}`);
    console.log(`  Clients:   ${clientRows.length}`);
    console.log('  Templates: 3 Estimate, 3 PO');
    console.log('  Jobs:      8 across the workflow (intake → cancelled)');
  });

  printLogins();
}

/* ------------------------------------------------------------------ */
/* Row builders                                                        */
/* ------------------------------------------------------------------ */

type CatalogRow = { id: string; description: string; modelNumber: string | null; defaultWholesaleCost: string | null; defaultVendorId: string | null };

function tplLine(templateId: string, c: CatalogRow, quantity: string) {
  return {
    templateId,
    description: c.description,
    modelNumber: c.modelNumber,
    vendorId: c.defaultVendorId,
    quantity,
    wholesaleUnitCost: c.defaultWholesaleCost,
    catalogItemId: c.id,
  };
}

function poTplLine(templateId: string, c: CatalogRow, vendorId: string, quantity: string) {
  return {
    templateId,
    description: c.description,
    modelNumber: c.modelNumber,
    vendorId,
    quantity,
    wholesaleUnitCost: c.defaultWholesaleCost,
  };
}

function matLine(
  estimateId: string,
  c: CatalogRow,
  _vendors: Map<string, string>,
  quantity: string,
  position: number,
  clientUnitPrice?: string,
) {
  return {
    estimateId,
    kind: 'material' as const,
    description: c.description,
    modelNumber: c.modelNumber,
    vendorId: c.defaultVendorId,
    catalogItemId: c.id,
    quantity,
    wholesaleUnitCost: c.defaultWholesaleCost,
    clientUnitPrice: clientUnitPrice ?? null,
    position,
  };
}

type LineRow = { id: string; description: string; modelNumber: string | null; quantity: string; wholesaleUnitCost: string | null; vendorId: string | null };

function poLineFrom(purchaseOrderId: string, l: LineRow) {
  return {
    purchaseOrderId,
    sourceLineItemId: l.id,
    description: l.description,
    modelNumber: l.modelNumber,
    quantity: l.quantity,
    wholesaleUnitCost: l.wholesaleUnitCost,
  };
}

function printLogins() {
  console.log('\nDemo logins (password for all):  ' + DEMO_PASSWORD);
  console.log('  ┌─────────────────────────────────────┬──────────────────┬──────────┬─────────┐');
  console.log('  │ Email                               │ Role             │ Approver │ Finance │');
  console.log('  ├─────────────────────────────────────┼──────────────────┼──────────┼─────────┤');
  for (const u of DEMO_USERS) {
    const email = u.email.padEnd(35);
    const role = u.role.padEnd(16);
    const ap = (u.isApprover ? 'yes' : '—').padEnd(8);
    const fin = (u.isFinance ? 'yes' : '—').padEnd(7);
    console.log(`  │ ${email} │ ${role} │ ${ap} │ ${fin} │`);
  }
  console.log('  └─────────────────────────────────────┴──────────────────┴──────────┴─────────┘');
  console.log('\nTo see Purchase Orders, log in as a Finance user (e.g. sam.patel@robust.demo).');
  console.log('Job "Loma Linda University Health" has POs in approved + pending states to try.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
