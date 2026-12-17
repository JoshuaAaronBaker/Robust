import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const client = new S3Client({});
export const s3Enabled = () => process.env.DOCUMENT_STORAGE === 's3';
const bucket = () => {
  if (!process.env.AWS_DOCUMENT_BUCKET) throw new Error('Private document bucket is not configured');
  return process.env.AWS_DOCUMENT_BUCKET;
};
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const documentTypes = ['application/pdf', 'image/png', 'image/jpeg'];
type UploadTicket = { key: string; jobId: string; actorId: string; kind: string; filename: string; contentType: string; size: number; expires: number };
function signature(payload: string) {
  if (!process.env.AUTH_SECRET) throw new Error('Upload signing is not configured');
  return createHmac('sha256', process.env.AUTH_SECRET).update(payload).digest();
}
export function verifyUploadTicket(token: string, jobId: string, actorId: string, kind: string): UploadTicket {
  const [payload, sig, extra] = token.split('.');
  if (!payload || !sig || extra || token.length > 4096) throw new Error('Invalid upload');
  const actual = Buffer.from(sig, 'base64url'); const expected = signature(payload);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error('Invalid upload');
  const data: UploadTicket = JSON.parse(Buffer.from(payload, 'base64url').toString());
  if (data.actorId !== actorId || data.jobId !== jobId || data.kind !== kind || data.expires < Date.now() || !data.key.startsWith(`staging/${jobId}/`)) throw new Error('Upload expired or belongs to another job or user');
  return data;
}
export async function prepareDirectUpload(input: Omit<UploadTicket, 'key' | 'expires'>) {
  if (!s3Enabled()) throw new Error('Direct uploads are not enabled');
  if (!documentTypes.includes(input.contentType) || !Number.isInteger(input.size) || input.size < 1 || input.size > MAX_DOCUMENT_BYTES || input.filename.length > 200) throw new Error('Choose a PDF, PNG or JPEG up to 10 MB');
  const data: UploadTicket = { ...input, key: `staging/${input.jobId}/${randomUUID()}`, expires: Date.now() + 15 * 60 * 1000 };
  const post = await createPresignedPost(client, {
    Bucket: bucket(), Key: data.key, Expires: 900,
    Fields: { 'Content-Type': data.contentType },
    Conditions: [['content-length-range', data.size, data.size], ['eq', '$Content-Type', data.contentType]],
  });
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  return { ...post, token: `${payload}.${signature(payload).toString('base64url')}` };
}
export async function getS3Bytes(key: string, expectedSize?: number) {
  const result = await client.send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  if (!result.Body || !result.ContentLength || result.ContentLength > MAX_DOCUMENT_BYTES || (expectedSize !== undefined && expectedSize !== result.ContentLength)) throw new Error('Document size is invalid');
  return Buffer.from(await result.Body.transformToByteArray());
}
export async function putS3Bytes(key: string, bytes: Buffer, contentType: string) {
  await client.send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: bytes, ContentType: contentType, IfNoneMatch: '*', ChecksumAlgorithm: 'SHA256' }));
}
export async function deleteS3Bytes(key: string) {
  await client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}
export async function signedDocumentUrl(key: string, filename: string, contentType: string) {
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket(), Key: key, ResponseContentType: contentType, ResponseContentDisposition: `attachment; filename="${filename}"`, ResponseCacheControl: 'private, no-store' }), { expiresIn: 60 });
}
