export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.DEPLOYMENT_ENV !== 'pilot') return;
  const aws = process.env.HOSTING_PROVIDER === 'aws';
  const required = aws
    ? ['AUTH_SECRET', 'AUTH_URL', 'AUTH_COGNITO_ID', 'AUTH_COGNITO_ISSUER', 'AWS_DATABASE_ARN', 'AWS_DATABASE_SECRET_ARN', 'AWS_DATABASE_NAME', 'AWS_DOCUMENT_BUCKET', 'SES_FROM']
    : ['DATABASE_URL', 'AUTH_SECRET', 'AUTH_URL', 'AUTH_MICROSOFT_ENTRA_ID_ID', 'AUTH_MICROSOFT_ENTRA_ID_SECRET', 'AUTH_MICROSOFT_ENTRA_ID_ISSUER', 'AZURE_STORAGE_ACCOUNT_URL', 'SMTP_HOST', 'SMTP_FROM'];
  const missing = required.filter(name => !process.env[name] || process.env[name]?.startsWith('@Microsoft.KeyVault'));
  if (missing.length) throw new Error('Pilot configuration is incomplete: '+missing.join(', '));
  if (aws) {
    if (process.env.AUTH_MODE !== 'cognito' || process.env.DB_DRIVER !== 'data-api' || process.env.DOCUMENT_STORAGE !== 's3' || process.env.EMAIL_PROVIDER !== 'ses') throw new Error('AWS pilot requires Cognito, Data API, S3 and SES');
    if (!/^https:\/\/cognito-idp\.[a-z0-9-]+\.amazonaws\.com\/[a-z0-9-]+_[A-Za-z0-9]+$/.test(process.env.AUTH_COGNITO_ISSUER!)) throw new Error('Invalid Cognito issuer');
  } else {
    if (process.env.AUTH_MODE !== 'entra') throw new Error('Pilot requires Microsoft sign-in');
    if (!/^https:\/\/login\.microsoftonline\.com\/[0-9a-f-]{36}\/v2\.0$/i.test(process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER!)) throw new Error('Pilot requires a single Microsoft tenant');
  }
}
