import { ChoiceField } from '@/components/choice-field';

import Link from 'next/link';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { redirect } from 'next/navigation';
import { createUser, deactivateUser, reactivateUser } from '@/lib/actions/users';

export default async function UsersPage() {
  const session = await auth();
  if (!session?.user?.isActive || session.user.role !== 'admin') redirect('/');

  const allUsers = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      isApprover: users.isApprover,
      isFinance: users.isFinance,
      isActive: users.isActive,
    })
    .from(users)
    .orderBy(users.email);

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="mb-6 text-2xl font-bold">Users</h1>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="py-2 pr-4">Name / Email</th>
            <th className="py-2 pr-4">Role</th>
            <th className="py-2 pr-4">Capabilities</th>
            <th className="py-2 pr-4">Status</th>
            <th className="py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {allUsers.map((u) => (
            <tr key={u.id} className="border-b">
              <td className="py-2 pr-4">
                <div className="font-medium">{u.name ?? '—'}</div>
                <div className="text-muted-foreground">{u.email}</div>
              </td>
              <td className="py-2 pr-4 capitalize">{u.role.replace('_', ' ')}</td>
              <td className="py-2 pr-4">
                {u.isApprover && <span className="mr-1 rounded bg-violet-600 px-1.5 py-0.5 text-xs font-medium text-white">Approver</span>}
                {u.isFinance && <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-xs font-medium text-white">Finance</span>}
              </td>
              <td className="py-2 pr-4">
                <span className={u.isActive ? 'font-medium text-emerald-600' : 'text-muted-foreground'}>
                  {u.isActive ? 'Active' : 'Inactive'}
                </span>
              </td>
              <td className="py-2 space-x-2">
                <Link href={`/admin/users/${u.id}/edit`} className="text-brand hover:underline">
                  Edit
                </Link>
                <form action={u.isActive ? deactivateUser.bind(null, u.id) : reactivateUser.bind(null, u.id)} className="inline">
                  <button type="submit" className="text-muted-foreground hover:underline">
                    {u.isActive ? 'Deactivate' : 'Reactivate'}
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {process.env.AUTH_MODE === 'cognito' ? <section className="mt-10 rounded border p-4"><h2 className="font-semibold">Invite staff</h2><p className="mt-2 text-sm text-muted-foreground">Ask IT to send a staff sign-in invitation. Once invited, manage their role, capabilities and active status here.</p></section> : <>
      <h2 className="mb-4 mt-10 text-xl font-semibold">Create user</h2>
      <form action={createUser} className="grid max-w-sm gap-3">
        <input name="name" placeholder="Full name" className="rounded border px-3 py-2 text-sm" />
        <input name="email" type="email" required placeholder="Email" className="rounded border px-3 py-2 text-sm" />
        <input name="password" type="password" required placeholder="Password" className="rounded border px-3 py-2 text-sm" />
        <ChoiceField name="role" className="rounded border px-3 py-2 text-sm">
          <option value="employee">Employee</option>
          <option value="project_manager">Project Manager</option>
          <option value="general_manager">General Manager</option>
          <option value="admin">Admin</option>
        </ChoiceField>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="isApprover" /> Approver
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="isFinance" /> Finance
        </label>
        <button type="submit" className="rounded bg-primary px-4 py-2 text-sm text-white hover:bg-primary/90">
          Create
        </button>
      </form></>}
    </main>
  );
}
