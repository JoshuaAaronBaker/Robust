import NextAuth from 'next-auth';
import MicrosoftEntraID from 'next-auth/providers/microsoft-entra-id';
import Credentials from 'next-auth/providers/credentials';
import Cognito from 'next-auth/providers/cognito';
import { compare } from 'bcryptjs';
import { db } from './db';
import { users, identityLinks } from './db/schema';
import { and, eq } from 'drizzle-orm';
import { authConfig } from './auth.config';

// Full auth config: runs in the Node.js runtime only (never in Edge middleware).
// NextAuth v5 Credentials provider requires JWT strategy — we achieve ADR-0007's
// revocation by re-reading isActive + role from the DB in the session callback.
export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    ...(process.env.AUTH_MODE === 'cognito' ? [Cognito({
      issuer: process.env.AUTH_COGNITO_ISSUER,
      clientId: process.env.AUTH_COGNITO_ID,
      client: { token_endpoint_auth_method: 'none' },
      checks: ['pkce', 'state', 'nonce'],
      authorization: { params: { scope: 'openid email profile' } },
    })] : []),
    ...(process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER ? [MicrosoftEntraID({
      issuer: process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER,
      clientId: process.env.AUTH_MICROSOFT_ENTRA_ID_ID,
      clientSecret: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
      authorization: { params: { scope: 'openid profile email' } },
      profile(profile) { return { id: profile.sub, name: profile.name, email: profile.email ?? profile.preferred_username }; },
    })] : []),
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (process.env.DEPLOYMENT_ENV === 'pilot' || ['entra', 'cognito'].includes(process.env.AUTH_MODE ?? '')) return null;
        if (!credentials?.email || !credentials?.password) return null;

        const [user] = await db
          .select()
          .from(users)
          .where(eq(users.email, credentials.email as string))
          .limit(1);

        if (!user || !user.passwordHash || !user.isActive) return null;

        const valid = await compare(credentials.password as string, user.passwordHash);
        if (!valid) return null;

        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  ],
  session: { strategy: 'jwt', maxAge: 60 * 60 * 8 },
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user, account, profile }) {
      const hosted = process.env.DEPLOYMENT_ENV === 'pilot' || ['entra', 'cognito'].includes(process.env.AUTH_MODE ?? '');
      if (account?.provider === 'credentials') return !hosted;
      const expected = process.env.AUTH_MODE === 'cognito' ? 'cognito' : 'microsoft-entra-id';
      if (account?.provider !== expected) return false;
      const claims = profile as { tid?: string; oid?: string; iss?: string; sub?: string; email_verified?: boolean } | undefined;
      const cognito = expected === 'cognito';
      const issuer = cognito ? process.env.AUTH_COGNITO_ISSUER : process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER;
      const tenant = cognito ? claims?.iss : claims?.tid;
      const subject = cognito ? claims?.sub : claims?.oid;
      if (!tenant || !subject || !issuer) return false;
      if (cognito ? (tenant !== issuer || claims?.email_verified !== true) : issuer !== `https://login.microsoftonline.com/${tenant}/v2.0`) return false;
      // Explicit stable issuer/subject links; matching an email never grants access.
      const [link] = await db.select({ user: users }).from(identityLinks).innerJoin(users, eq(users.id, identityLinks.userId))
        .where(and(eq(identityLinks.tenantId, tenant), eq(identityLinks.objectId, subject), eq(users.isActive, true))).limit(1);
      if (!link) return false;
      user.id = link.user.id;
      return true;
    },
    async jwt({ token, user, account }) {
      if (user) token.sub = user.id;
      if (account) token.authProvider = account.provider;
      return token;
    },
    async session({ session, token }) {
      if ((process.env.DEPLOYMENT_ENV === 'pilot' || ['entra', 'cognito'].includes(process.env.AUTH_MODE ?? '')) && token.authProvider !== (process.env.AUTH_MODE === 'cognito' ? 'cognito' : 'microsoft-entra-id')) {
        session.user.isActive = false;
        return session;
      }
      if (!token.sub) return session;

      // Re-fetch from DB so role changes and deactivations take effect immediately.
      const [user] = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          isApprover: users.isApprover,
          isFinance: users.isFinance,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, token.sub))
        .limit(1);

      if (!user) return session;

      session.user = {
        ...session.user,
        id: user.id,
        name: user.name ?? session.user.name,
        email: user.email,
        role: user.role,
        isApprover: user.isApprover,
        isFinance: user.isFinance,
        isActive: user.isActive,
      };
      return session;
    },
  },
});
