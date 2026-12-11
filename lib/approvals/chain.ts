export const APPROVAL_STEPS = ['Oscar', 'Ricardo', 'Tim', 'Ganim (CEO)'] as const;
export type ApprovalStep = { position: number; reviewerId: string; approvedAt: Date | null };

export function completeApprovalChain(steps: ApprovalStep[]) {
  return steps.length === 4 && new Set(steps.map(step => step.reviewerId)).size === 4 &&
    APPROVAL_STEPS.every((_, index) => steps.some(step => step.position === index && !!step.approvedAt));
}

export function currentApprovalStep(steps: ApprovalStep[]) {
  return [...steps].sort((a, b) => a.position - b.position).find(step => !step.approvedAt);
}
