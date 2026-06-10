import { auth, signOut } from '@/lib/auth';

export default async function Home() {
  const session = await auth();
  const user = session?.user;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-24">
      <h1 className="text-4xl font-bold">Robust</h1>
      {user && (
        <>
          <p className="mt-4 text-gray-600">
            Signed in as <strong>{user.email}</strong> ({user.role.replace('_', ' ')})
          </p>
          <div className="mt-4 flex gap-4">
            <a href="/jobs" className="text-blue-600 hover:underline">
              Jobs
            </a>
            {user.role === 'admin' && (
              <>
                <a href="/admin/users" className="text-blue-600 hover:underline">
                  Manage users
                </a>
                <a href="/admin/config" className="text-blue-600 hover:underline">
                  Configuration
                </a>
              </>
            )}
          </div>
          <form
            action={async () => {
              'use server';
              await signOut({ redirectTo: '/login' });
            }}
          >
            <button
              type="submit"
              className="mt-6 rounded border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
            >
              Sign out
            </button>
          </form>
        </>
      )}
    </main>
  );
}
