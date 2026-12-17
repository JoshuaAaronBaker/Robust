import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
const client = new SecretsManagerClient({});
async function load(name) {
  const result = await client.send(new GetSecretValueCommand({ SecretId: process.env[name] }));
  if (!result.SecretString) throw new Error('Pilot secret is unavailable');
  return result.SecretString;
}
// Resolve secrets before importing Next.js/Auth.js, including middleware modules.
const [auth, origin] = await Promise.all([load('AUTH_SECRET_ARN'), load('ORIGIN_SECRET_ARN')]);
process.env.AUTH_SECRET = auth;
process.env.ROBUST_ORIGIN_SECRET = origin;
const application = await import('./index.mjs');
export const handler = application.handler;
