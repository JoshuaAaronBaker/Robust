import { auth } from '@/lib/auth';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

/**
 * Authenticated landing (interim). Navigation and sign-out now live in the app
 * shell (issue #19), so this is just a welcome. The role-aware Dashboard
 * (action queues + phase board) replaces this content in slice #22.
 */
export default async function Home() {
  const session = await auth();
  const user = session?.user;
  const firstName = user?.name?.split(' ')[0];

  return (
    <main className="mx-auto max-w-3xl p-8">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">
            Welcome{firstName ? `, ${firstName}` : ''}
          </CardTitle>
          <CardDescription>Robust Audio Visual Engineering — order management</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          <p>
            Use the sidebar to open Jobs
            {user?.role === 'admin' ? ', manage Users, or configure the workspace' : ''}. A
            role-aware dashboard with your action queues will land here soon.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
