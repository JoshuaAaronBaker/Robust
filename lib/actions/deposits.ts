'use server';
import { authorizeWork } from '@/lib/actions/job-workflow';

// Retain these exports for old clients, but never let a stale deposit form bypass Client PO authorization.
// Existing invoice and payment records remain available for historical reporting.
export async function setDepositAmount(_jobId: string, _form: FormData) {
  void _form;
  void _jobId;
  throw new Error('Deposits have been replaced by Client PO. Open the Client PO section.');
}
export async function recordDepositPayment(_jobId: string) {
  void _jobId;
  throw new Error('Deposits have been replaced by Client PO. Open the Client PO section.');
}
export async function authorizePm(jobId: string, form?: FormData) {
  const result = await authorizeWork(jobId, {}, form ?? new FormData());
  if (result.error) throw new Error(result.error);
}
