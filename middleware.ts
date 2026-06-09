import NextAuth from 'next-auth';
import { authConfig } from '@/lib/auth.config';

// Use the Edge-safe config — no pg or bcryptjs in the Edge runtime.
export default NextAuth(authConfig).auth;

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
