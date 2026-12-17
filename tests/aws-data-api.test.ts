import { afterAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { RDSDataClient, type ExecuteStatementCommandInput, type Field } from '@aws-sdk/client-rds-data';
import { drizzle } from 'drizzle-orm/aws-data-api/pg';
import { eq } from 'drizzle-orm';
import * as schema from '@/lib/db/schema';

// Exercise Drizzle's actual AWS driver against PostgreSQL through a Data API
// protocol test double. Hosted IAM/network/resume behavior remains a cloud gate.
let pool = new Pool({connectionString:process.env.TEST_DATABASE_URL});
const connections = new Map<string,PoolClient>();
const calls:string[]=[];
const transport = { async send(command: {constructor:{name:string};input:ExecuteStatementCommandInput}) {
  const type = command.constructor.name; const input=command.input;
  calls.push(type);
  if(type==='BeginTransactionCommand') {const client=await pool.connect();await client.query('BEGIN');const id=randomUUID();connections.set(id,client);return {transactionId:id};}
  if(type==='CommitTransactionCommand'||type==='RollbackTransactionCommand') {const client=connections.get(input.transactionId!)!;await client.query(type==='CommitTransactionCommand'?'COMMIT':'ROLLBACK');client.release();connections.delete(input.transactionId!);return {};}
  const values:unknown[]=[];
  const sql=input.sql!.replace(/(?<!:):([a-zA-Z0-9_]+)/g,(_,name:string)=>{
    const parameter=input.parameters?.find(p=>p.name===name);if(!parameter)throw new Error('Missing parameter '+name);
    const v=parameter.value!;values.push(v.isNull?null:v.stringValue??v.longValue??v.doubleValue??v.booleanValue);
    return '$'+values.length;
  });
  const result=await (input.transactionId?connections.get(input.transactionId)!:pool).query({text:sql,values,rowMode:'array'});
  const field=(value:unknown):Field => value===null?{isNull:true}:typeof value==='boolean'?{booleanValue:value}:typeof value==='number'?{doubleValue:value}:{stringValue:value instanceof Date?value.toISOString():typeof value==='object'?JSON.stringify(value):String(value)};
  return {records:result.rows.map(row=>row.map(field)),columnMetadata:result.fields.map(f=>({name:f.name})),numberOfRecordsUpdated:result.rowCount};
} } as unknown as RDSDataClient;
const db=drizzle({client:transport,database:'test',resourceArn:'test',secretArn:'test',schema});
afterAll(async()=>{for(const connection of connections.values()){await connection.query('ROLLBACK');connection.release();}await pool.end();});
describe('AWS database driver compatibility',()=>{
  it('preserves typed rows, relational reads, row locks, commit and rollback',async()=>{
    const id=randomUUID();const name='Data API test '+id;
    try {
      await db.transaction(async tx=>{
        await tx.insert(schema.clientCategories).values({id,name,isBillable:true});
        const [row]=await tx.select().from(schema.clientCategories).where(eq(schema.clientCategories.id,id)).for('update');
        expect(row.isBillable).toBe(true);
        await tx.update(schema.clientCategories).set({name:name+' saved'}).where(eq(schema.clientCategories.id,id));
      });
      expect((await db.query.clientCategories.findFirst({where:eq(schema.clientCategories.id,id)}))?.name).toBe(name+' saved');
      await expect(db.transaction(async tx=>{await tx.update(schema.clientCategories).set({name:'bad update'}).where(eq(schema.clientCategories.id,id));throw new Error('cancel');})).rejects.toThrow('cancel');
      expect((await db.query.clientCategories.findFirst({where:eq(schema.clientCategories.id,id)}))?.name).toBe(name+' saved');
      expect(calls).toContain('CommitTransactionCommand');expect(calls).toContain('RollbackTransactionCommand');
    } finally {await db.delete(schema.clientCategories).where(eq(schema.clientCategories.id,id));}
  });
});


it('runs the AWS release migrations from empty, then verifies their immutable journal', async()=>{
  const control=pool;const name='robust_test_aws_'+randomUUID().replaceAll('-','');
  await control.query(`CREATE DATABASE "${name}"`);
  const url=new URL(process.env.TEST_DATABASE_URL!);url.pathname='/'+name;
  pool=new Pool({connectionString:url.toString()});
  try {
    vi.doMock('@/lib/aws/data-api',()=>({createDataApiClient:()=>transport}));
    const {handler}=await import('../infra/aws/operator');
    const first=await handler({operation:'migrate'});
    expect(first).toEqual({applied:11});
    expect(await handler({operation:'migrate'})).toEqual({applied:0});
    expect((await pool.query('SELECT count(*)::int AS count FROM approval_route')).rows[0].count).toBe(0);
    await pool.query('SELECT 1 FROM billing_invoices LIMIT 0');
    await pool.query("UPDATE drizzle.__drizzle_migrations SET hash='changed' WHERE id=1");
    await expect(handler({operation:'migrate'})).rejects.toThrow(/changed/);
  } finally {
    await pool.end();pool=control;
    await control.query(`DROP DATABASE "${name}"`);
    vi.doUnmock('@/lib/aws/data-api');
  }
});
