import type { NextAuthConfig } from 'next-auth';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
const captured = vi.hoisted(()=>({ config: null as NextAuthConfig | null }));
vi.mock('next-auth',()=>({default:(config:NextAuthConfig)=>{captured.config=config;return {auth:vi.fn(),handlers:{},signIn:vi.fn(),signOut:vi.fn()};}}));
import '@/lib/auth';
import pool, { db } from '@/lib/db';
import { identityLinks, users } from '@/lib/db/schema';
const id=randomUUID(); const subject=randomUUID(); const issuer='https://cognito-idp.us-east-1.amazonaws.com/us-east-1_TestPool';
beforeAll(async()=>{
  await db.insert(users).values({id,email:`aws-auth-${id}@example.test`,name:'AWS invited employee',role:'employee'});
  await db.insert(identityLinks).values({userId:id,tenantId:issuer,objectId:subject});
});
afterEach(()=>vi.unstubAllEnvs());
afterAll(async()=>{await db.delete(identityLinks).where(eq(identityLinks.userId,id));await db.delete(users).where(eq(users.id,id));await pool.end();});
async function signIn(provider:string, profile:Record<string,unknown>) {
  vi.stubEnv('AUTH_MODE','cognito');vi.stubEnv('AUTH_COGNITO_ISSUER',issuer);vi.stubEnv('DEPLOYMENT_ENV','pilot');
  const callback=captured.config!.callbacks!.signIn!;
  const user={id:'external-id'};
  const allowed=await callback({user,account:{provider,type:'oidc',providerAccountId:subject},profile} as Parameters<typeof callback>[0]);
  return {allowed,user};
}
describe('AWS staff identity',()=>{
  it('requires the configured issuer and a prelinked subject; email matching is insufficient',async()=>{
    expect((await signIn('cognito',{iss:issuer,sub:subject,email_verified:true})).allowed).toBe(true);
    expect((await signIn('cognito',{iss:issuer,sub:subject,email_verified:true})).user.id).toBe(id);
    expect((await signIn('cognito',{iss:issuer,sub:'unlinked',email_verified:true,email:`aws-auth-${id}@example.test`})).allowed).toBe(false);
    expect((await signIn('cognito',{iss:'https://another-pool',sub:subject,email_verified:true})).allowed).toBe(false);
    expect((await signIn('cognito',{iss:issuer,sub:subject,email_verified:false})).allowed).toBe(false);
    expect((await signIn('credentials',{})).allowed).toBe(false);
    expect((await signIn('microsoft-entra-id',{})).allowed).toBe(false);
  });
  it('rejects a deactivated staff member even with a valid Cognito identity',async()=>{
    await db.update(users).set({isActive:false}).where(eq(users.id,id));
    expect((await signIn('cognito',{iss:issuer,sub:subject,email_verified:true})).allowed).toBe(false);
  });
});
