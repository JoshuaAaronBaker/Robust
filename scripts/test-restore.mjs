import { Pool } from 'pg';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { config } from 'dotenv';
config({ path: '.env.test.local', quiet: true });
const source = process.env.TEST_DATABASE_URL;
if (!source || !/^robust_test(?:_[a-z0-9_]+)?$/.test(new URL(source).pathname.slice(1))) throw new Error('Restore rehearsal only supports an isolated test database');
const folder = await mkdtemp(path.join(tmpdir(), 'robust-restore-'));
const name = `robust_test_restore_${Date.now()}`;
const target = new URL(source); target.pathname = `/${name}`;
const sourcePool = new Pool({connectionString: source});
const bin = process.env.POSTGRES_BIN ?? '';
const command = name => bin ? path.join(bin, name) : name;
const dump = path.join(folder,'backup.dump');
let restored;
try {
  execFileSync(command('pg_dump'), ['--format=custom', '--file',dump,source], {stdio:'pipe'});
  await sourcePool.query(`CREATE DATABASE "${name}"`);
  execFileSync(command('pg_restore'), ['--no-owner','--exit-on-error','--dbname',target.toString(),dump], {stdio:'pipe'});
  restored = new Pool({connectionString:target.toString()});
  const tables = (await sourcePool.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows;
  for (const {tablename} of tables) {
    if(!/^[a-z_]+$/.test(tablename)) throw new Error('Unexpected table');
    const query = `SELECT count(*)::int AS count FROM "${tablename}"`;
    const a = (await sourcePool.query(query)).rows[0].count;
    const b = (await restored.query(query)).rows[0].count;
    if (a !== b) throw new Error(`Restore count mismatch: ${tablename}`);
  }
  const docs = (await restored.query('SELECT storage_key,sha256 FROM documents')).rows;
  for (const doc of docs) {
    const bytes = await readFile(path.join(process.env.DOCUMENT_ROOT ?? path.join(tmpdir(),'robust-test-documents'),doc.storage_key));
    if(createHash('sha256').update(bytes).digest('hex') !== doc.sha256) throw new Error('Restored document checksum mismatch');
  }
  console.log(`Restored ${tables.length} tables and verified ${docs.length} retained document references in ${name}. Backup: ${dump}`);
} finally {
  if(restored) await restored.end();
  await sourcePool.end();
}
