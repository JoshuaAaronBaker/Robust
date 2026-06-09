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
 *   - 'projectType'    — Project Types (own admin page).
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

export interface StageDefinition {
  /** Stable identifier; referenced by stage_options.stage_key and stage_records.stage_key. */
  stageKey: string;
  /** Display number from docs/workflow.md. */
  number: number;
  /** Human-readable stage name. */
  name: string;
  /** Where this stage's dropdown choices come from. */
  dropdown: StageDropdown;
}

export const STAGES: readonly StageDefinition[] = [
  // Phase 1 — Intake & Estimate
  { stageKey: 'incoming_job', number: 1, name: 'Incoming Job', dropdown: 'none' },
  { stageKey: 'select_category', number: 2, name: 'Select Category', dropdown: 'category' },
  { stageKey: 'select_vp', number: 3, name: 'Select VP', dropdown: 'users' },
  { stageKey: 'select_pm', number: 4, name: 'Select P.M.', dropdown: 'users' },
  { stageKey: 'project_assessment', number: 5, name: 'Project Assessment', dropdown: 'config' },
  { stageKey: 'develop_estimate_worksheet', number: 6, name: 'Develop Estimate Worksheet', dropdown: 'config' },
  { stageKey: 'production_proposal_template', number: 7, name: 'Production Proposal Template', dropdown: 'productionType' },
  { stageKey: 'engineering_proposal_template', number: 8, name: 'Engineering Proposal Template', dropdown: 'projectType' },
  { stageKey: 'management_review_approval', number: 9, name: 'Management Review & Approval', dropdown: 'users' },
  { stageKey: 'convert_estimate_to_proposal', number: 10, name: 'Convert Estimate to Proposal', dropdown: 'users' },
  { stageKey: 'combine_estimate_with_proposal', number: 11, name: 'Combine Estimate with Proposal', dropdown: 'config' },
  { stageKey: 'forward', number: 13, name: 'Forward', dropdown: 'config' },

  // Phase 2 — Client Action
  { stageKey: 'notify_client', number: 14, name: 'Notify Client', dropdown: 'none' },
  { stageKey: 'receive_from_client', number: 15, name: 'Receive From Client', dropdown: 'none' },
  { stageKey: 'record_client_response', number: 16, name: 'Record Client Response', dropdown: 'config' },

  // Phase 3 — Work & Installation
  { stageKey: 'authorizing_project_manager', number: 17, name: 'Authorizing Project Manager', dropdown: 'config' },
  { stageKey: 'initiate_project', number: 18, name: 'Initiate Project', dropdown: 'config' },
  { stageKey: 'generate_purchase_orders', number: 19, name: 'Generate Purchase Order(s)', dropdown: 'none' },
  { stageKey: 'assign_team_members', number: 20, name: 'Assign Team Members', dropdown: 'users' },
  { stageKey: 'record_received_merchandise', number: 21, name: 'Record Received Merchandise', dropdown: 'none' },
  { stageKey: 'schedule_install_preassemble', number: 22, name: 'Schedule Install & Pre-assemble', dropdown: 'config' },
  { stageKey: 'notify_client_of_progress', number: 23, name: 'Notify Client of Progress', dropdown: 'config' },
  { stageKey: 'conduct_installation', number: 24, name: 'Conduct Installation', dropdown: 'config' },
  { stageKey: 'completion', number: 25, name: 'Completion', dropdown: 'config' },
  { stageKey: 'completed_job', number: 26, name: 'Completed Job', dropdown: 'config' },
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
