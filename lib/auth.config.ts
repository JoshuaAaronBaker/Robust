import type { NextAuthConfig } from 'next-auth';

// Edge-safe config: no Node.js-only imports (no pg, no bcryptjs).
// Used by middleware for JWT validation only.
export const authConfig: NextAuthConfig = {
  providers: [],
  pages: { signIn: '/login' },
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const isLoggedIn = !!auth?.user;
      const isPublic =
        nextUrl.pathname.startsWith('/login') ||
        nextUrl.pathname.startsWith('/api/auth') ||
        nextUrl.pathname.startsWith('/api/health') ||
        nextUrl.pathname.startsWith('/_next') ||
        nextUrl.pathname === '/favicon.ico';

      if (isPublic) return true;
      if (!isLoggedIn) return false;
      if (!auth?.user?.isActive) return false;
      return true;
    },
  },
};
