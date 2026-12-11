import { Pool } from 'pg';
import { hash } from 'bcryptjs';
export default async function setup() {
  const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
  try {
    for(const [email,role] of [['browser-admin@test.local','admin'],['browser-employee@test.local','employee'],['browser-pm@test.local','project_manager']]) {
      await pool.query('INSERT INTO users(email,name,password_hash,role,is_active) VALUES($1,$2,$3,$4,true) ON CONFLICT(email) DO UPDATE SET password_hash=excluded.password_hash,is_active=true', [email,email,await hash('browser-test-password',10),role]);
    }
    await pool.query("INSERT INTO clients(name) SELECT 'Browser Test Client' WHERE NOT EXISTS(SELECT 1 FROM clients WHERE name='Browser Test Client')");
    await pool.query("INSERT INTO client_categories(name,is_billable) SELECT 'Browser Maintenance',false WHERE NOT EXISTS(SELECT 1 FROM client_categories WHERE name='Browser Maintenance')");
  } finally {await pool.end();}
}
