import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { projectTypes } from '@/lib/db/schema';
import { redirect } from 'next/navigation';
import {
  createProjectType,
  updateProjectType,
  setProjectTypeActive,
} from '@/lib/actions/config';

export default async function ProjectTypesPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'admin') redirect('/');

  const types = await db.select().from(projectTypes).orderBy(projectTypes.name);

  return (
    <main className="mx-auto max-w-3xl p-8">
      <a href="/admin/config" className="text-sm text-gray-500 hover:underline">
        ← Configuration
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Project Types</h1>
      <p className="mb-6 text-sm text-gray-600">
        The technical axis — e.g. MATV, PA, Conference Room, Digital Signage.
      </p>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="py-2 pr-4">Name</th>
            <th className="py-2 pr-4">Status</th>
            <th className="py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {types.map((t) => (
            <tr key={t.id} className="border-b align-middle">
              <td className="py-2 pr-4">
                <form action={updateProjectType.bind(null, t.id)} className="flex items-center gap-3">
                  <input name="name" defaultValue={t.name} required className="rounded border px-2 py-1" />
                  <button type="submit" className="text-blue-600 hover:underline">
                    Save
                  </button>
                </form>
              </td>
              <td className="py-2 pr-4">
                <span className={t.isActive ? 'text-green-600' : 'text-gray-400'}>
                  {t.isActive ? 'Active' : 'Inactive'}
                </span>
              </td>
              <td className="py-2">
                <form action={setProjectTypeActive.bind(null, t.id, !t.isActive)}>
                  <button type="submit" className="text-gray-500 hover:underline">
                    {t.isActive ? 'Deactivate' : 'Reactivate'}
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="mb-4 mt-10 text-xl font-semibold">Add project type</h2>
      <form action={createProjectType} className="flex max-w-md items-center gap-3">
        <input
          name="name"
          required
          placeholder="e.g. Conference Room"
          className="flex-1 rounded border px-3 py-2 text-sm"
        />
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
          Add
        </button>
      </form>
    </main>
  );
}
