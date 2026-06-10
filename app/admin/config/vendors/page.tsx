import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { vendors } from '@/lib/db/schema';
import { asc } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { createVendor, updateVendor } from '@/lib/actions/catalog';

export default async function VendorsPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'admin') redirect('/');

  const list = await db.select().from(vendors).orderBy(asc(vendors.name));

  return (
    <main className="mx-auto max-w-3xl p-8">
      <a href="/admin/config" className="text-sm text-gray-500 hover:underline">
        ← Configuration
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Vendors</h1>
      <p className="mb-6 text-sm text-gray-600">
        Suppliers materials are bought from. A Catalog item and any Estimate line can name
        one; Purchase Orders are later split by Vendor.
      </p>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="py-2 pr-4">Name</th>
            <th className="py-2 pr-4">Email</th>
            <th className="py-2 pr-4">Phone</th>
            <th className="py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {list.map((v) => (
            <tr key={v.id} className="border-b align-middle">
              <td colSpan={4} className="py-2">
                <form
                  action={updateVendor.bind(null, v.id)}
                  className="grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-3"
                >
                  <input name="name" defaultValue={v.name} required className="rounded border px-2 py-1" />
                  <input name="email" defaultValue={v.email ?? ''} placeholder="Email" className="rounded border px-2 py-1" />
                  <input name="phone" defaultValue={v.phone ?? ''} placeholder="Phone" className="rounded border px-2 py-1" />
                  <button type="submit" className="text-blue-600 hover:underline">
                    Save
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="mb-4 mt-10 text-xl font-semibold">Add vendor</h2>
      <form action={createVendor} className="grid max-w-xl grid-cols-[1fr_1fr_1fr_auto] items-center gap-3">
        <input name="name" required placeholder="Vendor name" className="rounded border px-3 py-2 text-sm" />
        <input name="email" placeholder="Email" className="rounded border px-3 py-2 text-sm" />
        <input name="phone" placeholder="Phone" className="rounded border px-3 py-2 text-sm" />
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
          Add
        </button>
      </form>
    </main>
  );
}
