/**
 * Stage 16 "Record Client Response" semantics (ADR 0002/0004).
 *
 * The response options are an admin-configurable list (`stage_options` keyed by
 * `record_client_response`), but one of them — "Accepted/signed" — carries fixed
 * domain meaning: selecting it is the Client's approval, which signs the Proposal
 * and releases the Job into its work phase. Stage definitions are fixed in code,
 * so the option that triggers the gate is matched against this constant by label.
 *
 * Admins may add or reorder the other responses freely; renaming the accepted
 * option detaches the signing gate, so `scripts/seed-stage-options.ts` seeds the
 * canonical labels and admins are expected to keep this one intact.
 */

export const RECORD_CLIENT_RESPONSE_STAGE = 'record_client_response';

/** The canonical stage-16 options, seeded for a fresh install. */
export const CLIENT_RESPONSE_OPTIONS = [
  'Accepted/signed',
  'Has questions',
  'Awaiting response',
] as const;

/** The one response that signs the Proposal and releases the Job to work. */
export const ACCEPTED_RESPONSE_LABEL = 'Accepted/signed';

/** Whether a chosen response label is the "Accepted/signed" approval. */
export function isAcceptedResponse(label: string): boolean {
  return label.trim().toLowerCase() === ACCEPTED_RESPONSE_LABEL.toLowerCase();
}
