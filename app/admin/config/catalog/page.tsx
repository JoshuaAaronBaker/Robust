import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { catalogItems, vendors } from '@/lib/db/schema';
import { asc } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import {
  createCatalogItem,
  updateCatalogItem,
  setCatalogItemActive,
} from '@/lib/actions/catalog';

export default async function CatalogPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'admin') redirect('/');

  const [items, vendorList] = await Promise.all([
    db.select().from(catalogItems).orderBy(asc(catalogItems.description)),
    db.select().from(vendors).orderBy(asc(vendors.name)),
  ]);

  const vendorOptions = (
    <>
      <option value="">— No default vendor —</option>
      {vendorList.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
    </>
  );

  return (
    <main className="mx-auto max-w-5xl p-8">
      <a href="/admin/config" className="text-sm text-gray-500 hover:underline">
        ← Configuration
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Catalog</h1>
      <p className="mb-6 text-sm text-gray-600">
        The maintained list of materials Robust installs. Estimate material lines are picked
        from here, auto-filling description, model #, cost, and Vendor.
      </p>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="py-2 pr-3">Description</th>
            <th className="py-2 pr-3">Model #</th>
            <th className="py-2 pr-3">Default cost</th>
            <th className="py-2 pr-3">Default vendor</th>
            <th className="py-2 pr-3">Status</th>
            <th className="py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-b align-middle">
              <td colSpan={6} className="py-2">
                <div className="flex items-center gap-3">
                  <form
                    action={updateCatalogItem.bind(null, item.id)}
                    className="grid flex-1 grid-cols-[2fr_1fr_1fr_1.5fr_auto] items-center gap-2"
                  >
                    <input name="description" defaultValue={item.description} required className="rounded border px-2 py-1" />
                    <input name="modelNumber" defaultValue={item.modelNumber ?? ''} placeholder="Model #" className="rounded border px-2 py-1" />
                    <input
                      name="defaultWholesaleCost"
                      type="number"
                      step="0.01"
                      min="0"
                      defaultValue={item.defaultWholesaleCost ?? ''}
                      placeholder="0.00"
                      className="rounded border px-2 py-1"
                    />
                    <select name="defaultVendorId" className="rounded border px-2 py-1" defaultValue={item.defaultVendorId ?? ''}>
                      {vendorOptions}
                    </select>
                    <button type="submit" className="text-blue-600 hover:underline">
                      Save
                    </button>
                  </form>
                  <span className={`w-16 text-right ${item.isActive ? 'text-green-600' : 'text-gray-400'}`}>
                    {item.isActive ? 'Active' : 'Inactive'}
                  </span>
                  <form action={setCatalogItemActive.bind(null, item.id, !item.isActive)}>
                    <button type="submit" className="text-gray-500 hover:underline">
                      {item.isActive ? 'Deactivate' : 'Reactivate'}
                    </button>
                  </form>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="mb-4 mt-10 text-xl font-semibold">Add catalog item</h2>
      <form action={createCatalogItem} className="grid max-w-3xl grid-cols-[2fr_1fr_1fr_1.5fr_auto] items-center gap-2">
        <input name="description" required placeholder="Description" className="rounded border px-3 py-2 text-sm" />
        <input name="modelNumber" placeholder="Model #" className="rounded border px-3 py-2 text-sm" />
        <input name="defaultWholesaleCost" type="number" step="0.01" min="0" placeholder="0.00" className="rounded border px-3 py-2 text-sm" />
        <select name="defaultVendorId" className="rounded border px-3 py-2 text-sm" defaultValue="">
          {vendorOptions}
        </select>
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
          Add
        </button>
      </form>
    </main>
  );
}
