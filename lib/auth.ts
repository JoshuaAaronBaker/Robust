import NextAuth from 'next-auth';
import MicrosoftEntraID from 'next-auth/providers/microsoft-entra-id';
import Credentials from 'next-auth/providers/credentials';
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
        if (process.env.DEPLOYMENT_ENV === 'pilot' || process.env.AUTH_MODE === 'entra') return null;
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
      if (account?.provider !== 'microsoft-entra-id') return process.env.DEPLOYMENT_ENV !== 'pilot' && process.env.AUTH_MODE !== 'entra';
      const claims = profile as { tid?: string; oid?: string } | undefined;
      const issuer = process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER;
      if (!claims?.tid || !claims.oid || issuer !== `https://login.microsoftonline.com/${claims.tid}/v2.0`) return false;
      const [link] = await db.select({ user: users }).from(identityLinks).innerJoin(users, eq(users.id, identityLinks.userId))
        .where(and(eq(identityLinks.tenantId, claims.tid), eq(identityLinks.objectId, claims.oid), eq(users.isActive, true))).limit(1);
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
      if ((process.env.DEPLOYMENT_ENV === 'pilot' || process.env.AUTH_MODE === 'entra') && token.authProvider !== 'microsoft-entra-id') {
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
