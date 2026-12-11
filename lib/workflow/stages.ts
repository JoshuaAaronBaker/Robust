/**
 * The fixed workflow stages (ADR 0002).
 *
 * Stage definitions — their keys, order, and names — are FIXED IN CODE and are
 * NOT admin-editable. Admins configure only the dropdown *option values* used
 * within a stage (the `stage_options` table), and only for stages whose
 * `dropdown` is `'config'`.
 *
 * The `dropdown` discriminator tells the rest of the app where a stage's
 * choices come from:
 *   - 'config'         — a generic admin-editable option list, managed by the
 *                        Stage Options admin page and stored in `stage_options`
 *                        keyed by `stage_key`.
 *   - 'category'       — Client Categories (own admin page; drives the billable
 *                        fork — ADR 0005).
 *   - 'projectType'    — Project Categories (own admin page).
 *   - 'productionType' — Production Types (own admin page).
 *   - 'users'          — a live User-picker (ADR 0006), not configurable here.
 *   - 'none'           — free fields, file upload, or derived data; no dropdown.
 *
 * `stageKey` values are stable identifiers and must never change once a
 * `stage_options` row or `stage_records` row references them. The numeric
 * `number` mirrors docs/workflow.md (note: 12 is intentionally absent there).
 */

export type StageDropdown =
  | 'config'
  | 'category'
  | 'projectType'
  | 'productionType'
  | 'users'
  | 'none';

/**
 * Workflow phases (docs/workflow.md). The 26 stages span three phases; a fourth,
 * **Collections**, is driven by invoices/payments (job status), not stage_records
 * (ADR 0001/0012) — so no stage carries it. The progress bar shows all four.
 */
export type StagePhaseKey = 'intake_estimate' | 'client_action' | 'work_installation';
export type PhaseKey = StagePhaseKey | 'collections';

export interface PhaseDefinition {
  key: PhaseKey;
  name: string;
  /** True when the phase is backed by stage_records (the first three). */
  stageBacked: boolean;
}

export const PHASES: readonly PhaseDefinition[] = [
  { key: 'intake_estimate', name: 'Intake & Estimate', stageBacked: true },
  { key: 'client_action', name: 'Client Action', stageBacked: true },
  { key: 'work_installation', name: 'Work & Installation', stageBacked: true },
  { key: 'collections', name: 'Collections', stageBacked: false },
] as const;

export interface StageDefinition {
  /** Stable identifier; referenced by stage_options.stage_key and stage_records.stage_key. */
  stageKey: string;
  /** Display number from docs/workflow.md. */
  number: number;
  /** Human-readable stage name. */
  name: string;
  /** Where this stage's dropdown choices come from. */
  dropdown: StageDropdown;
  /** Which workflow phase this stage belongs to (docs/workflow.md). */
  phase: StagePhaseKey;
}

export const STAGES: readonly StageDefinition[] = [
  // Phase 1 — Intake & Estimate
  { stageKey: 'incoming_job', number: 1, name: 'Incoming Job', dropdown: 'none', phase: 'intake_estimate' },
  { stageKey: 'select_category', number: 2, name: 'Select Category', dropdown: 'category', phase: 'intake_estimate' },
  { stageKey: 'select_vp', number: 3, name: 'Select VP', dropdown: 'users', phase: 'intake_estimate' },
  { stageKey: 'select_pm', number: 4, name: 'Select P.M.', dropdown: 'users', phase: 'intake_estimate' },
  { stageKey: 'project_assessment', number: 5, name: 'Project Assessment', dropdown: 'config', phase: 'intake_estimate' },
  { stageKey: 'develop_estimate_worksheet', number: 6, name: 'Develop Estimate Worksheet', dropdown: 'config', phase: 'intake_estimate' },
  { stageKey: 'production_proposal_template', number: 7, name: 'Production Proposal Template', dropdown: 'productionType', phase: 'intake_estimate' },
  { stageKey: 'engineering_proposal_template', number: 8, name: 'Engineering Proposal Template', dropdown: 'projectType', phase: 'intake_estimate' },
  { stageKey: 'management_review_approval', number: 9, name: 'Management Review & Approval', dropdown: 'users', phase: 'intake_estimate' },
  { stageKey: 'convert_estimate_to_proposal', number: 10, name: 'Convert Estimate to Proposal', dropdown: 'users', phase: 'intake_estimate' },
  { stageKey: 'combine_estimate_with_proposal', number: 11, name: 'Combine Estimate with Proposal', dropdown: 'config', phase: 'intake_estimate' },
  { stageKey: 'forward', number: 13, name: 'Forward', dropdown: 'config', phase: 'intake_estimate' },

  // Phase 2 — Client Action
  { stageKey: 'notify_client', number: 14, name: 'Notify Client', dropdown: 'none', phase: 'client_action' },
  { stageKey: 'receive_from_client', number: 15, name: 'Receive From Client', dropdown: 'none', phase: 'client_action' },
  { stageKey: 'record_client_response', number: 16, name: 'Record Client Response', dropdown: 'config', phase: 'client_action' },

  // Phase 3 — Work & Installation
  { stageKey: 'authorizing_project_manager', number: 17, name: 'Authorizing Project Manager', dropdown: 'config', phase: 'work_installation' },
  { stageKey: 'initiate_project', number: 18, name: 'Initiate Project', dropdown: 'config', phase: 'work_installation' },
  { stageKey: 'generate_purchase_orders', number: 19, name: 'Generate Purchase Order(s)', dropdown: 'none', phase: 'work_installation' },
  { stageKey: 'assign_team_members', number: 20, name: 'Assign Team Members', dropdown: 'users', phase: 'work_installation' },
  { stageKey: 'record_received_merchandise', number: 21, name: 'Record Received Merchandise', dropdown: 'none', phase: 'work_installation' },
  { stageKey: 'schedule_install_preassemble', number: 22, name: 'Schedule Install & Pre-assemble', dropdown: 'config', phase: 'work_installation' },
  { stageKey: 'notify_client_of_progress', number: 23, name: 'Notify Client of Progress', dropdown: 'config', phase: 'work_installation' },
  { stageKey: 'conduct_installation', number: 24, name: 'Conduct Installation', dropdown: 'config', phase: 'work_installation' },
  { stageKey: 'completion', number: 25, name: 'Completion', dropdown: 'config', phase: 'work_installation' },
  { stageKey: 'completed_job', number: 26, name: 'Completed Job', dropdown: 'config', phase: 'work_installation' },
] as const;

/** Stages whose dropdown option values are admin-editable via the Stage Options page. */
export const CONFIGURABLE_STAGES: readonly StageDefinition[] = STAGES.filter(
  (s) => s.dropdown === 'config',
);

/** Look up a stage definition by its stable key. */
export function getStage(stageKey: string): StageDefinition | undefined {
  return STAGES.find((s) => s.stageKey === stageKey);
}

/** Whether a stage key is a known, admin-configurable stage. */
export function isConfigurableStageKey(stageKey: string): boolean {
  return CONFIGURABLE_STAGES.some((s) => s.stageKey === stageKey);
}

/** The phase a stage key belongs to (undefined for an unknown key). */
export function phaseOfStage(stageKey: string): StagePhaseKey | undefined {
  return getStage(stageKey)?.phase;
}

/** The stages in a phase, in workflow order. */
export function stagesInPhase(phase: StagePhaseKey): StageDefinition[] {
  return STAGES.filter((s) => s.phase === phase);
}

/** Order index of a phase within PHASES (0-based); -1 if unknown. */
export function phaseIndex(phase: PhaseKey): number {
  return PHASES.findIndex((p) => p.key === phase);
}
