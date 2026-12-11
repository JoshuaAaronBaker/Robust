import { NextResponse } from 'next/server';
import NextAuth from 'next-auth';
import { authConfig } from '@/lib/auth.config';

// Use the Edge-safe config — no pg or bcryptjs in the Edge runtime.
export default NextAuth(authConfig).auth(request => {
  if (request.nextUrl.pathname.startsWith('/uploads/')) {
    const url = request.nextUrl.clone();
    url.pathname = '/api/legacy-documents/' + url.pathname.slice('/uploads/'.length);
    return NextResponse.rewrite(url);
  }
});

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
