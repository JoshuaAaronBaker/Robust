import { auth, signOut } from '@/lib/auth';
import { Brand } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

/**
 * Authenticated landing (interim). The role-aware Dashboard replaces this in a
 * later redesign slice (#22); for now it doubles as a demo surface for the RAVE
 * design tokens and components (issue #18).
 */
export default async function Home() {
  const session = await auth();
  const user = session?.user;

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center p-8">
      <Card>
        <CardHeader>
          <Brand size="lg" showTagline className="mb-2" />
          <CardTitle>Order Management</CardTitle>
          {user && (
            <CardDescription>
              Signed in as <strong className="text-foreground">{user.email}</strong>{' '}
              <Badge variant="brand" className="ml-1 capitalize">
                {user.role.replace('_', ' ')}
              </Badge>
            </CardDescription>
          )}
        </CardHeader>
        {user && (
          <CardContent className="flex flex-wrap items-center gap-3">
            <Button asChild variant="outline">
              <a href="/board">Dashboard</a>
            </Button>
            <Button asChild variant="outline">
              <a href="/jobs">Jobs</a>
            </Button>
            {user.role === 'admin' && (
              <>
                <Button asChild variant="outline">
                  <a href="/admin/users">Manage users</a>
                </Button>
                <Button asChild variant="outline">
                  <a href="/admin/config">Configuration</a>
                </Button>
              </>
            )}
            <form
              action={async () => {
                'use server';
                await signOut({ redirectTo: '/login' });
              }}
              className="ml-auto"
            >
              <Button type="submit" variant="ghost">
                Sign out
              </Button>
            </form>
          </CardContent>
        )}
      </Card>
    </main>
  );
}
