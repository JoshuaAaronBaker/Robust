import type { NextAuthConfig } from 'next-auth';

// Edge-safe config: no Node.js-only imports (no pg, no bcryptjs).
// Used by middleware for JWT validation only.
export const authConfig: NextAuthConfig = {
  providers: [],
  // Referenced explicitly so Next.js inlines it into the Edge middleware bundle.
  // Auth.js reads process.env.AUTH_SECRET dynamically, which the Edge runtime
  // does not receive — without this, middleware falls back to a generated secret
  // and cannot decrypt the session cookie the Node runtime minted (every
  // protected route then bounces to /login).
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  pages: { signIn: '/login' },
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const isLoggedIn = !!auth?.user;
      const isPublic =
        nextUrl.pathname.startsWith('/login') ||
        nextUrl.pathname.startsWith('/api/auth') ||
        nextUrl.pathname.startsWith('/api/health') ||
        nextUrl.pathname.startsWith('/_next') ||
        nextUrl.pathname === '/branding/rave-logo.png' ||
        nextUrl.pathname === '/favicon.ico';

      if (isPublic) return true;
      // Middleware only gates on being logged in. Active-status (deactivation)
      // is enforced in the Node runtime: authorize() rejects inactive users at
      // login, and the session callback re-reads isActive from the DB (ADR-0007).
      // `auth.user` here comes from the JWT and has no isActive field.
      return isLoggedIn;
    },
  },
};
