import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { clientCategories } from '@/lib/db/schema';
import { redirect } from 'next/navigation';
import {
  createClientCategory,
  updateClientCategory,
  setClientCategoryActive,
} from '@/lib/actions/config';

export default async function ClientCategoriesPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'admin') redirect('/');

  const categories = await db
    .select()
    .from(clientCategories)
    .orderBy(clientCategories.name);

  return (
    <main className="mx-auto max-w-3xl p-8">
      <a href="/admin/config" className="text-sm text-gray-500 hover:underline">
        ← Configuration
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Client Categories</h1>
      <p className="mb-6 text-sm text-gray-600">
        The billable flag drives the deposit/invoice fork on every Job.
      </p>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="py-2 pr-4">Name</th>
            <th className="py-2 pr-4">Billable</th>
            <th className="py-2 pr-4">Status</th>
            <th className="py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {categories.map((c) => (
            <tr key={c.id} className="border-b align-middle">
              <td colSpan={2} className="py-2 pr-4">
                <form
                  action={updateClientCategory.bind(null, c.id)}
                  className="flex items-center gap-3"
                  id={`cat-${c.id}`}
                >
                  <input
                    name="name"
                    defaultValue={c.name}
                    required
                    className="rounded border px-2 py-1"
                  />
                  <label className="flex items-center gap-1">
                    <input type="checkbox" name="isBillable" defaultChecked={c.isBillable} /> Billable
                  </label>
                  <button type="submit" className="text-blue-600 hover:underline">
                    Save
                  </button>
                </form>
              </td>
              <td className="py-2 pr-4">
                <span className={c.isActive ? 'text-green-600' : 'text-gray-400'}>
                  {c.isActive ? 'Active' : 'Inactive'}
                </span>
              </td>
              <td className="py-2">
                <form action={setClientCategoryActive.bind(null, c.id, !c.isActive)}>
                  <button type="submit" className="text-gray-500 hover:underline">
                    {c.isActive ? 'Deactivate' : 'Reactivate'}
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="mb-4 mt-10 text-xl font-semibold">Add category</h2>
      <form action={createClientCategory} className="flex max-w-md items-center gap-3">
        <input
          name="name"
          required
          placeholder="e.g. LLUH Billable"
          className="flex-1 rounded border px-3 py-2 text-sm"
        />
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" name="isBillable" defaultChecked /> Billable
        </label>
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
          Add
        </button>
      </form>
    </main>
  );
}
