import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { prepareDirectUpload, verifyUploadTicket, putS3Bytes, getS3Bytes } from '@/lib/storage/s3';
import { resolveUploadedFile } from '@/lib/storage/uploads';
const jobId = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';
beforeEach(() => {
  vi.stubEnv('DOCUMENT_STORAGE', 's3'); vi.stubEnv('AWS_DOCUMENT_BUCKET','private-pilot-documents');
  vi.stubEnv('AUTH_SECRET','test-upload-signing-secret-at-least-32-characters');
  vi.stubEnv('AWS_REGION','us-east-1'); vi.stubEnv('AWS_ACCESS_KEY_ID','test-only'); vi.stubEnv('AWS_SECRET_ACCESS_KEY','test-only');
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); });
const upload = (size = 8) => prepareDirectUpload({ jobId, actorId, kind:'proposals', filename:'signed.pdf', contentType:'application/pdf', size });
describe('AWS direct documents', () => {
  it('binds upload authorization to the employee, job and purpose, with expiry', async () => {
    const result = await upload();
    expect(result.url).toContain('private-pilot-documents');
    expect(verifyUploadTicket(result.token,jobId,actorId,'proposals').key).toMatch(/^staging\//);
    expect(() => verifyUploadTicket(result.token,jobId,'another-user','proposals')).toThrow();
    expect(() => verifyUploadTicket(result.token,'another-job',actorId,'proposals')).toThrow();
    expect(() => verifyUploadTicket(result.token,jobId,actorId,'client-pos')).toThrow();
    expect(() => verifyUploadTicket('tampered.'+result.token,jobId,actorId,'proposals')).toThrow();
    vi.useFakeTimers(); vi.setSystemTime(Date.now()+16*60*1000);
    expect(() => verifyUploadTicket(result.token,jobId,actorId,'proposals')).toThrow(/expired/);
  });
  it('rejects invalid sizes/types and enforces an exact signed upload size', async () => {
    await expect(upload(0)).rejects.toThrow(); await expect(upload(10*1024*1024+1)).rejects.toThrow();
    const signed = await upload(10*1024*1024);
    const policy = JSON.parse(Buffer.from(signed.fields.Policy,'base64').toString());
    expect(policy.conditions).toContainEqual(['content-length-range',10*1024*1024,10*1024*1024]);
    await expect(prepareDirectUpload({jobId,actorId,kind:'proposals',filename:'bad.html',contentType:'text/html',size:10})).rejects.toThrow();
  });
  it('resolves uploaded bytes without sending the original file through the action', async () => {
    const result = await upload(); const form = new FormData(); form.set('documentUploadToken',result.token);
    const mock = vi.spyOn(S3Client.prototype,'send').mockResolvedValue({ ContentLength:8, Body:{ transformToByteArray:async()=>Buffer.from('%PDF-123') } } as never);
    const file = await resolveUploadedFile(form,jobId,'proposals',actorId);
    expect(file?.name).toBe('signed.pdf'); expect(await file?.text()).toBe('%PDF-123');
    mock.mockResolvedValue({ContentLength:9} as never);
    await expect(resolveUploadedFile(form,jobId,'proposals',actorId)).rejects.toThrow(/size/);
  });
  it('makes final document writes conditional so issued files cannot be overwritten', async () => {
    const mock = vi.spyOn(S3Client.prototype,'send').mockResolvedValue({} as never);
    await putS3Bytes('job/immutable-id',Buffer.from('%PDF-123'),'application/pdf');
    const command = mock.mock.calls[0][0] as PutObjectCommand;
    expect(command.input.IfNoneMatch).toBe('*'); expect(command.input.ChecksumAlgorithm).toBe('SHA256');
    mock.mockResolvedValue({ContentLength:11*1024*1024} as never);
    await expect(getS3Bytes('job/bad')).rejects.toThrow(/size/);
  });
});
