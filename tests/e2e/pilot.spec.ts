import { choose } from './choices';
import { test, expect, type Page } from '@playwright/test';
import { Pool } from 'pg';
async function login(page:Page,role:'admin'|'employee') {
  await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill(`browser-${role}@test.local`);await page.getByLabel('Password',{exact:true}).fill('browser-test-password');await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(/\/$/);
}
test('public login, private pages and production assets',async({page,request})=>{
  const logo=await request.get('/branding/rave-logo.png');expect(logo.status()).toBe(200);expect(logo.headers()['content-type']).toContain('image/png');
  const response=await request.get('/jobs',{maxRedirects:0});expect(response.status()).toBe(307);
  const failures:string[]=[];page.on('response',r=>{if(r.url().includes('/_next/')&&r.status()>=400) failures.push(r.url());});
  await login(page,'admin');await expect(page.getByText('Needs my action')).toBeVisible();expect(failures).toEqual([]);
});
test('employee service ticket from intake through coverage and completion',async({browser})=>{
  const employeeContext=await browser.newContext();const adminContext=await browser.newContext();
  const employee=await employeeContext.newPage();const admin=await adminContext.newPage();let jobId:string|undefined;
  try {
    await login(employee,'employee');await employee.goto('/jobs/new/service');
    await choose(employee, 'clientId', {label:'Browser Test Client'});
    await choose(employee, 'categoryId', {label:'Browser Maintenance'});
    await employee.getByRole('button', { name: 'Continue →', exact: true }).click();
    await choose(employee, 'nonBillableServiceCategory', 'conference_rooms');
    await choose(employee, 'nonBillableReason', 'conference_rooms/hardware_maintenance');
    await employee.getByLabel('What needs to be done?').fill('Browser test: inspect display');
    await employee.getByRole('button', { name: 'Continue →', exact: true }).click();
    await employee.getByRole('button',{name:'Submit service ticket'}).click();
    await expect(employee).toHaveURL(/\/jobs\/[0-9a-f-]{36}\/service/);const ticketUrl=employee.url();jobId=new URL(ticketUrl).pathname.split('/')[2];
    await employee.getByRole('link',{name:'labor',exact:true}).click();await expect(employee.getByText('Coverage must be approved before recording work.')).toBeVisible();
    await login(admin,'admin');await admin.goto(ticketUrl);await admin.getByRole('button',{name:'Save coverage decision'}).click();await expect(admin.getByText('Ready',{exact:true}).first()).toBeVisible();
    await employee.goto(ticketUrl+'?tab=labor');await employee.getByLabel('Work performed',{exact:true}).fill('Inspected HDMI connection');await employee.getByLabel('Actual hours',{exact:true}).fill('1.25');await employee.getByRole('button',{name:'Record work',exact:true}).click();await expect(employee.getByText('1.25 hours').first()).toBeVisible();
    await employee.getByRole('link',{name:'overview',exact:true}).click();await choose(employee, 'status', 'completed');await employee.getByLabel('Work summary / reason').fill('Verified display and cable');await employee.getByRole('button',{name:'Update ticket'}).click();await expect(employee.getByRole('heading',{name:'Work completed'})).toBeVisible();
    await employee.screenshot({path:'test-results/service-completed.png',fullPage:true});
  } finally {
    await employeeContext.close().catch(()=>{});await adminContext.close().catch(()=>{});
    if(jobId && /^[0-9a-f-]{36}$/.test(jobId)){const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});await pool.query('DELETE FROM jobs WHERE id=$1',[jobId]);await pool.end();}
  }
});

test('worksheet, immutable invoice PDF and per-job download authorization',async({browser})=>{
  const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
  const context=await browser.newContext();const otherContext=await browser.newContext();
  const page=await context.newPage();const other=await otherContext.newPage();
  let jobId:string|undefined;let categoryId:string|undefined;const reviewerIds:string[]=[];
  try {
    const adminId=(await pool.query("SELECT id FROM users WHERE email='browser-admin@test.local'")).rows[0].id;
    const clientId=(await pool.query("SELECT id FROM clients WHERE name='Browser Test Client' LIMIT 1")).rows[0].id;
    categoryId=(await pool.query("INSERT INTO client_categories(name,is_billable) VALUES('Browser billing',true) RETURNING id")).rows[0].id;
    jobId=(await pool.query("INSERT INTO jobs(client_id,category_id,status,client_po_required,contact_email) VALUES($1,$2,'estimating',false,'client@example.test') RETURNING id",[clientId,categoryId])).rows[0].id;
    const estimateId=(await pool.query("INSERT INTO estimates(job_id,labor_discount_type,labor_discount_value,tax_amount,shipping_amount) VALUES($1,'percent',20,10,5) RETURNING id",[jobId])).rows[0].id;
    await pool.query("INSERT INTO proposals(job_id,discount_type,discount_value) VALUES($1,'percent',10)",[jobId]);
    await pool.query("INSERT INTO line_items(estimate_id,kind,description,quantity,client_unit_price,wholesale_unit_cost) VALUES($1,'material','Browser display',1,100,50),($1,'labor','Install',2,50,NULL)",[estimateId]);
    await login(page,'admin');await page.goto(`/jobs/${jobId}/estimate`);
    await expect(page.getByRole('combobox')).toHaveCount(0);
    await page.getByRole('button', { name: '+ Add material', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Add material', exact: true })).toBeVisible();
    await page.getByRole('dialog', { name: 'Add material', exact: true }).getByLabel('Material description', { exact: true }).fill('Unsaved draft');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Edit material', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: 'test-results/worksheet-mobile-edit.png', fullPage: true });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    for (const section of ['Labor', 'Proposal', 'Summary', 'Materials']) {
      await page.getByRole('tab', { name: section, exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: 'test-results/worksheet-desktop.png', fullPage: true });

    await page.getByRole('tab',{name:'Summary',exact:true}).click();
    await page.getByRole('textbox',{name:'Review notes'}).fill('Browser review wording');
    await page.getByRole('button',{name:'Save wording / notes'}).click();
    await expect.poll(async()=>(await pool.query('SELECT notes FROM estimates WHERE id=$1',[estimateId])).rows[0].notes).toBe('Browser review wording');
    await page.getByRole('tab',{name:'Proposal',exact:true}).click();
    await page.getByLabel('Project title',{exact:true}).fill('Combined browser proposal');
    await page.getByLabel('Project scope',{exact:true}).fill('Install the display and configure the room.');
    await page.getByRole('button',{name:'Delivery',exact:true}).click();
    await page.getByLabel('Labor scope',{exact:true}).fill('Commission the system and train staff.');
    await page.getByRole('button',{name:'Save proposal details',exact:true}).click();
    await expect.poll(async()=>(await pool.query('SELECT content FROM proposals WHERE job_id=$1',[jobId])).rows[0].content?.title).toBe('Combined browser proposal');
    await page.getByRole('link',{name:'Preview proposal ↗',exact:true}).click();
    await expect(page.getByRole('region',{name:'Proposal scope and terms'})).toContainText('Commission the system and train staff.');
    await expect(page.getByRole('heading',{name:'Pricing',exact:true})).toBeVisible();
    await page.screenshot({path:'test-results/combined-proposal.png',fullPage:true});
    for(let i=0;i<4;i++) {
      const reviewer=(await pool.query("INSERT INTO users(email,role,is_approver) VALUES($1,'employee',true) RETURNING id",[`browser-review-${jobId}-${i}@test.local`])).rows[0].id;reviewerIds.push(reviewer);
      await pool.query('INSERT INTO estimate_approvals(estimate_id,position,reviewer_id,approved_at) VALUES($1,$2,$3,now())',[estimateId,i,reviewer]);
    }
    await pool.query('UPDATE estimates SET approved_at=now(),approved_by_id=$2 WHERE id=$1',[estimateId,reviewerIds[3]]);
    await pool.query("UPDATE jobs SET status='approved' WHERE id=$1",[jobId]);
    await page.goto(`/jobs/${jobId}/review`);
    await expect(page.getByRole('region',{name:'Proposal scope and terms'})).toContainText('Install the display and configure the room.');
    await page.getByRole('button',{name:'Release approved proposal'}).click();
    await expect.poll(async()=>(await pool.query('SELECT count(*)::int AS n FROM proposal_snapshots WHERE job_id=$1',[jobId])).rows[0].n).toBe(1);
    await pool.query("UPDATE proposals SET status='signed',signed_at=now() WHERE job_id=$1",[jobId]);
    await pool.query("UPDATE jobs SET status='in_progress' WHERE id=$1",[jobId]);
    await page.goto(`/jobs/${jobId}/billing`);await page.getByRole('button', { name: /^Create invoice/ }).click();await page.getByRole('spinbutton',{name:'Progress amount'}).fill('25');await page.getByRole('button',{name:'Issue invoice',exact:true}).click();
    const download=page.getByRole('link',{name:'Download issued PDF'});await expect(download).toBeVisible();
    const url=(await download.getAttribute('href'))!;
    const pdf=await context.request.get(url);expect(pdf.status()).toBe(200);expect(pdf.headers()['content-type']).toBe('application/pdf');const bytes=await pdf.body();expect(bytes.subarray(0,5).toString()).toBe('%PDF-');
    await login(other,'employee');expect((await otherContext.request.get(url)).status()).toBe(403);
    await pool.query('UPDATE users SET is_active=false WHERE id=$1',[adminId]);expect((await context.request.get(url)).status()).toBe(403);await pool.query('UPDATE users SET is_active=true WHERE id=$1',[adminId]);
    await expect((await context.request.get(url)).body()).resolves.toEqual(bytes);
    await page.getByRole('button',{name:'Send this invoice to the client',exact:true}).click();await page.getByRole('button',{name:/^Send RAVE-/}).click();await expect(page.getByRole('alert').filter({hasText:'not configured'})).toBeVisible();
    await page.reload();await expect(page.getByText(/Document or email configuration unavailable/)).toBeVisible();
    await page.screenshot({path:'test-results/project-billing.png',fullPage:true});
  } finally {
    await pool.query("UPDATE users SET is_active=true WHERE email='browser-admin@test.local'");
    if(jobId) await pool.query('DELETE FROM jobs WHERE id=$1',[jobId]);
    if(categoryId) await pool.query('DELETE FROM client_categories WHERE id=$1',[categoryId]);
    for(const id of reviewerIds)await pool.query('DELETE FROM users WHERE id=$1',[id]);
    await pool.end();await context.close().catch(()=>{});await otherContext.close().catch(()=>{});
  }
});
