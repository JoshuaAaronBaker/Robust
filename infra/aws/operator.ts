import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BeginTransactionCommand, CommitTransactionCommand, ExecuteStatementCommand, RollbackTransactionCommand, type SqlParameter } from '@aws-sdk/client-rds-data';
import { AdminCreateUserCommand, AdminGetUserCommand, CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { createDataApiClient } from '../../lib/aws/data-api';

const client = createDataApiClient();
const config = () => ({ resourceArn: process.env.AWS_DATABASE_ARN!, secretArn: process.env.AWS_DATABASE_SECRET_ARN!, database: process.env.AWS_DATABASE_NAME! });
const param = (name: string, value: string): SqlParameter => ({ name, value: { stringValue: value } });
async function execute(sql: string, parameters: SqlParameter[] = [], transactionId?: string) {
  return client.send(new ExecuteStatementCommand({ ...config(), sql, parameters, transactionId }));
}
async function transaction<T>(run: (id: string) => Promise<T>) {
  const result = await client.send(new BeginTransactionCommand(config()));
  if (!result.transactionId) throw new Error('Database transaction could not be started');
  try {
    const value = await run(result.transactionId);
    await client.send(new CommitTransactionCommand({ ...config(), transactionId: result.transactionId })); return value;
  } catch (error) {
    await client.send(new RollbackTransactionCommand({ ...config(), transactionId: result.transactionId })).catch(() => {}); throw error;
  }
}
async function migrate() {
  await execute('CREATE SCHEMA IF NOT EXISTS drizzle');
  await execute('CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)');
  return transaction(async id => {
    await execute('SELECT true FROM pg_advisory_xact_lock(76421001)', [], id);
    const journal = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as { entries: { tag: string; when: number }[] };
    const applied = await execute('SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at', [], id);
    const rows = new Map((applied.records ?? []).map(row => [Number(row[1].longValue ?? row[1].stringValue), row[0].stringValue]));
    let count = 0;
    for (const entry of journal.entries) {
      const source = readFileSync(`drizzle/${entry.tag}.sql`, 'utf8');
      const hash = createHash('sha256').update(source).digest('hex');
      if (rows.has(entry.when)) {
        if (rows.get(entry.when) !== hash) throw new Error('Previously applied migration has changed: '+entry.tag);
        continue;
      }
      if ([...rows.keys()].some(time => time > entry.when)) throw new Error('Migration journal is out of order');
      for (const statement of source.split('--> statement-breakpoint').filter(sql => sql.trim())) await execute(statement, [], id);
      await execute('INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES(:hash,CAST(:time AS bigint))', [param('hash',hash),param('time',String(entry.when))], id);
      count++;
    }
    return { applied: count };
  });
}

type OperatorEvent = { operation: 'migrate' | 'provision' | 'resend-invite'; email?: string; name?: string; role?: string; approver?: boolean; finance?: boolean; existingUserId?: string };
async function provision(event: OperatorEvent) {
  const email = event.email?.trim().toLowerCase(); const name = event.name?.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name || !['admin','general_manager','project_manager','employee'].includes(event.role ?? '')) throw new Error('Provide email, name and a valid role');
  const cognito = new CognitoIdentityProviderClient({ maxAttempts: 1 });
  const UserPoolId = process.env.COGNITO_USER_POOL_ID!;
  let user;
  try { user = await cognito.send(new AdminGetUserCommand({ UserPoolId, Username: email })); }
  catch (error) { if ((error as {name?:string}).name !== 'UserNotFoundException') throw error; }
  if (event.operation === 'resend-invite') {
    if (!user || user.UserStatus !== 'FORCE_CHANGE_PASSWORD') throw new Error('Only a pending invitation can be resent');
    await cognito.send(new AdminCreateUserCommand({ UserPoolId, Username: email, MessageAction: 'RESEND', DesiredDeliveryMediums: ['EMAIL'] }));
    return { invited: true };
  }
  // Suppress delivery until the application identity is committed. No email auto-linking.
  if (!user) {
    await cognito.send(new AdminCreateUserCommand({ UserPoolId, Username: email, MessageAction: 'SUPPRESS', UserAttributes: [{ Name: 'email', Value: email }, { Name: 'name', Value: name }, { Name: 'email_verified', Value: 'true' }] }));
    user = await cognito.send(new AdminGetUserCommand({ UserPoolId, Username: email }));
  }
  const subject = user.UserAttributes?.find(a => a.Name === 'sub')?.Value;
  if (!subject) throw new Error('Cognito identity is missing');
  const issuer = process.env.AUTH_COGNITO_ISSUER!;
  const result = await transaction(async id => {
    await execute('SELECT true FROM pg_advisory_xact_lock(76421002)', [], id);
    const link = await execute('SELECT user_id::text FROM identity_links WHERE tenant_id=:issuer AND object_id=:subject', [param('issuer',issuer),param('subject',subject)], id);
    if (link.records?.length) return { userId: link.records[0][0].stringValue!, existing: true };
    const existing = await execute('SELECT id::text FROM users WHERE lower(email)=:email', [param('email',email)], id);
    let userId = event.existingUserId;
    if (existing.records?.length) {
      if (!userId || existing.records[0][0].stringValue !== userId) throw new Error('Existing application account requires its verified existingUserId; it will not be relinked by email');
    } else {
      if (userId) throw new Error('Existing user ID and email do not match');
      userId = randomUUID();
      await execute('INSERT INTO users(id,email,name,role,is_active,is_approver,is_finance) VALUES(CAST(:id AS uuid),:email,:name,CAST(:role AS role),true,CAST(:approver AS boolean),CAST(:finance AS boolean))', [param('id',userId),param('email',email),param('name',name),param('role',event.role!),param('approver',String(event.approver === true)),param('finance',String(event.finance === true))], id);
    }
    await execute('INSERT INTO identity_links(user_id,tenant_id,object_id) VALUES(CAST(:id AS uuid),:issuer,:subject)', [param('id',userId),param('issuer',issuer),param('subject',subject)], id);
    return { userId, existing: false };
  });
  if (!result.existing && user.UserStatus === 'FORCE_CHANGE_PASSWORD') {
    await cognito.send(new AdminCreateUserCommand({ UserPoolId, Username: email, MessageAction: 'RESEND', DesiredDeliveryMediums: ['EMAIL'] }));
  }
  return result;
}
export async function handler(event: OperatorEvent) {
  if (event.operation === 'migrate') return migrate();
  if (event.operation === 'provision' || event.operation === 'resend-invite') return provision(event);
  throw new Error('Unsupported operation');
}
