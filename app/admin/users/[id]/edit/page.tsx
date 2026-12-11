import { ChoiceField } from '@/components/choice-field';

import Link from 'next/link';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { redirect, notFound } from 'next/navigation';
import { updateUser } from '@/lib/actions/users';

export default async function EditUserPage({ params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  const session = await auth();
  if (!session?.user?.isActive || session.user.role !== 'admin') redirect('/');

  const [user] = await db.select().from(users).where(eq(users.id, params.id)).limit(1);
  if (!user) notFound();

  const action = updateUser.bind(null, user.id);

  return (
    <main className="mx-auto max-w-sm p-8">
      <h1 className="mb-6 text-2xl font-bold">Edit user</h1>
      <form action={action} className="grid gap-3">
        <input
          name="name"
          defaultValue={user.name ?? ''}
          placeholder="Full name"
          className="rounded border px-3 py-2 text-sm"
        />
        <input
          name="email"
          type="email"
          value={user.email}
          readOnly
          className="rounded border bg-muted px-3 py-2 text-sm text-muted-foreground"
        />
        <ChoiceField name="role" defaultValue={user.role} className="rounded border px-3 py-2 text-sm">
          <option value="employee">Employee</option>
          <option value="project_manager">Project Manager</option>
          <option value="general_manager">General Manager</option>
          <option value="admin">Admin</option>
        </ChoiceField>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="isApprover" defaultChecked={user.isApprover} /> Approver
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="isFinance" defaultChecked={user.isFinance} /> Finance
        </label>
        <button type="submit" className="rounded bg-primary px-4 py-2 text-sm text-white hover:bg-primary/90">
          Save
        </button>
        <Link href="/admin/users" className="text-center text-sm text-muted-foreground hover:underline">
          Cancel
        </Link>
      </form>
    </main>
  );
}
