import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { compare } from 'bcryptjs';
import { db } from './db';
import { users } from './db/schema';
import { eq } from 'drizzle-orm';
import { authConfig } from './auth.config';

// Full auth config: runs in the Node.js runtime only (never in Edge middleware).
// NextAuth v5 Credentials provider requires JWT strategy — we achieve ADR-0007's
// revocation by re-reading isActive + role from the DB in the session callback.
export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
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
    async jwt({ token, user }) {
      if (user) token.sub = user.id;
      return token;
    },
    async session({ session, token }) {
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
