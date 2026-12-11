export const DEFAULT_ASSESSMENT = ['Site visit', 'Room / site photos', 'Measurements', 'Floor plan or sketch', 'Client requirements', 'Proposed equipment and installation notes'];
export const PREPARATION_LABELS = { admin_intake: 'Admin intake', assessment: 'Site assessment', employee_draft: 'Employee worksheet draft', pm_review: 'PM worksheet review' } as const;
export function jobIsBillable(job: { isBillable?: boolean | null; category?: { isBillable: boolean } | null }) {
  return job.isBillable ?? job.category?.isBillable ?? false;
}
export function preparationStep(job: { status: string; preparationStatus?: keyof typeof PREPARATION_LABELS | null }) {
  return ['intake', 'estimating'].includes(job.status) ? job.preparationStatus : null;
}
