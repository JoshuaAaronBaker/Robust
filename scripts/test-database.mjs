import EmbeddedPostgres from 'embedded-postgres';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { hash } from 'bcryptjs';

const directory = await mkdtemp(path.join(tmpdir(), 'robust-test-'));
const port = Number(process.env.TEST_DB_PORT ?? 55432);
const pg = new EmbeddedPostgres({ databaseDir: directory, user: 'robust_test', password: 'local-test-only', port, persistent: false });
await pg.initialise();
await pg.start();
await pg.createDatabase('robust_test');
const url = `postgresql://robust_test:local-test-only@localhost:${port}/robust_test`;
const pool = new Pool({ connectionString: url });
await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
await pool.query('INSERT INTO users(email,name,password_hash,role,is_active) VALUES($1,$2,$3,$4,true)', ['admin@robust.local','Test admin',await hash('test-password',12),'admin']);
await pool.end();
await writeFile(path.join(directory,'connection.txt'),url,{mode:0o600});
console.log(`Isolated PostgreSQL ready on port ${port}. Connection file: ${directory}/connection.txt`);
async function stop() { await pg.stop(); process.exit(0); }
process.once('SIGINT',stop);process.once('SIGTERM',stop);
await new Promise(()=>{});
