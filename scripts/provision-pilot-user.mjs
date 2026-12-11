import { Pool } from 'pg';
// Intentionally no dotenv loading: operator must explicitly select the environment.
const [email, name, role, tenantId, objectId] = process.argv.slice(2);
if (!email || !name || !['admin','general_manager','project_manager','employee'].includes(role) || !/^[0-9a-f-]{36}$/i.test(tenantId ?? '') || !/^[0-9a-f-]{36}$/i.test(objectId ?? '')) throw new Error('Usage: DATABASE_URL=... node scripts/provision-pilot-user.mjs email name role tenant-id object-id');
if (!process.env.DATABASE_URL) throw new Error('Select DATABASE_URL explicitly');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  // Existing users are not silently relinked by email. Confirm their UUID explicitly.
  let userId = process.env.EXISTING_USER_ID;
  if (userId) {
    const { rows } = await client.query('SELECT id FROM users WHERE id=$1 AND email=$2', [userId,email]);
    if (!rows.length) throw new Error('Existing user ID and email do not match');
  } else {
    const { rows } = await client.query('INSERT INTO users(email,name,role,is_active) VALUES($1,$2,$3,true) RETURNING id',[email,name,role]);userId=rows[0].id;
  }
  await client.query('INSERT INTO identity_links(user_id,tenant_id,object_id) VALUES($1,$2,$3)',[userId,tenantId,objectId]);
  await client.query('COMMIT');console.log('Approved pilot identity linked. Set Approver/Finance capabilities in Admin as needed.');
} catch (error) { await client.query('ROLLBACK');throw error; } finally { client.release();await pool.end(); }
