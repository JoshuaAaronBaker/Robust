import { ChoiceField } from '@/components/choice-field';
import { WorksheetDialog } from '@/components/worksheet-dialog';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { catalogItems, vendors } from '@/lib/db/schema';
import { asc } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { createCatalogItem, updateCatalogItem, setCatalogItemActive } from '@/lib/actions/catalog';

export default async function CatalogPage() {
  const session = await auth();
  if (!session?.user?.isActive || session.user.role !== 'admin') redirect('/');
  const [items, vendorList] = await Promise.all([
    db.select().from(catalogItems).orderBy(asc(catalogItems.description)),
    db.select().from(vendors).orderBy(asc(vendors.name)),
  ]);
  function fields(item?: typeof catalogItems.$inferSelect) {
    return <><label className="workspace-label">Description<input name="description" required defaultValue={item?.description ?? ''} className="workspace-input" /></label><label className="workspace-label">Model number<input name="modelNumber" defaultValue={item?.modelNumber ?? ''} className="workspace-input" /></label><label className="workspace-label">Default unit cost ($)<input name="defaultWholesaleCost" type="number" min="0" step="0.01" defaultValue={item?.defaultWholesaleCost ?? ''} className="workspace-input" /></label><div className="workspace-label">Default vendor<ChoiceField label="Default vendor" name="defaultVendorId" defaultValue={item?.defaultVendorId ?? ''}><option value="">No default vendor</option>{vendorList.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}</ChoiceField></div></>;
  }
  return <main className="mx-auto max-w-5xl p-4 sm:p-8">
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-semibold">Equipment catalog</h1><p className="mt-2 text-sm text-muted-foreground">Reusable equipment and default costs for worksheets.</p></div><WorksheetDialog key={items.length} title="Add catalog item" trigger="+ Add item" action={createCatalogItem}>{fields()}</WorksheetDialog></header>
    <div className="workspace-card overflow-x-auto"><table className="worksheet-table"><thead><tr><th>Equipment</th><th>Default cost</th><th>Vendor</th><th>Status</th><th>Manage</th></tr></thead><tbody>{items.map(item => <tr key={item.id}><td className="min-w-[180px]"><p className="font-medium">{item.description}</p><p className="mt-1 text-xs text-muted-foreground">{item.modelNumber || 'No model number'}</p></td><td className="whitespace-nowrap">{item.defaultWholesaleCost === null ? 'Not set' : `$${Number(item.defaultWholesaleCost).toFixed(2)}`}</td><td>{vendorList.find(vendor => vendor.id === item.defaultVendorId)?.name || 'Not set'}</td><td><span className={item.isActive ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground'}>{item.isActive ? 'Active' : 'Inactive'}</span></td><td><WorksheetDialog key={JSON.stringify(item)} title="Edit catalog item" trigger="Edit" action={updateCatalogItem.bind(null, item.id)} secondary={<form action={setCatalogItemActive.bind(null, item.id, !item.isActive)}><button className="text-sm text-primary">{item.isActive ? 'Deactivate item' : 'Reactivate item'}</button></form>}>{fields(item)}</WorksheetDialog></td></tr>)}</tbody></table>{!items.length && <p className="p-8 text-center text-sm text-muted-foreground">No equipment yet. Add your first catalog item.</p>}</div>
  </main>;
}
