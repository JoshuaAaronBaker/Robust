/**
 * Drizzle schema for the Robust order-management app.
 *
 * Mirrors CONTEXT.md (the glossary) and the decisions in docs/adr/. Section
 * headers cite the relevant ADR. Money is stored as numeric(12,2); all ids are
 * uuid; all timestamps are timestamptz.
 *
 * Aggregate (ADR 0014): the **Job** is the single ticket. There is no Order
 * table — Client relationship, Category, intake contact, VP/PM, accounting
 * class, deposit, and invoicing all live on the Job, which is invoiced separately.
 *
 * Auth note (ADR 0007): the four auth tables follow the @auth/drizzle-adapter
 * shape so OIDC/SSO can be added later. We use the Credentials provider with
 * database sessions — a known Auth.js gotcha that needs a custom session
 * callback at the app layer; the `sessions` table here is the storage for it.
 */

import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

export const roleEnum = pgEnum('role', [
  'admin',
  'general_manager',
  'project_manager',
  'employee',
]);

// The Job's lifecycle (ADR 0001/0005/0014). Per-stage detail lives in stage_records.
export const jobStatusEnum = pgEnum('job_status', [
  'intake',
  'estimating',
  'pending_approval',
  'approved',
  'awaiting_deposit', // billable only
  'in_progress',
  'ready_to_invoice',
  'invoiced', // billable only
  'paid', // billable only
  'closed',
  'cancelled',
]);

export const lineItemKindEnum = pgEnum('line_item_kind', ['material', 'labor']);

export const proposalStatusEnum = pgEnum('proposal_status', [
  'draft',
  'sent',
  'signed',
]);

export const discountTypeEnum = pgEnum('discount_type', ['percent', 'amount']);

// PO lifecycle (ADR 0004).
export const poStatusEnum = pgEnum('po_status', [
  'pending',
  'approved',
  'cancelled',
]);

// Deposit + Balance model (ADR 0001/0005/0012).
export const paymentKindEnum = pgEnum('payment_kind', ['deposit', 'balance']);
export const paymentStatusEnum = pgEnum('payment_status', ['pending', 'received']);
export const invoiceKindEnum = pgEnum('invoice_kind', ['deposit', 'balance']);
export const invoiceStatusEnum = pgEnum('invoice_status', ['draft', 'sent', 'paid']);

// Provisional — pending Robust's accountant (ADR 0005). Do not harden logic on this.
export const accountingClassEnum = pgEnum('accounting_class', [
  'cip',
  'capex',
  'opex',
]);

/* ------------------------------------------------------------------ */
/* People & Access (ADR 0006, 0007)                                    */
/* ------------------------------------------------------------------ */

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  // Auth.js adapter columns
  name: text('name'),
  email: text('email').notNull().unique(),
  emailVerified: timestamp('email_verified', { withTimezone: true }),
  image: text('image'),
  // Credentials auth
  passwordHash: text('password_hash'),
  // Domain: coarse access tier + cross-cutting capability flags (ADR 0006)
  role: roleEnum('role').notNull().default('employee'),
  isApprover: boolean('is_approver').notNull().default(false),
  isFinance: boolean('is_finance').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const accounts = pgTable(
  'accounts',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    provider: text('provider').notNull(),
    providerAccountId: text('provider_account_id').notNull(),
    refresh_token: text('refresh_token'),
    access_token: text('access_token'),
    expires_at: integer('expires_at'),
    token_type: text('token_type'),
    scope: text('scope'),
    id_token: text('id_token'),
    session_state: text('session_state'),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.provider, t.providerAccountId] }),
  }),
);

export const sessions = pgTable('sessions', {
  sessionToken: text('session_token').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expires: timestamp('expires', { withTimezone: true }).notNull(),
});

export const verificationTokens = pgTable(
  'verification_tokens',
  {
    identifier: text('identifier').notNull(),
    token: text('token').notNull(),
    expires: timestamp('expires', { withTimezone: true }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.identifier, t.token] }),
  }),
);

/* ------------------------------------------------------------------ */
/* Parties & configurable lists (ADR 0002 — admin-configurable)        */
/* ------------------------------------------------------------------ */

export const clients = pgTable('clients', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  // Returning-customer flag: an indicator only, stores no amount (ADR 0001).
  isReturning: boolean('is_returning').notNull().default(false),
  defaultCategoryId: uuid('default_category_id').references(
    () => clientCategories.id,
  ),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const vendors = pgTable('vendors', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email'),
  phone: text('phone'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Drives the billable/non-billable fork (ADR 0005). Admin-configurable.
export const clientCategories = pgTable('client_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(), // e.g. LLUH Billable, Internal, New Clients
  isBillable: boolean('is_billable').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
});

// Two independent type axes on a Job (ADR — Project Type / Production Type).
export const projectTypes = pgTable('project_types', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(), // MATV, PA, Conference Room, Digital Signage
  isActive: boolean('is_active').notNull().default(true),
});

export const productionTypes = pgTable('production_types', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(), // Production, Live Streaming, Chapel, Easter…
  isActive: boolean('is_active').notNull().default(true),
});

/* ------------------------------------------------------------------ */
/* Catalog & templates (ADR 0001, 0004)                                */
/* ------------------------------------------------------------------ */

export const catalogItems = pgTable('catalog_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  description: text('description').notNull(),
  modelNumber: text('model_number'),
  defaultWholesaleCost: numeric('default_wholesale_cost', { precision: 12, scale: 2 }),
  defaultVendorId: uuid('default_vendor_id').references(() => vendors.id),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Starter line set that seeds a new Estimate, tied to a type (ADR — Estimate Template).
export const estimateTemplates = pgTable('estimate_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  projectTypeId: uuid('project_type_id').references(() => projectTypes.id),
  productionTypeId: uuid('production_type_id').references(() => productionTypes.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const estimateTemplateLines = pgTable('estimate_template_lines', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id')
    .notNull()
    .references(() => estimateTemplates.id, { onDelete: 'cascade' }),
  description: text('description').notNull(),
  modelNumber: text('model_number'),
  vendorId: uuid('vendor_id').references(() => vendors.id),
  quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull().default('1'),
  wholesaleUnitCost: numeric('wholesale_unit_cost', { precision: 12, scale: 2 }),
  catalogItemId: uuid('catalog_item_id').references(() => catalogItems.id),
});

// Reusable PO line set (ADR 0004).
export const poTemplates = pgTable('po_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const poTemplateLines = pgTable('po_template_lines', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id')
    .notNull()
    .references(() => poTemplates.id, { onDelete: 'cascade' }),
  description: text('description').notNull(),
  modelNumber: text('model_number'),
  vendorId: uuid('vendor_id').references(() => vendors.id),
  quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull().default('1'),
  wholesaleUnitCost: numeric('wholesale_unit_cost', { precision: 12, scale: 2 }),
});

/* ------------------------------------------------------------------ */
/* Job — the single ticket aggregate (ADR 0001, 0005, 0006, 0014)      */
/* ------------------------------------------------------------------ */

export const jobs = pgTable('jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id')
    .notNull()
    .references(() => clients.id),
  categoryId: uuid('category_id')
    .notNull()
    .references(() => clientCategories.id),
  status: jobStatusEnum('status').notNull().default('intake'),
  // Two independent type axes
  projectTypeId: uuid('project_type_id').references(() => projectTypes.id),
  productionTypeId: uuid('production_type_id').references(() => productionTypes.id),
  // Intake contact (stage 1 "Incoming Job")
  contactName: text('contact_name'),
  contactDepartment: text('contact_department'),
  contactPhone: text('contact_phone'),
  contactEmail: text('contact_email'),
  notes: text('notes'),
  // Assignment-based authority (ADR 0006)
  vpId: uuid('vp_id').references(() => users.id),
  pmId: uuid('pm_id').references(() => users.id),
  // Stage 9 User-picker: the Approver chosen to review the Estimate (ADR 0006).
  // Holds the Approver capability; notified when the Estimate is submitted.
  approverId: uuid('approver_id').references(() => users.id),
  // Deposit gate (ADR 0001/0005): the upfront amount the GM sets per Job (no
  // fixed policy — typically sized to cover materials). Required to be recorded
  // as paid before a PM can be authorized on a billable Job. Null until set.
  depositAmount: numeric('deposit_amount', { precision: 12, scale: 2 }),
  // Provisional accounting classification (ADR 0005)
  accountingClass: accountingClassEnum('accounting_class'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Team members on a Job (many Users ↔ many Jobs). Drives Employee read access (ADR 0006).
export const jobAssignments = pgTable(
  'job_assignments',
  {
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.jobId, t.userId] }),
  }),
);

/* ------------------------------------------------------------------ */
/* Estimate, Proposal & shared Line Items (ADR 0001)                   */
/* ------------------------------------------------------------------ */

// Internal cost basis; one per Job. Approved by an Approver (ADR 0006).
export const estimates = pgTable('estimates', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobId: uuid('job_id')
    .notNull()
    .unique()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  notes: text('notes'),
  approvedById: uuid('approved_by_id').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Client-facing; one per Job; derived from the Estimate. Signed to approve.
export const proposals = pgTable('proposals', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobId: uuid('job_id')
    .notNull()
    .unique()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  status: proposalStatusEnum('status').notNull().default('draft'),
  discountType: discountTypeEnum('discount_type'),
  discountValue: numeric('discount_value', { precision: 12, scale: 2 }),
  signedAt: timestamp('signed_at', { withTimezone: true }),
  signedDocumentUrl: text('signed_document_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * The single line set for a Job, owned by the Estimate (ADR 0001).
 * - material: wholesaleUnitCost (PO + Estimate) + clientUnitPrice (Proposal);
 *   markup % is DERIVED from these, never stored.
 * - labor: clientUnitPrice only; appears on the Proposal alone.
 */
export const lineItems = pgTable('line_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  estimateId: uuid('estimate_id')
    .notNull()
    .references(() => estimates.id, { onDelete: 'cascade' }),
  kind: lineItemKindEnum('kind').notNull(),
  description: text('description').notNull(),
  modelNumber: text('model_number'), // material only
  vendorId: uuid('vendor_id').references(() => vendors.id), // material only
  catalogItemId: uuid('catalog_item_id').references(() => catalogItems.id),
  quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull().default('1'),
  wholesaleUnitCost: numeric('wholesale_unit_cost', { precision: 12, scale: 2 }), // material only
  clientUnitPrice: numeric('client_unit_price', { precision: 12, scale: 2 }),
  position: integer('position').notNull().default(0),
});

/* ------------------------------------------------------------------ */
/* Purchase Orders — per Vendor, post-approval (ADR 0001, 0004)        */
/* ------------------------------------------------------------------ */

export const purchaseOrders = pgTable('purchase_orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobId: uuid('job_id')
    .notNull()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => vendors.id),
  status: poStatusEnum('status').notNull().default('pending'),
  approvedById: uuid('approved_by_id').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Seeded from the Estimate's material lines by vendor, then independently
// editable (CSV import / templates per ADR 0004). sourceLineItemId links back.
export const purchaseOrderLines = pgTable('purchase_order_lines', {
  id: uuid('id').primaryKey().defaultRandom(),
  purchaseOrderId: uuid('purchase_order_id')
    .notNull()
    .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
  sourceLineItemId: uuid('source_line_item_id').references(() => lineItems.id, {
    onDelete: 'set null',
  }),
  description: text('description').notNull(),
  modelNumber: text('model_number'),
  quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull().default('1'),
  wholesaleUnitCost: numeric('wholesale_unit_cost', { precision: 12, scale: 2 }),
});

/* ------------------------------------------------------------------ */
/* Merchandise — per-Job installed-equipment record (ADR 0003)         */
/* ------------------------------------------------------------------ */

export const merchandise = pgTable('merchandise', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobId: uuid('job_id')
    .notNull()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  // Allocated from an Estimate material line; null for off-Estimate additions.
  sourceLineItemId: uuid('source_line_item_id').references(() => lineItems.id, {
    onDelete: 'set null',
  }),
  description: text('description').notNull(),
  quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull().default('1'),
  serialNumber: text('serial_number'),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
});

/* ------------------------------------------------------------------ */
/* Payments & Invoices — billable Jobs (ADR 0001, 0005, 0012)          */
/* ------------------------------------------------------------------ */

export const invoices = pgTable('invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobId: uuid('job_id')
    .notNull()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  kind: invoiceKindEnum('kind').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  status: invoiceStatusEnum('status').notNull().default('draft'),
  issuedAt: timestamp('issued_at', { withTimezone: true }),
  pdfUrl: text('pdf_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobId: uuid('job_id')
    .notNull()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  invoiceId: uuid('invoice_id').references(() => invoices.id),
  kind: paymentKindEnum('kind').notNull(), // deposit gates PM assignment
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  status: paymentStatusEnum('status').notNull().default('pending'),
  receivedAt: timestamp('received_at', { withTimezone: true }),
  recordedById: uuid('recorded_by_id').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/* ------------------------------------------------------------------ */
/* Workflow stage tracking (ADR 0002)                                  */
/* ------------------------------------------------------------------ */

/**
 * Stage definitions (the ~26 stages, their order) are FIXED IN CODE (ADR 0002)
 * and referenced here by `stage_key`. These tables hold only the
 * admin-configurable option values and the per-Job date-stamped records.
 */
export const stageOptions = pgTable('stage_options', {
  id: uuid('id').primaryKey().defaultRandom(),
  stageKey: text('stage_key').notNull(), // matches a code-defined stage
  label: text('label').notNull(),
  position: integer('position').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
});

// One record per stage occurrence on a Job; the date stamp is `completedAt`.
export const stageRecords = pgTable('stage_records', {
  id: uuid('id').primaryKey().defaultRandom(),
  stageKey: text('stage_key').notNull(),
  jobId: uuid('job_id')
    .notNull()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  completedById: uuid('completed_by_id').references(() => users.id),
  notApplicable: boolean('not_applicable').notNull().default(false),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Selected dropdown value(s) for a stage record (supports multi-select stages).
export const stageRecordSelections = pgTable(
  'stage_record_selections',
  {
    stageRecordId: uuid('stage_record_id')
      .notNull()
      .references(() => stageRecords.id, { onDelete: 'cascade' }),
    optionId: uuid('option_id')
      .notNull()
      .references(() => stageOptions.id, { onDelete: 'cascade' }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.stageRecordId, t.optionId] }),
  }),
);

/* ------------------------------------------------------------------ */
/* Notifications (ADR 0011) — in-app for staff Users                   */
/* ------------------------------------------------------------------ */

export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  message: text('message').notNull(),
  jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'cascade' }),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Lightweight audit of outbound email (staff + clients, who have no login).
export const emailMessages = pgTable('email_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  toAddress: text('to_address').notNull(),
  subject: text('subject').notNull(),
  jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
  sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
});

/* ------------------------------------------------------------------ */
/* Relations (for the relational query API)                            */
/* ------------------------------------------------------------------ */

export const clientsRelations = relations(clients, ({ one, many }) => ({
  defaultCategory: one(clientCategories, {
    fields: [clients.defaultCategoryId],
    references: [clientCategories.id],
  }),
  jobs: many(jobs),
}));

export const jobsRelations = relations(jobs, ({ one, many }) => ({
  client: one(clients, { fields: [jobs.clientId], references: [clients.id] }),
  category: one(clientCategories, {
    fields: [jobs.categoryId],
    references: [clientCategories.id],
  }),
  projectType: one(projectTypes, {
    fields: [jobs.projectTypeId],
    references: [projectTypes.id],
  }),
  productionType: one(productionTypes, {
    fields: [jobs.productionTypeId],
    references: [productionTypes.id],
  }),
  vp: one(users, { fields: [jobs.vpId], references: [users.id], relationName: 'jobVp' }),
  pm: one(users, { fields: [jobs.pmId], references: [users.id], relationName: 'jobPm' }),
  approver: one(users, {
    fields: [jobs.approverId],
    references: [users.id],
    relationName: 'jobApprover',
  }),
  estimate: one(estimates),
  proposal: one(proposals),
  assignments: many(jobAssignments),
  purchaseOrders: many(purchaseOrders),
  merchandise: many(merchandise),
  payments: many(payments),
  invoices: many(invoices),
  stageRecords: many(stageRecords),
}));

export const catalogItemsRelations = relations(catalogItems, ({ one }) => ({
  defaultVendor: one(vendors, {
    fields: [catalogItems.defaultVendorId],
    references: [vendors.id],
  }),
}));

export const estimateTemplatesRelations = relations(estimateTemplates, ({ one, many }) => ({
  projectType: one(projectTypes, {
    fields: [estimateTemplates.projectTypeId],
    references: [projectTypes.id],
  }),
  productionType: one(productionTypes, {
    fields: [estimateTemplates.productionTypeId],
    references: [productionTypes.id],
  }),
  lines: many(estimateTemplateLines),
}));

export const estimateTemplateLinesRelations = relations(estimateTemplateLines, ({ one }) => ({
  template: one(estimateTemplates, {
    fields: [estimateTemplateLines.templateId],
    references: [estimateTemplates.id],
  }),
  vendor: one(vendors, {
    fields: [estimateTemplateLines.vendorId],
    references: [vendors.id],
  }),
  catalogItem: one(catalogItems, {
    fields: [estimateTemplateLines.catalogItemId],
    references: [catalogItems.id],
  }),
}));

export const estimatesRelations = relations(estimates, ({ one, many }) => ({
  job: one(jobs, { fields: [estimates.jobId], references: [jobs.id] }),
  approvedBy: one(users, {
    fields: [estimates.approvedById],
    references: [users.id],
  }),
  lineItems: many(lineItems),
}));

export const proposalsRelations = relations(proposals, ({ one }) => ({
  job: one(jobs, { fields: [proposals.jobId], references: [jobs.id] }),
}));

export const lineItemsRelations = relations(lineItems, ({ one }) => ({
  estimate: one(estimates, {
    fields: [lineItems.estimateId],
    references: [estimates.id],
  }),
  vendor: one(vendors, { fields: [lineItems.vendorId], references: [vendors.id] }),
  catalogItem: one(catalogItems, {
    fields: [lineItems.catalogItemId],
    references: [catalogItems.id],
  }),
}));

export const poTemplatesRelations = relations(poTemplates, ({ many }) => ({
  lines: many(poTemplateLines),
}));

export const poTemplateLinesRelations = relations(poTemplateLines, ({ one }) => ({
  template: one(poTemplates, {
    fields: [poTemplateLines.templateId],
    references: [poTemplates.id],
  }),
  vendor: one(vendors, {
    fields: [poTemplateLines.vendorId],
    references: [vendors.id],
  }),
}));

export const purchaseOrdersRelations = relations(purchaseOrders, ({ one, many }) => ({
  job: one(jobs, { fields: [purchaseOrders.jobId], references: [jobs.id] }),
  vendor: one(vendors, {
    fields: [purchaseOrders.vendorId],
    references: [vendors.id],
  }),
  lines: many(purchaseOrderLines),
}));

export const purchaseOrderLinesRelations = relations(purchaseOrderLines, ({ one }) => ({
  purchaseOrder: one(purchaseOrders, {
    fields: [purchaseOrderLines.purchaseOrderId],
    references: [purchaseOrders.id],
  }),
  sourceLineItem: one(lineItems, {
    fields: [purchaseOrderLines.sourceLineItemId],
    references: [lineItems.id],
  }),
}));

export const merchandiseRelations = relations(merchandise, ({ one }) => ({
  job: one(jobs, { fields: [merchandise.jobId], references: [jobs.id] }),
  sourceLineItem: one(lineItems, {
    fields: [merchandise.sourceLineItemId],
    references: [lineItems.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  job: one(jobs, { fields: [payments.jobId], references: [jobs.id] }),
  invoice: one(invoices, { fields: [payments.invoiceId], references: [invoices.id] }),
}));

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  job: one(jobs, { fields: [invoices.jobId], references: [jobs.id] }),
  payments: many(payments),
}));

export const jobAssignmentsRelations = relations(jobAssignments, ({ one }) => ({
  job: one(jobs, { fields: [jobAssignments.jobId], references: [jobs.id] }),
  user: one(users, { fields: [jobAssignments.userId], references: [users.id] }),
}));

export const stageRecordsRelations = relations(stageRecords, ({ one, many }) => ({
  job: one(jobs, { fields: [stageRecords.jobId], references: [jobs.id] }),
  completedBy: one(users, {
    fields: [stageRecords.completedById],
    references: [users.id],
  }),
  selections: many(stageRecordSelections),
}));

export const stageRecordSelectionsRelations = relations(stageRecordSelections, ({ one }) => ({
  stageRecord: one(stageRecords, {
    fields: [stageRecordSelections.stageRecordId],
    references: [stageRecords.id],
  }),
  option: one(stageOptions, {
    fields: [stageRecordSelections.optionId],
    references: [stageOptions.id],
  }),
}));
