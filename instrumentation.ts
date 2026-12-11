export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.DEPLOYMENT_ENV !== 'pilot') return;
  const required = ['DATABASE_URL', 'AUTH_SECRET', 'AUTH_URL', 'AUTH_MICROSOFT_ENTRA_ID_ID', 'AUTH_MICROSOFT_ENTRA_ID_SECRET', 'AUTH_MICROSOFT_ENTRA_ID_ISSUER', 'AZURE_STORAGE_ACCOUNT_URL', 'SMTP_HOST', 'SMTP_FROM'];
  const missing = required.filter(name => !process.env[name] || process.env[name]?.startsWith('@Microsoft.KeyVault'));
  if (missing.length) throw new Error('Pilot configuration is incomplete: '+missing.join(', '));
  if (process.env.AUTH_MODE !== 'entra') throw new Error('Pilot requires Microsoft sign-in');
  const issuer = process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER!;
  if (!/^https:\/\/login\.microsoftonline\.com\/[0-9a-f-]{36}\/v2\.0$/i.test(issuer)) throw new Error('Pilot requires a single Microsoft tenant');
}
